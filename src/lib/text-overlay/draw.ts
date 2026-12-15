/** Drawing text onto a 2D canvas, shared by the text-timeline lanes and the caption
 * effect, so the two have to agree pixel for pixel. */

import { fontsVersion } from "./font-registry";
import { revealUnitMap, type RevealUnit } from "./reveal-units";

/** The part of a text style that reaches the canvas. Opacity and blend mode are
 * deliberately absent: the GL composite owns those. */
export interface CanvasTextStyle {
	/** Anchor position, normalized (x: left→right, y: top→bottom). */
	x: number;
	y: number;
	/** Font size as a fraction of frame height. */
	size: number;
	/** CSS font-family value (see fonts.ts). */
	fontFamily: string;
	/** Which side of the anchor the text sits on. */
	align: "left" | "center" | "right";
	color: string;
	outline: boolean;
	outlineColor: string;
	/** Stroke width, in px at a 720px reference height (scaled to actual size). */
	outlineWidth: number;
	/** Applied once the lines are laid out, so animating it never re-wraps them. */
	move?: TextMove;
	/** A reveal under way; absent, all of the text shows. */
	revealing?: TextRevealing;
}

/** How far each word, letter or line of a reveal has come in. */
export interface TextRevealing {
	unit: RevealUnit;
	/** 0..1 per unit, in reading order. */
	alphas: number[];
	/** What shows of a unit yet to come in. */
	ghost: number;
}

/** A move in frame widths and heights, then a scale and a turn in degrees around the
 * middle of the text. */
export interface TextMove {
	dx: number;
	dy: number;
	scale: number;
	rotation: number;
}

export function isStillMove(move: TextMove | undefined): move is undefined {
	return (
		!move ||
		(move.dx === 0 && move.dy === 0 && move.scale === 1 && move.rotation === 0)
	);
}

/** Wrap width, as a fraction of frame width, before a line breaks. */
const MAX_WIDTH_RATIO = 0.92;
/** Narrowest wrap, so text pushed against an edge still reads as words. */
const MIN_WIDTH_RATIO = 0.2;
const LINE_HEIGHT = 1.2;

/** The room the text has on its side of the anchor, inside the same margins. */
function wrapWidthRatio(style: CanvasTextStyle): number {
	const margin = (1 - MAX_WIDTH_RATIO) / 2;
	const toLeft = style.x - margin;
	const toRight = 1 - margin - style.x;
	const room =
		style.align === "left"
			? toLeft
			: style.align === "right"
				? toRight
				: 2 * Math.min(toLeft, toRight);
	return Math.min(MAX_WIDTH_RATIO, Math.max(MIN_WIDTH_RATIO, room));
}

interface WrappedBlock {
	lines: string[];
	widths: number[];
	widest: number;
}

const MAX_WRAP_CACHE = 64;
const wrapCache = new Map<string, WrappedBlock>();

const MAX_PREFIX_CACHE = 64;
const prefixWidthCache = new Map<string, Map<number, number>>();

function prefixWidth(
	ctx: CanvasRenderingContext2D,
	lineKey: string,
	line: string,
	from: number,
): number {
	let widths = prefixWidthCache.get(lineKey);
	if (widths) {
		const cached = widths.get(from);
		if (cached !== undefined) return cached;
	} else {
		widths = new Map();
		if (prefixWidthCache.size >= MAX_PREFIX_CACHE) {
			const oldest = prefixWidthCache.keys().next().value;
			if (oldest !== undefined) prefixWidthCache.delete(oldest);
		}
		prefixWidthCache.set(lineKey, widths);
	}
	const w = ctx.measureText(line.slice(0, from)).width;
	widths.set(from, w);
	return w;
}

/** Where the wrapped lines land, with the context already set up to draw them.
 * Both the draw and the box measurement come through here. */
interface TextLayout {
	lines: string[];
	lineWidths: number[];
	widest: number;
	fontKey: string;
	lineHeight: number;
	/** The anchor every line is drawn at; `align` decides which side it sits on. */
	x: number;
	/** Centre of the first line: the context draws on a "middle" baseline. */
	firstY: number;
	align: CanvasTextAlign;
	/** How far the outline reaches past the glyphs. 0 when there is none. */
	strokeWidth: number;
}

function layoutText(
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
	text: string,
	style: CanvasTextStyle,
): TextLayout | null {
	const fontSize = Math.max(4, Math.round(height * style.size));
	const font = `${fontSize}px ${style.fontFamily}`;
	ctx.font = font;
	const fontKey = `${fontsVersion()}\0${font}`;
	const wrapped = wrapLines(ctx, fontKey, text, width * wrapWidthRatio(style));
	if (wrapped.lines.length === 0) return null;
	const lineHeight = fontSize * LINE_HEIGHT;
	return {
		lines: wrapped.lines,
		lineWidths: wrapped.widths,
		widest: wrapped.widest,
		fontKey,
		lineHeight,
		x: width * style.x,
		firstY: height * style.y - ((wrapped.lines.length - 1) * lineHeight) / 2,
		// Align names the side of Position X the text sits on, so "left" puts the text
		// left of the anchor, the inverse of the canvas' edge-naming.
		align:
			style.align === "left"
				? "right"
				: style.align === "right"
					? "left"
					: "center",
		strokeWidth: style.outline ? style.outlineWidth * (height / 720) : 0,
	};
}

/** Draw `text` onto `canvas` over a transparent background. Returns the unmoved
 * block centre in canvas pixels (the pivot for GPU motion), or null when empty. */
export function drawOverlayText(
	canvas: HTMLCanvasElement,
	width: number,
	height: number,
	text: string,
	style: CanvasTextStyle,
	skipMove = false,
): [number, number] | null {
	if (canvas.width !== width) canvas.width = width;
	if (canvas.height !== height) canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	ctx.clearRect(0, 0, width, height);
	if (!text.trim()) return null;

	const layout = layoutText(ctx, width, height, text, style);
	if (!layout) return null;
	const centre = blockCentre(layout);
	ctx.textAlign = layout.align;
	ctx.textBaseline = "middle";
	ctx.lineJoin = "round";
	ctx.miterLimit = 2;
	ctx.save();
	const move = skipMove ? undefined : style.move;
	if (!isStillMove(move)) {
		ctx.translate(centre[0] + move.dx * width, centre[1] + move.dy * height);
		ctx.rotate((move.rotation * Math.PI) / 180);
		ctx.scale(move.scale, move.scale);
		ctx.translate(-centre[0], -centre[1]);
	}

	if (style.revealing) {
		drawRevealing(ctx, layout, text, style, style.revealing);
		ctx.restore();
		return centre;
	}

	let y = layout.firstY;
	for (const line of layout.lines) {
		if (layout.strokeWidth > 0) {
			ctx.strokeStyle = style.outlineColor;
			ctx.lineWidth = layout.strokeWidth * 2; // half the stroke sits under the fill
			ctx.strokeText(line, layout.x, y);
		}
		ctx.fillStyle = style.color;
		ctx.fillText(line, layout.x, y);
		y += layout.lineHeight;
	}
	ctx.restore();
	return centre;
}

/** A run of one line drawn at one opacity. */
interface Run {
	from: number;
	to: number;
	alpha: number;
}

/** Each line's runs of equal opacity. A space takes the opacity before it, so it never
 * splits a run. Null when a line can't be found in the text. */
function revealRuns(
	lines: string[],
	text: string,
	revealing: TextRevealing,
): Run[][] | null {
	const { stream, unitOf } = revealUnitMap(text, revealing.unit);
	const { alphas, ghost } = revealing;
	const shown = (u: number) => ghost + (1 - ghost) * (alphas[u] ?? 1);
	const out: Run[][] = [];
	let at = 0;
	for (const line of lines) {
		// Wrapping drops the space a line breaks at.
		while (stream[at] === " " && line[0] !== " ") at++;
		if (!stream.startsWith(line, at)) return null;
		const runs: Run[] = [];
		let alpha = -1;
		for (let j = 0; j < line.length; j++) {
			const u = unitOf[at + j];
			const a = u < 0 ? alpha : shown(u);
			if (runs.length > 0 && a === alpha) runs[runs.length - 1].to = j + 1;
			else runs.push({ from: j, to: j + 1, alpha: (alpha = a) });
		}
		out.push(runs);
		at += line.length;
	}
	return out;
}

/** The text laid out whole, each unit drawn at how far it has come in, so nothing
 * moves as the rest arrives. */
function drawRevealing(
	ctx: CanvasRenderingContext2D,
	layout: TextLayout,
	text: string,
	style: CanvasTextStyle,
	revealing: TextRevealing,
) {
	const lines = revealRuns(layout.lines, text, revealing);
	ctx.textAlign = "left";
	let y = layout.firstY;
	layout.lines.forEach((line, i) => {
		const left = blockLeft(layout, layout.lineWidths[i]);
		const runs = lines?.[i] ?? [{ from: 0, to: line.length, alpha: 1 }];
		const lineKey = `${layout.fontKey}\0${line}`;
		const painted: { piece: string; x: number; alpha: number }[] = [];
		for (const run of runs) {
			if (run.alpha <= 0) continue;
			const offset =
				run.from === 0 ? 0 : prefixWidth(ctx, lineKey, line, run.from);
			painted.push({
				piece: line.slice(run.from, run.to),
				x: left + offset,
				alpha: run.alpha,
			});
		}
		// Every stroke before any fill, so a stroke never lands on the fill beside it.
		if (layout.strokeWidth > 0 && painted.length > 0) {
			ctx.strokeStyle = style.outlineColor;
			ctx.lineWidth = layout.strokeWidth * 2;
			for (const p of painted) {
				ctx.globalAlpha = p.alpha;
				ctx.strokeText(p.piece, p.x, y);
			}
		}
		if (painted.length > 0) {
			ctx.fillStyle = style.color;
			for (const p of painted) {
				ctx.globalAlpha = p.alpha;
				ctx.fillText(p.piece, p.x, y);
			}
		}
		y += layout.lineHeight;
	});
	ctx.globalAlpha = 1;
}

/** The left edge of the laid-out lines' box, from the side of the anchor they sit on. */
function blockLeft(layout: TextLayout, widest: number): number {
	return layout.align === "right"
		? layout.x - widest
		: layout.align === "left"
			? layout.x
			: layout.x - widest / 2;
}

/** The middle of the laid-out lines, which a move turns and scales around. */
function blockCentre(layout: TextLayout): [number, number] {
	const widest = layout.widest;
	return [
		blockLeft(layout, widest) + widest / 2,
		layout.firstY + ((layout.lines.length - 1) * layout.lineHeight) / 2,
	];
}

/** Where drawn text lands, in canvas pixels. */
export interface OverlayTextBox {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Measuring canvas: a text lane has no texture to ask, and the one the renderer
 * draws into is mid-frame whenever a click arrives. */
let scratch: CanvasRenderingContext2D | null | undefined;
function scratchContext(): CanvasRenderingContext2D | null {
	if (scratch === undefined) {
		scratch =
			typeof document === "undefined"
				? null
				: document.createElement("canvas").getContext("2d");
	}
	return scratch;
}

/** The box drawn text occupies, for picking a text layer by clicking the preview.
 * Line boxes rather than glyph ink, so a lane stays clickable in the gaps. */
export function overlayTextBox(
	width: number,
	height: number,
	text: string,
	style: CanvasTextStyle,
): OverlayTextBox | null {
	if (width <= 0 || height <= 0 || !text.trim()) return null;
	const ctx = scratchContext();
	if (!ctx) return null;
	const layout = layoutText(ctx, width, height, text, style);
	if (!layout) return null;
	const widest = layout.widest;
	const box = {
		x: blockLeft(layout, widest) - layout.strokeWidth,
		y: layout.firstY - layout.lineHeight / 2 - layout.strokeWidth,
		w: widest + layout.strokeWidth * 2,
		h: layout.lines.length * layout.lineHeight + layout.strokeWidth * 2,
	};
	return isStillMove(style.move)
		? box
		: movedBox(box, style.move, width, height);
}

/** What a moved box covers: the bounds of its corners, turned. */
export function movedBox(
	box: OverlayTextBox,
	move: TextMove,
	width: number,
	height: number,
): OverlayTextBox {
	const cx = box.x + box.w / 2;
	const cy = box.y + box.h / 2;
	const a = (move.rotation * Math.PI) / 180;
	const s = Math.max(0, move.scale);
	const w = s * (Math.abs(box.w * Math.cos(a)) + Math.abs(box.h * Math.sin(a)));
	const h = s * (Math.abs(box.w * Math.sin(a)) + Math.abs(box.h * Math.cos(a)));
	return {
		x: cx + move.dx * width - w / 2,
		y: cy + move.dy * height - h / 2,
		w,
		h,
	};
}

/** Everything drawOverlayText would put on screen. When two frames share a
 * signature the caller can skip the redraw and the GPU upload. */
export function overlayTextSignature(
	text: string,
	style: CanvasTextStyle,
	width: number,
	height: number,
	fontsVersion: number,
	skipMove = false,
): string {
	return [
		width,
		height,
		fontsVersion,
		text,
		Math.round(style.x * width),
		Math.round(style.y * height),
		Math.round(style.size * height),
		style.fontFamily,
		style.align,
		style.color,
		style.outline ? style.outlineColor : "",
		style.outline ? style.outlineWidth : 0,
		skipMove ? "" : moveSignature(style.move, width, height),
		revealSignature(style.revealing),
	].join("|");
}

/** In 32nds: finer than that a fade never shows. */
function revealSignature(revealing: TextRevealing | undefined): string {
	if (!revealing) return "";
	const steps = revealing.alphas.map((a) => Math.round(a * 32)).join(",");
	return `${revealing.unit}:${Math.round(revealing.ghost * 100)}:${steps}`;
}

/** Rounded past what shows: a pixel, a thousandth of scale, a tenth of a degree. */
function moveSignature(
	move: TextMove | undefined,
	width: number,
	height: number,
): string {
	if (isStillMove(move)) return "";
	const sig = [
		Math.round(move.dx * width),
		Math.round(move.dy * height),
		Math.round(move.scale * 1000),
		Math.round(move.rotation * 10),
	].join(",");
	return sig === "0,0,1000,0" ? "" : sig;
}

/** Break on explicit newlines first, then wrap each part to `maxWidth`. */
function wrapLines(
	ctx: CanvasRenderingContext2D,
	fontKey: string,
	text: string,
	maxWidth: number,
): WrappedBlock {
	const wKey = Math.round(maxWidth);
	const key = `${fontKey}\0${wKey}\0${text}`;
	const cached = wrapCache.get(key);
	if (cached) {
		wrapCache.delete(key);
		wrapCache.set(key, cached);
		return cached;
	}
	const lines = wrapText(text, maxWidth, (s) => ctx.measureText(s).width);
	const widths = new Array<number>(lines.length);
	let widest = 0;
	for (let i = 0; i < lines.length; i++) {
		const w = ctx.measureText(lines[i]).width;
		widths[i] = w;
		if (w > widest) widest = w;
	}
	const block: WrappedBlock = { lines, widths, widest };
	if (wrapCache.size >= MAX_WRAP_CACHE) {
		const oldest = wrapCache.keys().next().value;
		if (oldest !== undefined) wrapCache.delete(oldest);
	}
	wrapCache.set(key, block);
	return block;
}

const wordSegmenter =
	typeof Intl !== "undefined" && "Segmenter" in Intl
		? new Intl.Segmenter(undefined, { granularity: "word" })
		: null;
const graphemeSegmenter =
	typeof Intl !== "undefined" && "Segmenter" in Intl
		? new Intl.Segmenter(undefined, { granularity: "grapheme" })
		: null;

/** Words and the spaces between them. Chinese and Japanese have no spaces, so the
 * segmenter finds their words. */
function wordsOf(part: string): string[] {
	if (wordSegmenter)
		return [...wordSegmenter.segment(part)].map((s) => s.segment);
	return part.split(/(\s)/).filter(Boolean);
}

function charsOf(word: string): string[] {
	if (graphemeSegmenter) {
		return [...graphemeSegmenter.segment(word)].map((s) => s.segment);
	}
	return [...word];
}

/** Lines of `text` no wider than `maxWidth`, breaking between words, and inside a word
 * (a long URL) only when it can't fit on a line of its own. */
export function wrapText(
	text: string,
	maxWidth: number,
	measure: (s: string) => number,
): string[] {
	const lines: string[] = [];
	for (const raw of text.split("\n")) {
		const part = raw.replace(/\s+/g, " ").trim();
		if (!part) continue;
		let current = "";
		const add = (piece: string) => {
			const test = current + piece;
			if (current.trim() && measure(test.trimEnd()) > maxWidth) {
				lines.push(current.trimEnd());
				current = piece.trimStart();
			} else {
				current = test;
			}
		};
		for (const word of wordsOf(part)) {
			if (word.trim() && measure(word) > maxWidth) {
				for (const char of charsOf(word)) add(char);
			} else {
				add(word);
			}
		}
		if (current.trim()) lines.push(current.trimEnd());
	}
	return lines;
}

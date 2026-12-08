/** What a text reveal steps through: words, letters or the text's own lines. Worked
 * out from the text alone, so the timing can count them without laying anything out,
 * and the draw maps them onto whatever lines the text wraps to. */

export type RevealUnit = "words" | "letters" | "lines";

export interface RevealUnitMap {
	/** The text's lines, spaces collapsed and trimmed, run together: what wrapped
	 * lines are cut from. */
	stream: string;
	/** The unit each UTF-16 position of `stream` belongs to; -1 for a space. */
	unitOf: Int32Array;
	count: number;
}

const wordSegmenter =
	typeof Intl !== "undefined" && "Segmenter" in Intl
		? new Intl.Segmenter(undefined, { granularity: "word" })
		: null;
const graphemeSegmenter =
	typeof Intl !== "undefined" && "Segmenter" in Intl
		? new Intl.Segmenter(undefined, { granularity: "grapheme" })
		: null;

/** Each line of `text` the way the draw wraps it: spaces collapsed, blank lines gone. */
export function revealParts(text: string): string[] {
	return text
		.split("\n")
		.map((raw) => raw.replace(/\s+/g, " ").trim())
		.filter(Boolean);
}

interface Piece {
	text: string;
	wordLike: boolean;
}

function wordPieces(part: string): Piece[] {
	if (wordSegmenter)
		return [...wordSegmenter.segment(part)].map((s) => ({
			text: s.segment,
			wordLike: !!s.isWordLike,
		}));
	return part
		.split(/(\s)/)
		.filter(Boolean)
		.map((text) => ({ text, wordLike: text.trim() !== "" }));
}

function graphemes(part: string): string[] {
	if (graphemeSegmenter)
		return [...graphemeSegmenter.segment(part)].map((s) => s.segment);
	return [...part];
}

export function revealUnitMap(text: string, unit: RevealUnit): RevealUnitMap {
	const parts = revealParts(text);
	const stream = parts.join("");
	const unitOf = new Int32Array(stream.length).fill(-1);
	let count = 0;
	let at = 0;
	const mark = (length: number, id: number) => {
		unitOf.fill(id, at, at + length);
		at += length;
	};
	for (const part of parts) {
		if (unit === "lines") {
			mark(part.length, count++);
			continue;
		}
		if (unit === "letters") {
			for (const g of graphemes(part)) mark(g.length, g === " " ? -1 : count++);
			continue;
		}
		// Punctuation rides with the word it touches: the one before it, or else the next.
		let pending = 0;
		let touching = false;
		for (const piece of wordPieces(part)) {
			if (piece.text.trim() === "") {
				if (pending > 0) {
					at -= pending;
					mark(pending, count++);
					pending = 0;
				}
				mark(piece.text.length, -1);
				touching = false;
			} else if (piece.wordLike) {
				const id = count++;
				if (pending > 0) {
					at -= pending;
					mark(pending, id);
					pending = 0;
				}
				mark(piece.text.length, id);
				touching = true;
			} else if (touching) {
				mark(piece.text.length, count - 1);
			} else {
				at += piece.text.length;
				pending += piece.text.length;
			}
		}
		if (pending > 0) {
			at -= pending;
			mark(pending, count++);
		}
	}
	return { stream, unitOf, count };
}

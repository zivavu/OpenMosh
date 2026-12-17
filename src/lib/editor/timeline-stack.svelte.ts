/** One time axis per editor, shared by every lane stacked under it. */

import { getContext, setContext, untrack, type Snippet } from "svelte";
import { findSnap, landedAt, type SnapPoint } from "../timeline/snap";
import { nextEditPoint } from "../timeline/edit-points";
import { edgeOvershoot, edgeScrollSpeed } from "../timeline/edge-scroll";
import { framedView, TimelineViewport } from "./timeline-viewport.svelte";
import { joinEdit, sharedEditSeq } from "./edit-clock";

/** How long the view takes to settle on the whole project after a drag. */
const FIT_EASE_MS = 180;

/** How close, on screen, a dragged edge has to come to a target to snap. */
const SNAP_PX = 7;
/** The least a group dragged across rows may slide to find room, on screen. */
const CROSS_LANE_PX = 32;
/** Beats closer than this on screen are left out of the targets. */
const MIN_BEAT_PX = 24;
/** Fastest the lane list scrolls under a drag, in px per second: rows are short. */
const MAX_ROW_SCROLL_PX = 900;
/** Narrower than the sideways zone: a row is barely taller than that. */
const ROW_EDGE_ZONE_PX = 10;

const KEY = Symbol("timeline-stack");

export class TimelineStackState {
	/** Whether the view chases the playhead; panning by hand takes it over. */
	followPlayhead = $state(true);

	/** The static playhead: where playback starts from. */
	staticTime = $state(0);

	/** The lane last touched, so a bare split shortcut knows which to cut. */
	activeLaneId = $state<string | null>(null);

	/** Clips playback goes round, and the editor's toggle; null where it can't repeat. */
	repeatClipIds = $state<string[]>([]);
	toggleRepeat = $state<((clipIds: string[]) => void) | null>(null);

	isRepeating(clipIds: string[]): boolean {
		const ids = this.repeatClipIds;
		return (
			clipIds.length > 0 &&
			clipIds.length === ids.length &&
			clipIds.every((id) => ids.includes(id))
		);
	}

	/** Split-at-time callbacks, keyed by lane id, for lanes that support it. */
	readonly #splitters = new Map<string, (time: number) => void>();

	/** Register a lane that can split its item at a time. Returns unregister. */
	registerSplitter(
		laneId: string,
		splitAt: (time: number) => void,
	): () => void {
		this.#splitters.set(laneId, splitAt);
		return () => this.#splitters.delete(laneId);
	}

	markLaneUsed(laneId: string): void {
		this.activeLaneId = laneId;
	}

	/** The lane track under the pointer, and where on it; null once it leaves. */
	#hover: { laneId: string; clientX: number } | null = null;

	/** Where a paste lands: under the pointer while it's over a lane, else at the
	 * start marker on the lane last touched. */
	pasteTarget(): { time: number; laneId: string | null } {
		const hover = this.#hover;
		return hover
			? { time: this.vp.clientXToTime(hover.clientX), laneId: hover.laneId }
			: { time: this.staticTime, laneId: this.activeLaneId };
	}

	// Every lane publishes its edges; a drag can land on any of them, plus the
	// track ends, the start marker and the beat grid.

	/** Tempo of the master track, for the beat grid. 0 = none known. */
	bpm = $state(0);
	beatOffset = $state(0);

	/** The target the current drag is snapped to, for the guide line. */
	snapGuide = $state<number | null>(null);
	/** What a clip drag reads by the pointer. */
	dragReadout = $state<{ x: number; y: number; text: string } | null>(null);

	readonly #snapSources = new Map<string, () => SnapPoint[]>();

	readonly #selectionSources = new Map<
		string,
		() => readonly { start: number; end: number }[]
	>();

	/** Register a lane's selected clips, for framing. Returns unregister. */
	registerSelectionSource(
		laneId: string,
		selected: () => readonly { start: number; end: number }[],
	): () => void {
		this.#selectionSources.set(laneId, selected);
		return () => this.#selectionSources.delete(laneId);
	}

	hasSelection(): boolean {
		for (const source of this.#selectionSources.values()) {
			if (source().length > 0) return true;
		}
		return false;
	}

	/** Frame the selected clips; with none, or with them framed already, the whole project. */
	frameSelection(): void {
		const duration = this.#getDuration();
		if (duration <= 0) return;
		let from = Infinity;
		let to = -Infinity;
		for (const source of this.#selectionSources.values()) {
			for (const c of source()) {
				from = Math.min(from, c.start);
				to = Math.max(to, c.end);
			}
		}
		const whole = { start: 0, end: duration };
		const target = to > from ? framedView(from, to, duration) : whole;
		const there =
			Math.abs(this.vp.viewStart - target.start) < 1e-3 &&
			Math.abs(this.vp.viewEnd - target.end) < 1e-3;
		this.followPlayhead = false;
		this.#easeView(() => (there ? whole : target));
	}

	/** Register a lane's edges as snap targets. Returns unregister. */
	registerSnapSource(laneId: string, edges: () => SnapPoint[]): () => void {
		this.#snapSources.set(laneId, edges);
		return () => this.#snapSources.delete(laneId);
	}

	/** The shift that lands one of `edges` on the nearest target, or 0 when none is near. */
	snapShift(
		edges: number[],
		exclude: ReadonlySet<string>,
		bypass = false,
	): number {
		if (bypass || this.laneWidth <= 0) {
			this.snapGuide = null;
			return 0;
		}
		const secPerPx = this.vp.viewDuration / this.laneWidth;
		// The grown end moves with the drag; snapping to it would hold the edge back.
		const duration = this.#drag?.duration ?? this.#getDuration();
		const targets: SnapPoint[] = [
			{ time: 0, ownerId: null },
			{ time: duration, ownerId: null },
			{ time: this.staticTime, ownerId: null },
		];
		for (const source of this.#snapSources.values()) targets.push(...source());
		const beatSec = this.bpm > 0 ? 60 / this.bpm : 0;
		const hit = findSnap(
			edges,
			targets,
			SNAP_PX * secPerPx,
			exclude,
			beatSec / secPerPx >= MIN_BEAT_PX ? beatSec : 0,
			this.beatOffset,
		);
		this.snapGuide = hit?.at ?? null;
		return hit?.shift ?? 0;
	}

	/** How far a group dragged into another row may slide to find room. */
	crossLaneTolerance(group: readonly { start: number; end: number }[]): number {
		const secPerPx =
			this.laneWidth > 0 ? this.vp.viewDuration / this.laneWidth : 0;
		const length =
			Math.max(...group.map((c) => c.end)) -
			Math.min(...group.map((c) => c.start));
		return Math.max(length, secPerPx * CROSS_LANE_PX);
	}

	/** snapShift() for a single edge: the time it should land on. */
	snapTime(time: number, exclude: ReadonlySet<string>, bypass = false): number {
		return time + this.snapShift([time], exclude, bypass);
	}

	/** Keep the guide only if a dragged edge reached it. */
	confirmSnap(edges: number[]): void {
		if (this.snapGuide !== null && !landedAt(edges, this.snapGuide)) {
			this.snapGuide = null;
		}
	}

	/** The drag is over; the guide goes with it. */
	endSnap(): void {
		this.snapGuide = null;
	}

	/** The editor's Ctrl+Z, for a drag that Esc takes back. */
	undoLatest = $state<(() => void) | null>(null);

	/** Grows the project when a drag carries clips past its end; null where the length is fixed. */
	growTo = $state<((length: number) => void) | null>(null);
	/** Puts `by` seconds before everything (negative takes them back out), when a
	 * drag carries clips past the start; null where it can't. */
	growFront = $state<((by: number) => void) | null>(null);
	maxLength = $state(Infinity);

	/** The view and length a clip drag started from, whether that view showed the
	 * whole project, the stamp of its undo entry, and the seconds it has added before
	 * the start. A box drag only scrolls, inside the project as it is. */
	#drag: {
		box: boolean;
		start: number;
		end: number;
		duration: number;
		whole: boolean;
		seq: number | null;
		front: number;
	} | null = null;
	/** The view easing back to the whole project after a drag. */
	#fitFrame = 0;

	get dragging(): boolean {
		return this.#drag !== null;
	}

	beginDrag(kind: "clips" | "box" = "clips"): void {
		cancelAnimationFrame(this.#fitFrame);
		const duration = this.#getDuration();
		const box = kind === "box";
		this.#drag = {
			box,
			start: this.vp.viewStart,
			end: this.vp.viewEnd,
			duration,
			whole:
				!box && this.vp.viewStart <= 1e-6 && this.vp.viewEnd >= duration - 1e-6,
			seq: null,
			front: 0,
		};
	}

	/** A drag that started on the whole project keeps it all in view as it grows,
	 * zooming out rather than scrolling. It never zooms back in mid-drag: the clips
	 * follow the pointer at one scale, and the view settles when the drag ends. */
	#widen(): void {
		if (!this.#drag?.whole) return;
		this.vp.viewStart = 0;
		this.vp.viewEnd = Math.max(this.vp.viewEnd, this.#getDuration());
	}

	/** Called inside the `asOneEdit` that records the drag's undo entry, so growing
	 * the front later joins that same entry. */
	markDragEdit(): void {
		const seq = sharedEditSeq();
		if (this.#drag && seq !== null) this.#drag.seq = seq;
	}

	/** Bring the seconds the drag has added before the start to `target`; giving it
	 * back stops at the length the drag started from. */
	growFrontTo(target: number): void {
		const drag = this.#drag;
		const grow = this.growFront;
		if (!drag || !grow) return;
		const room = this.maxLength - (this.#getDuration() - drag.front);
		const next = Math.max(0, Math.min(target, room));
		const by = next - drag.front;
		if (Math.abs(by) < 1e-9) return;
		drag.front = next;
		if (drag.seq === null) grow(by);
		else joinEdit(drag.seq, () => grow(by));
		this.#widen();
	}

	/** Seconds the drag in progress has added before the start. */
	get frontGrowth(): number {
		return this.#drag?.front ?? 0;
	}

	endDrag(): void {
		const view = this.#drag;
		this.#drag = null;
		this.#stopEdgeScroll();
		this.#stopRowScroll();
		if (!view) return;
		// Started on the whole project: ease to the whole of it again, however far it
		// grew or was pulled back in.
		if (view.whole) {
			this.#easeToWhole();
			return;
		}
		// Scrolling past the end ahead of the clips can leave the view hanging off it.
		this.vp.panView(0);
	}

	/** How far a dragged clip may go. */
	get dragLimit(): number {
		return this.growTo ? this.maxLength : this.#getDuration();
	}

	/** The pointer's time in a drag, held to the lane; past an edge the view scrolls instead. */
	dragTime(clientX: number): number {
		return this.vp.clientXToTime(clientX);
	}

	/** The dragged clips end at `end`: the project grows to hold them, and gives the
	 * growth back if they're pulled in again. */
	reach(end: number): void {
		const view = this.#drag;
		if (!this.growTo || !view) return;
		const length = Math.min(
			this.maxLength,
			Math.max(view.duration + view.front, end),
		);
		if (Math.abs(length - this.#getDuration()) > 1e-6) {
			const grow = this.growTo;
			if (view.seq === null) grow(length);
			else joinEdit(view.seq, () => grow(length));
		}
		this.#widen();
	}

	/** Zoom from the view a drag left to the whole project, briefly, not in one jump. */
	#easeToWhole(): void {
		this.#easeView(() => ({ start: 0, end: this.#getDuration() }));
	}

	/** Ease the view onto `target`, read each frame so a growing project is followed. */
	#easeView(target: () => { start: number; end: number }): void {
		const fromStart = this.vp.viewStart;
		const fromEnd = this.vp.viewEnd;
		const began = performance.now();
		const step = (now: number) => {
			const to = target();
			const t = Math.min(1, (now - began) / FIT_EASE_MS);
			const eased = 1 - (1 - t) ** 3;
			this.vp.viewStart = fromStart + (to.start - fromStart) * eased;
			this.vp.viewEnd = fromEnd + (to.end - fromEnd) * eased;
			if (t < 1) this.#fitFrame = requestAnimationFrame(step);
		};
		cancelAnimationFrame(this.#fitFrame);
		this.#fitFrame = requestAnimationFrame(step);
	}

	#edgeScroll: {
		clientX: number;
		reapply: () => void;
		frame: number;
		last: number;
	} | null = null;

	/** Scroll the view while a drag holds the pointer near or past a lane edge, faster
	 * the further out, calling `reapply` so the dragged clips follow. */
	edgeScroll(clientX: number, reapply: () => void): void {
		if (!this.#drag) return;
		const running = this.#edgeScroll;
		if (running) {
			running.clientX = clientX;
			running.reapply = reapply;
			return;
		}
		const r = this.#laneRect();
		if (!r || edgeOvershoot(clientX, r.left, r.right) === 0) return;
		this.#edgeScroll = {
			clientX,
			reapply,
			frame: requestAnimationFrame(this.#edgeScrollTick),
			last: performance.now(),
		};
	}

	#edgeScrollTick = (now: number): void => {
		const s = this.#edgeScroll;
		const r = this.#laneRect();
		const over = r ? edgeOvershoot(s?.clientX ?? 0, r.left, r.right) : 0;
		if (!s || !r || !this.#drag || over === 0) {
			this.#stopEdgeScroll();
			return;
		}
		// Capped, so a stalled frame doesn't throw the view.
		const dt = Math.min(0.05, (now - s.last) / 1000);
		s.last = now;
		const secPerPx = this.vp.viewDuration / r.width;
		const delta = Math.sign(over) * edgeScrollSpeed(over) * dt * secPerPx;
		if (this.#scrollDragView(delta)) s.reapply();
		s.frame = requestAnimationFrame(this.#edgeScrollTick);
	};

	#stopEdgeScroll(): void {
		if (this.#edgeScroll) cancelAnimationFrame(this.#edgeScroll.frame);
		this.#edgeScroll = null;
	}

	#rowScroll: {
		clientY: number;
		reapply: () => void;
		scroller: HTMLElement;
		frame: number;
		last: number;
	} | null = null;

	/** Scroll the lane list while a drag holds the pointer near or past its top or
	 * bottom, calling `reapply` so the dragged clips land on the row now under it. */
	edgeScrollRows(clientY: number, reapply: () => void): void {
		if (!this.#drag) return;
		const running = this.#rowScroll;
		if (running) {
			running.clientY = clientY;
			running.reapply = reapply;
			return;
		}
		const scroller = this.#rowScroller();
		if (!scroller) return;
		const r = scroller.getBoundingClientRect();
		if (edgeOvershoot(clientY, r.top, r.bottom, ROW_EDGE_ZONE_PX) === 0) return;
		this.#rowScroll = {
			clientY,
			reapply,
			scroller,
			frame: requestAnimationFrame(this.#rowScrollTick),
			last: performance.now(),
		};
	}

	#rowScrollTick = (now: number): void => {
		const s = this.#rowScroll;
		const r = s?.scroller.getBoundingClientRect();
		const over =
			s && r ? edgeOvershoot(s.clientY, r.top, r.bottom, ROW_EDGE_ZONE_PX) : 0;
		if (!s || !this.#drag || over === 0) {
			this.#stopRowScroll();
			return;
		}
		const dt = Math.min(0.05, (now - s.last) / 1000);
		s.last = now;
		const before = s.scroller.scrollTop;
		s.scroller.scrollTop +=
			Math.sign(over) * Math.min(MAX_ROW_SCROLL_PX, edgeScrollSpeed(over)) * dt;
		if (s.scroller.scrollTop !== before) s.reapply();
		s.frame = requestAnimationFrame(this.#rowScrollTick);
	};

	#stopRowScroll(): void {
		if (this.#rowScroll) cancelAnimationFrame(this.#rowScroll.frame);
		this.#rowScroll = null;
	}

	/** How far the lane list is scrolled down, so a point can be held to the rows
	 * while they scroll under it. */
	get rowScrollTop(): number {
		return this.#rowScroller()?.scrollTop ?? 0;
	}

	/** The nearest ancestor of the lane rows that scrolls them, if they overflow it. */
	#rowScroller(): HTMLElement | null {
		const [lane] = this.#laneEls.keys();
		for (let el = lane?.parentElement; el; el = el.parentElement) {
			const { overflowY } = getComputedStyle(el);
			if (
				(overflowY === "auto" || overflowY === "scroll") &&
				el.scrollHeight > el.clientHeight
			) {
				return el;
			}
		}
		return null;
	}

	/** Slide the view by `delta`. A project that can grow may be scrolled past its end,
	 * so the clips can be carried there. False when the view is already at the limit. */
	#scrollDragView(delta: number): boolean {
		const vp = this.vp;
		if (this.#drag?.whole) {
			// The whole project stays in view: past the end it zooms out instead, and
			// before the start there's nothing to scroll to.
			if (delta <= 0 || !this.growTo) return false;
			const end = Math.min(this.maxLength, vp.viewEnd + delta);
			if (end - vp.viewEnd < 1e-9) return false;
			vp.viewStart = 0;
			vp.viewEnd = end;
			return true;
		}
		const limit =
			this.growTo && !this.#drag?.box ? this.maxLength : this.#getDuration();
		const span = vp.viewEnd - vp.viewStart;
		const start = Math.max(0, Math.min(limit - span, vp.viewStart + delta));
		if (Math.abs(start - vp.viewStart) < 1e-9) return false;
		this.followPlayhead = false;
		vp.viewStart = start;
		vp.viewEnd = start + span;
		return true;
	}

	/** Contextual controls for each lane's selection, in the stack's one selection bar. */
	#selectionBars = $state<{ laneId: string; render: Snippet }[]>([]);

	/** Publish a lane's selection controls. Returns unregister. */
	registerSelectionBar(laneId: string, render: Snippet): () => void {
		untrack(() => {
			this.#selectionBars = [
				...this.#selectionBars.filter((b) => b.laneId !== laneId),
				{ laneId, render },
			];
		});
		return () =>
			untrack(() => {
				this.#selectionBars = this.#selectionBars.filter(
					(b) => b.laneId !== laneId,
				);
			});
	}

	/** The controls the selection bar shows, or null when nothing is selected. */
	get selectionBar(): Snippet | null {
		return this.#selectionBars.at(-1)?.render ?? null;
	}

	/** The active lane's split callback, or null when it has none. */
	get activeLaneSplitAt(): ((time: number) => void) | null {
		const id = this.activeLaneId;
		return id ? (this.#splitters.get(id) ?? null) : null;
	}

	readonly vp: TimelineViewport;

	/** Lane width in px, kept current by a ResizeObserver. */
	laneWidth = $state(0);

	/** Every mounted lane track; they share one geometry, so any can measure the axis. */
	readonly #trackEls = new Set<HTMLElement>();
	readonly #resizeObserver = new ResizeObserver((entries) => {
		const width = entries[entries.length - 1].contentRect.width;
		if (width > 0) this.laneWidth = width;
	});
	readonly #getDuration: () => number;
	readonly #getCurrentTime: () => number;
	readonly #seek: (time: number) => void;

	/** A plain wheel over a lane scrolls the lane list instead of zooming. */
	wheelScrollsLanes = false;

	constructor(
		getDuration: () => number,
		getCurrentTime: () => number,
		seek: (time: number) => void = () => {},
	) {
		this.#getDuration = getDuration;
		this.#getCurrentTime = getCurrentTime;
		this.#seek = seek;
		this.vp = new TimelineViewport(
			getDuration,
			() => this.#laneRect(),
			// Wheel-zoom pins the playhead when on screen, but only while following.
			() => (this.followPlayhead ? getCurrentTime() : null),
		);
	}

	#laneRect(): DOMRect | null {
		for (const el of this.#trackEls) {
			if (el.isConnected) return el.getBoundingClientRect();
		}
		return null;
	}

	get trackDuration(): number {
		return this.#getDuration();
	}

	get currentTime(): number {
		return this.#getCurrentTime();
	}

	/** Absolute track time → view-relative percent. */
	toPct(time: number): number {
		return this.vp.toPct(time);
	}

	/** Client-x pixel → absolute track time. */
	timeAt(clientX: number): number {
		return this.vp.clientXToTime(clientX);
	}

	/** Move the master clock; any lane can scrub, since there is no ruler row. */
	seekTo(time: number): void {
		this.followPlayhead = false;
		const clamped = Math.max(0, Math.min(this.#getDuration(), time));
		this.#seek(clamped);
	}

	/** Move the static playhead and the clock with it. */
	seekStatic(time: number): void {
		const clamped = Math.max(0, Math.min(this.#getDuration(), time));
		this.staticTime = clamped;
		this.followPlayhead = false;
		this.#seek(clamped);
	}

	/** The start marker to the next clip edge, project end or start either side. */
	jumpEdit(direction: -1 | 1): void {
		const points = [0, this.#getDuration()];
		for (const source of this.#snapSources.values())
			for (const p of source()) points.push(p.time);
		const to = nextEditPoint(points, this.staticTime, direction);
		if (to !== null) this.seekStatic(to);
	}

	/** The static playhead to where the clock is, leaving playback running. */
	markStartHere(): void {
		const time = this.#getCurrentTime();
		this.staticTime = Math.max(0, Math.min(this.#getDuration(), time));
	}

	/** Whether the clock has left the static playhead, so there's somewhere to mark. */
	get clockOffStart(): boolean {
		return Math.abs(this.#getCurrentTime() - this.staticTime) > 1e-3;
	}

	/** Put the clock back on the static marker when playback stops. */
	returnToStatic(): void {
		this.#seek(Math.max(0, Math.min(this.#getDuration(), this.staticTime)));
	}

	/** Track elements by lane id, for hit-testing a drag against the rows. */
	readonly #laneEls = new Map<HTMLElement, string>();

	/** The lane whose track spans `y`, or null between rows. */
	laneIdAt(y: number): string | null {
		for (const [el, id] of this.#laneEls) {
			const r = el.getBoundingClientRect();
			if (y >= r.top && y < r.bottom) return id;
		}
		return null;
	}

	/** Lanes whose rows overlap the band between two screen heights, top to bottom. */
	laneIdsBetween(y0: number, y1: number): string[] {
		const top = Math.min(y0, y1);
		const bottom = Math.max(y0, y1);
		return [...this.#laneEls]
			.map(([el, id]) => ({ id, r: el.getBoundingClientRect() }))
			.filter(({ r }) => r.bottom > top && r.top <= bottom)
			.sort((a, b) => a.r.top - b.r.top)
			.map(({ id }) => id);
	}

	/** Svelte action for the stack's root: Ctrl+wheel between lanes zooms too. */
	root = (node: HTMLElement) => {
		const detach = this.vp.attachModifierWheel(node, () => {
			this.followPlayhead = false;
		});
		return { destroy: detach };
	};

	/** Svelte action for a lane's track element; registers it as the axis geometry. */
	lane = (node: HTMLElement | SVGElement, laneId?: string) => {
		const el = node as HTMLElement;
		this.#trackEls.add(el);
		if (laneId) this.#laneEls.set(el, laneId);
		this.#resizeObserver.observe(el);
		if (this.laneWidth <= 0) {
			this.laneWidth = el.getBoundingClientRect().width;
		}
		// Any touch marks the lane a bare split shortcut aims at.
		const markUsed = () => {
			if (laneId) this.markLaneUsed(laneId);
		};
		el.addEventListener("pointerdown", markUsed, true);
		const hover = (e: PointerEvent) => {
			if (laneId) this.#hover = { laneId, clientX: e.clientX };
		};
		const leave = () => {
			if (this.#hover?.laneId === laneId) this.#hover = null;
		};
		el.addEventListener("pointerenter", hover);
		el.addEventListener("pointermove", hover);
		el.addEventListener("pointerleave", leave);
		const detachWheel = this.vp.attachWheel(
			node,
			() => {
				this.followPlayhead = false;
			},
			// Only named lanes sit in the scrolling list; the ruler and transports don't.
			() => this.wheelScrollsLanes && !!laneId,
		);
		return {
			destroy: () => {
				el.removeEventListener("pointerdown", markUsed, true);
				el.removeEventListener("pointerenter", hover);
				el.removeEventListener("pointermove", hover);
				el.removeEventListener("pointerleave", leave);
				leave();
				detachWheel();
				this.#resizeObserver.unobserve(el);
				this.#trackEls.delete(el);
				this.#laneEls.delete(el);
			},
		};
	};
}

export function setTimelineStack(
	state: TimelineStackState,
): TimelineStackState {
	return setContext(KEY, state);
}

/** The enclosing stack's axis. Throws when a lane is mounted outside a stack. */
export function getTimelineStack(): TimelineStackState {
	const state = tryGetTimelineStack();
	if (!state) {
		throw new Error("Timeline lane rendered outside a <TimelineStack>");
	}
	return state;
}

/** For components that render either inside a stack or standalone. */
export function tryGetTimelineStack(): TimelineStackState | undefined {
	return getContext<TimelineStackState | undefined>(KEY);
}

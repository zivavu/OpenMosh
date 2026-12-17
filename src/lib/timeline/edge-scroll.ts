/** Scrolling the timeline while a drag holds the pointer at or past a lane edge. */

/** Inside the lane, how close to an edge the pointer starts the scroll. */
export const EDGE_ZONE_PX = 24;
/** Screen pixels per second; past this the view would blur by. */
const MAX_SPEED_PX = 6000;

/** How far into the scroll zone the pointer is, in px: negative on the left, 0 clear of both. */
export function edgeOvershoot(
	clientX: number,
	left: number,
	right: number,
	zone = EDGE_ZONE_PX,
): number {
	if (right - left <= zone * 2) return 0;
	if (clientX < left + zone) return clientX - (left + zone);
	if (clientX > right - zone) return clientX - (right - zone);
	return 0;
}

/** Screen pixels per second for an overshoot, growing faster than the distance. */
export function edgeScrollSpeed(overshootPx: number): number {
	const d = Math.abs(overshootPx);
	return Math.min(MAX_SPEED_PX, 4 * d + 0.08 * d * d);
}

/** Fastest the lane list scrolls under a drag, in px per second: rows are short. */
const MAX_ROW_SCROLL_PX = 900;
/** Narrower than the sideways zone: a row is barely taller than that. */
const ROW_EDGE_ZONE_PX = 10;

/** The nearest ancestor of `el` that scrolls vertically, if its content overflows it. */
export function rowScrollerOf(
	el: Element | null | undefined,
): HTMLElement | null {
	for (let at = el?.parentElement; at; at = at.parentElement) {
		const { overflowY } = getComputedStyle(at);
		if (
			(overflowY === "auto" || overflowY === "scroll") &&
			at.scrollHeight > at.clientHeight
		) {
			return at;
		}
	}
	return null;
}

/** Scrolls a lane list while a drag holds the pointer near or past its top or
 * bottom, calling `reapply` after each step so what's dragged follows the rows. */
export class RowEdgeScroll {
	#run: {
		clientY: number;
		reapply: () => void;
		scroller: HTMLElement;
		frame: number;
		last: number;
	} | null = null;

	update(
		scroller: HTMLElement | null,
		clientY: number,
		reapply: () => void,
	): void {
		const running = this.#run;
		if (running) {
			running.clientY = clientY;
			running.reapply = reapply;
			return;
		}
		if (!scroller) return;
		const r = scroller.getBoundingClientRect();
		if (edgeOvershoot(clientY, r.top, r.bottom, ROW_EDGE_ZONE_PX) === 0) return;
		this.#run = {
			clientY,
			reapply,
			scroller,
			frame: requestAnimationFrame(this.#tick),
			last: performance.now(),
		};
	}

	#tick = (now: number): void => {
		const s = this.#run;
		if (!s) return;
		const r = s.scroller.getBoundingClientRect();
		const over = edgeOvershoot(s.clientY, r.top, r.bottom, ROW_EDGE_ZONE_PX);
		if (over === 0) {
			this.stop();
			return;
		}
		// Capped, so a stalled frame doesn't throw the list.
		const dt = Math.min(0.05, (now - s.last) / 1000);
		s.last = now;
		const before = s.scroller.scrollTop;
		s.scroller.scrollTop +=
			Math.sign(over) * Math.min(MAX_ROW_SCROLL_PX, edgeScrollSpeed(over)) * dt;
		if (s.scroller.scrollTop !== before) s.reapply();
		s.frame = requestAnimationFrame(this.#tick);
	};

	stop(): void {
		if (this.#run) cancelAnimationFrame(this.#run.frame);
		this.#run = null;
	}
}

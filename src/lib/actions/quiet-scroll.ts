import type { Attachment } from "svelte/attachments";

/** How long after the last wheel step the content takes the pointer back. */
const SETTLE_MS = 150;

/** While the wheel scrolls the element, its content ignores the pointer: rows sliding
 * under a still pointer would each start their hover transitions, a repaint a frame.
 * Wheel only, so a drag's auto-scroll still drops onto rows. */
export function quietScroll(): Attachment<HTMLElement> {
	return (node) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const settle = () => {
			delete node.dataset.scrolling;
			timer = undefined;
		};
		const onWheel = (e: WheelEvent) => {
			if (e.buttons !== 0) return;
			if (timer === undefined) node.dataset.scrolling = "";
			else clearTimeout(timer);
			timer = setTimeout(settle, SETTLE_MS);
		};
		node.addEventListener("wheel", onWheel, { passive: true });
		return () => {
			node.removeEventListener("wheel", onWheel);
			clearTimeout(timer);
			settle();
		};
	};
}

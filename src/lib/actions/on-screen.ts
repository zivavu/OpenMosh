import type { Attachment } from "svelte/attachments";

/** Called with whether an element is in view, scrolled-off or collapsed counting as not. */
type SeenCallback = (seen: boolean) => void;

const callbacks = new WeakMap<Element, SeenCallback>();
let observer: IntersectionObserver | null = null;

function sharedObserver(): IntersectionObserver {
	observer ??= new IntersectionObserver((entries) => {
		for (const entry of entries)
			callbacks.get(entry.target)?.(entry.isIntersecting);
	});
	return observer;
}

/** Report when the element enters or leaves the screen, so per-frame UI can rest.
 * Detaching reports it seen, so nothing stays marked hidden after it's gone. */
export function onScreen(onChange: SeenCallback): Attachment<Element> {
	return (node) => {
		if (typeof IntersectionObserver === "undefined") return;
		const io = sharedObserver();
		callbacks.set(node, onChange);
		io.observe(node);
		return () => {
			io.unobserve(node);
			callbacks.delete(node);
			onChange(true);
		};
	};
}

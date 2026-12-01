/** B held: the preview drops every effect, to judge the mosh against the media under it. */

export const compareView = $state({ on: false });

export const COMPARE_KEY = "b";

if (typeof window !== "undefined") {
	const release = () => (compareView.on = false);
	window.addEventListener("keyup", (e) => {
		if (e.key.toLowerCase() === COMPARE_KEY) release();
	});
	// The key can come up in another window, or under a modal that ate it.
	window.addEventListener("blur", release);
}

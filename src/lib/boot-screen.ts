/** The loader in index.html (`#boot`): up from the first paint until the app has
 * something to show. Whatever is still on its way holds it with `use:holdBootScreen`. */

/** Removed after this long: its own fade-out finishes inside it. */
const EXIT_MS = 180;

export interface BootScreen {
	hold(_node?: HTMLElement): { destroy(): void };
	release(): void;
}

export function createBootScreen(dismiss: () => void): BootScreen {
	let holds = 0;
	let released = false;

	const release = () => {
		if (holds > 0 || released) return;
		released = true;
		dismiss();
	};

	const hold = () => {
		if (released) return { destroy() {} };
		holds++;
		let active = true;
		return {
			destroy() {
				if (!active) return;
				active = false;
				holds--;
				// After the same flush, so a hold that replaces this one is counted first.
				queueMicrotask(release);
			},
		};
	};

	return { hold, release };
}

const bootScreen = createBootScreen(() => {
	const el = document.getElementById("boot");
	if (!el) return;
	if (!document.documentElement.classList.contains("booting")) {
		el.remove();
		return;
	}
	el.classList.add("gone");
	setTimeout(() => {
		el.remove();
		document.documentElement.classList.remove("booting");
	}, EXIT_MS);
});

export const holdBootScreen = bootScreen.hold;
export const releaseBootScreen = bootScreen.release;

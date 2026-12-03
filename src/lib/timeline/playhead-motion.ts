/** Moves a playing playhead on the compositor: one linear animation to where the clock
 * will reach the axis end, restarted only when the clock strays from it. Setting its
 * transform every frame re-layers the whole page every frame. */

/** How far the clock may stray, in px, before the animation is laid down again. */
const MAX_DRIFT = 1;

export interface PlayheadPlacement {
	/** Where the playhead stands now, px from the axis start. */
	x: number;
	/** How fast it moves, px a second; 0 holds it where it is. */
	speed: number;
	/** Where it runs to while moving, px. */
	endX: number;
}

const translate = (x: number) => `translate3d(${x.toFixed(2)}px, 0, 0)`;

export class PlayheadMotion {
	#el: HTMLElement | null = null;
	#animation: Animation | null = null;
	#from = 0;
	#speed = 0;
	#endX = 0;
	#last: PlayheadPlacement | null = null;

	attach = (el: HTMLElement) => {
		this.#el = el;
		if (this.#last) this.place(this.#last);
		return () => {
			this.#stop();
			this.#el = null;
		};
	};

	place(placement: PlayheadPlacement) {
		this.#last = placement;
		const el = this.#el;
		if (!el) return;
		const { x, speed, endX } = placement;
		if (speed <= 0 || endX <= x) {
			this.#stop();
			el.style.transform = translate(x);
			return;
		}
		if (this.#onCourse(placement)) return;
		this.#stop();
		el.style.transform = translate(x);
		this.#animation = el.animate(
			[{ transform: translate(x) }, { transform: translate(endX) }],
			{
				duration: ((endX - x) / speed) * 1000,
				easing: "linear",
				fill: "forwards",
			},
		);
		this.#from = x;
		this.#speed = speed;
		this.#endX = endX;
	}

	#onCourse({ x, speed, endX }: PlayheadPlacement): boolean {
		const animation = this.#animation;
		if (!animation || speed !== this.#speed || endX !== this.#endX)
			return false;
		const elapsed = Number(animation.currentTime ?? 0) / 1000;
		const shown = Math.min(this.#endX, this.#from + elapsed * this.#speed);
		return Math.abs(shown - x) < MAX_DRIFT;
	}

	#stop() {
		this.#animation?.cancel();
		this.#animation = null;
	}
}

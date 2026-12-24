/** How long an export has left, from how fast its frames have been going. */

/** Progress spent on setup (decoding the song, warming decoders) before frames start;
 * past it, progress is linear in frames. Mirrors `encodeVideo`. */
export const SETUP_SHARE = 0.15;

/** Too early to trust: a few frames in, the rate is mostly warm-up. */
const MIN_FRAME_SHARE = 0.03;

/** Seconds the shown estimate takes to settle most of the way onto a new one. */
const SETTLE = 3;

export class ExportClock {
	readonly startedAt: number;
	#first: { at: number; progress: number } | null = null;
	#latest: { at: number; progress: number } | null = null;
	#shown: { at: number; finishAt: number } | null = null;

	constructor(now: number) {
		this.startedAt = now;
	}

	/** Seconds since the export began. */
	elapsed(now: number): number {
		return Math.max(0, (now - this.startedAt) / 1000);
	}

	/** Call as progress lands: the rate is measured between landings, so waiting on a
	 * slow frame doesn't read as slowing down. */
	report(progress: number, now: number): void {
		if (progress < SETUP_SHARE) return;
		this.#first ??= { at: now, progress };
		if (this.#latest && progress <= this.#latest.progress) return;
		this.#latest = { at: now, progress };
	}

	/** Seconds left, or null while there's no steady rate to go on. Counts down between
	 * reports and eases onto each new estimate. */
	remaining(now: number): number | null {
		if (!this.#first || !this.#latest) return null;
		const done = this.#latest.progress - this.#first.progress;
		const took = this.#latest.at - this.#first.at;
		if (done < MIN_FRAME_SHARE || took <= 0) return null;
		const target =
			this.#latest.at + ((1 - this.#latest.progress) * took) / done;
		let finishAt = target;
		if (this.#shown) {
			const dt = Math.max(0, now - this.#shown.at) / 1000;
			const from = this.#shown.finishAt;
			finishAt = from + (target - from) * (1 - Math.exp(-dt / SETTLE));
		}
		this.#shown = { at: now, finishAt };
		return Math.max(0, (finishAt - now) / 1000);
	}
}

/** `0:42`, `12:05`, `1:02:05`. */
export function formatClock(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

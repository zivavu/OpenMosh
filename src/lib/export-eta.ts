/** How long an export has left, from how fast its frames have been going. */

/** Progress spent on setup (decoding the song, warming decoders) before frames start;
 * past it, progress is linear in frames. Mirrors `encodeVideo`. */
export const SETUP_SHARE = 0.15;

/** Too early to trust: a few frames in, the rate is mostly warm-up. */
const MIN_FRAME_SHARE = 0.03;

export class ExportClock {
	readonly startedAt: number;
	#framesFrom: { at: number; progress: number } | null = null;

	constructor(now: number) {
		this.startedAt = now;
	}

	/** Seconds since the export began. */
	elapsed(now: number): number {
		return Math.max(0, (now - this.startedAt) / 1000);
	}

	/** Seconds left, or null while there's no steady rate to go on. */
	remaining(progress: number, now: number): number | null {
		if (progress < SETUP_SHARE) return null;
		this.#framesFrom ??= { at: now, progress };
		const { at, progress: from } = this.#framesFrom;
		const done = progress - from;
		if (done < MIN_FRAME_SHARE || now <= at) return null;
		const perShare = (now - at) / 1000 / done;
		return Math.max(0, (1 - progress) * perShare);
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

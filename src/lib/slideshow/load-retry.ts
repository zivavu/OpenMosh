/** Waits before each new try at a slide that failed to load. Deep into a long export
 * the browser can fail a read under memory or disk pressure that works moments later. */
export const SLIDE_RETRY_DELAYS_MS = [500, 2000, 5000];

/** `load`, tried again after each delay while it throws. A cancelled export stops
 * waiting at once. */
export async function withRetries<T>(
	load: () => Promise<T>,
	signal?: AbortSignal,
	delays: readonly number[] = SLIDE_RETRY_DELAYS_MS,
	wait: (ms: number, signal?: AbortSignal) => Promise<void> = pause,
): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await load();
		} catch (err) {
			signal?.throwIfAborted();
			if (attempt >= delays.length) throw err;
			await wait(delays[attempt], signal);
		}
	}
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const done = () => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			done();
			reject(signal!.reason);
		};
		const timer = setTimeout(() => {
			done();
			resolve();
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

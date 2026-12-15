import type { RenderRequest, RenderResponse } from "./render-worker";
import type { GeneratedSpec } from "./types";

export interface RenderJob {
	spec: GeneratedSpec;
	width: number;
	height: number;
	type?: "image/png" | "image/jpeg";
}

/** What the pool needs of a worker, so tests can stand one in. */
export type RenderPort = Pick<
	Worker,
	"postMessage" | "addEventListener" | "terminate"
>;

export interface PoolOptions {
	workers: number;
	spawn: () => RenderPort;
	/** Called when a healthy worker finishes its batch; defaults to terminating it. */
	release?: (port: RenderPort) => void;
	/** Renders on this thread whatever the workers couldn't. */
	fallback: (job: RenderJob) => Promise<Blob>;
	onDone?: (done: number, total: number) => void;
	/** Aborting stops the workers at once and rejects with its reason, no blobs. */
	signal?: AbortSignal;
}

/** Each worker holds a supersampled buffer of ~100 MB at 1080p, so a few at most. */
const MAX_WORKERS = 3;

export function poolSize(jobs: number): number {
	const cores =
		typeof navigator === "undefined" ? 2 : navigator.hardwareConcurrency || 2;
	return Math.min(jobs, MAX_WORKERS, Math.max(1, cores - 1));
}

export function spawnRenderWorker(): RenderPort {
	return new Worker(new URL("./render-worker.ts", import.meta.url), {
		type: "module",
	});
}

/** Idle render workers kept warm across batches so shaders stay compiled; freed
 * after IDLE_TTL_MS without work so their GPU targets don't linger. */
const IDLE_TTL_MS = 30_000;
const warmPorts: RenderPort[] = [];
let warmTimer: ReturnType<typeof setTimeout> | null = null;
let warmReqId = 1;

function scheduleWarmEvict() {
	if (warmTimer) clearTimeout(warmTimer);
	if (warmPorts.length === 0) {
		warmTimer = null;
		return;
	}
	warmTimer = setTimeout(() => {
		warmTimer = null;
		while (warmPorts.length > 0) warmPorts.pop()!.terminate();
	}, IDLE_TTL_MS);
}

function checkoutWarmPort(): RenderPort {
	const reused = warmPorts.pop();
	if (reused) {
		if (warmPorts.length === 0 && warmTimer) {
			clearTimeout(warmTimer);
			warmTimer = null;
		}
		return reused;
	}
	return spawnRenderWorker();
}

function releaseWarmPort(port: RenderPort) {
	if (warmPorts.length >= MAX_WORKERS) {
		port.terminate();
		return;
	}
	warmPorts.push(port);
	scheduleWarmEvict();
}

/** Render one job on a warm worker (or fall back to the main thread). */
export async function renderOneOffThread(
	job: RenderJob,
	fallback: () => Promise<Blob>,
): Promise<Blob> {
	if (typeof Worker === "undefined") return fallback();
	let port: RenderPort;
	try {
		port = checkoutWarmPort();
	} catch {
		return fallback();
	}
	try {
		const blob = await ask(port, { id: warmReqId++, ...job });
		releaseWarmPort(port);
		return blob;
	} catch {
		port.terminate();
		return fallback();
	}
}

function ask(
	port: RenderPort,
	req: RenderRequest,
	cancel?: AbortSignal,
): Promise<Blob> {
	const listening = new AbortController();
	const { signal } = listening;
	return new Promise<Blob>((resolve, reject) => {
		if (cancel?.aborted) return reject(cancel.reason);
		cancel?.addEventListener("abort", () => reject(cancel.reason), { signal });
		port.addEventListener(
			"message",
			(e) => {
				const res = (e as MessageEvent<RenderResponse>).data;
				if (res.id !== req.id) return;
				if ("blob" in res) resolve(res.blob);
				else reject(new Error(res.error));
			},
			{ signal },
		);
		port.addEventListener(
			"error",
			(e) =>
				reject(new Error((e as ErrorEvent).message || "Render worker failed")),
			{ signal },
		);
		port.postMessage(req);
	}).finally(() => listening.abort());
}

/** Settles with `work`, or rejects as soon as `cancel` aborts. */
function unlessAborted<T>(work: Promise<T>, cancel?: AbortSignal): Promise<T> {
	if (!cancel) return work;
	return new Promise<T>((resolve, reject) => {
		const stop = () => reject(cancel.reason);
		if (cancel.aborted) return stop();
		cancel.addEventListener("abort", stop, { once: true });
		work
			.then(resolve, reject)
			.finally(() => cancel.removeEventListener("abort", stop));
	});
}

/**
 * Renders every job across the workers, results in job order. A worker that fails
 * (no WebGL2 in workers, a lost context, a crash) retires; its job and any left
 * unclaimed render on this thread afterwards.
 */
export async function renderInPool(
	jobs: RenderJob[],
	opts: PoolOptions,
): Promise<Blob[]> {
	const { signal } = opts;
	signal?.throwIfAborted();
	const out: Blob[] = new Array(jobs.length);
	const leftover: number[] = [];
	let next = 0;
	let done = 0;
	const finish = (i: number, blob: Blob) => {
		out[i] = blob;
		opts.onDone?.(++done, jobs.length);
	};

	const lane = async (port: RenderPort) => {
		let failed = false;
		try {
			while (next < jobs.length && !signal?.aborted) {
				const i = next++;
				try {
					const reqId = opts.release ? warmReqId++ : i;
					finish(i, await ask(port, { id: reqId, ...jobs[i] }, signal));
				} catch {
					failed = true;
					if (!signal?.aborted) leftover.push(i);
					return;
				}
			}
		} finally {
			if (failed || signal?.aborted || !opts.release) {
				port.terminate();
			} else {
				opts.release(port);
			}
		}
	};

	const ports: RenderPort[] = [];
	try {
		for (let k = 0; k < opts.workers; k++) ports.push(opts.spawn());
	} catch {
		// Workers unavailable: whatever spawned still runs, the rest falls back.
	}
	await Promise.all(ports.map(lane));
	signal?.throwIfAborted();

	for (let i = next; i < jobs.length; i++) leftover.push(i);
	for (const i of leftover.sort((a, b) => a - b)) {
		signal?.throwIfAborted();
		finish(i, await unlessAborted(opts.fallback(jobs[i]), signal));
	}
	return out;
}

/** Same as `renderInPool`, backed by the shared warm worker pool. */
export function renderInWarmPool(
	jobs: RenderJob[],
	opts: Omit<PoolOptions, "spawn" | "release">,
): Promise<Blob[]> {
	return renderInPool(jobs, {
		...opts,
		spawn: checkoutWarmPort,
		release: releaseWarmPort,
	});
}

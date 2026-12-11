import type {
	SlideBitmapRequest,
	SlideBitmapResponse,
} from "./slide-bitmap.worker";
import { decodeFitted } from "./fit-bitmap";

const MAX_WORKERS = 4;

interface Pending {
	resolve: (bitmap: ImageBitmap) => void;
	reject: (err: Error) => void;
}

let workers: Worker[] | null = null;
/** A worker that failed to load; every decode stays on this thread after it. */
let broken = false;
let nextWorker = 0;
let nextId = 1;
const pending = new Map<number, Pending>();

function spawn(): Worker {
	const worker = new Worker(
		new URL("./slide-bitmap.worker.ts", import.meta.url),
		{ type: "module" },
	);
	worker.onmessage = (e: MessageEvent<SlideBitmapResponse>) => {
		const res = e.data;
		const job = pending.get(res.id);
		if (!job) {
			if ("bitmap" in res) res.bitmap.close();
			return;
		}
		pending.delete(res.id);
		if ("bitmap" in res) job.resolve(res.bitmap);
		else job.reject(new Error(res.error));
	};
	worker.onerror = () => {
		broken = true;
		for (const job of pending.values()) job.reject(new Error("worker failed"));
		pending.clear();
		for (const w of workers ?? []) w.terminate();
		workers = null;
	};
	return worker;
}

function pool(): Worker[] | null {
	if (workers) return workers;
	if (broken || typeof Worker === "undefined") return null;
	const cores = navigator.hardwareConcurrency || 2;
	const count = Math.min(MAX_WORKERS, Math.max(1, cores - 2));
	try {
		workers = Array.from({ length: count }, spawn);
	} catch {
		return null;
	}
	return workers;
}

/** Decode and shrink off the main thread: on it, the shrink alone stalls frames,
 * and a slideshow cycling more slides than the cache holds decodes one per cut. */
export function decodeFittedOffThread(
	blob: Blob,
	cap: number,
): Promise<ImageBitmap> {
	const all = pool();
	if (!all) return decodeFitted(blob, cap);
	const worker = all[nextWorker++ % all.length];
	const id = nextId++;
	return new Promise<ImageBitmap>((resolve, reject) => {
		pending.set(id, { resolve, reject });
		worker.postMessage({ id, blob, cap } satisfies SlideBitmapRequest);
	}).catch(() => decodeFitted(blob, cap));
}

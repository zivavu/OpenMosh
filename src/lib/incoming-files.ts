/** Files the OS hands the installed app: opened with it (the manifest's
 * file_handlers) or shared to it (share_target, through the service worker). */

/** Matches the service worker's cache and the query it redirects to. */
const SHARED_CACHE = "shared-files";
const SHARED_PARAM = "shared";

interface LaunchParams {
	files: readonly FileSystemFileHandle[];
}

interface LaunchQueue {
	setConsumer(consumer: (params: LaunchParams) => void): void;
}

type SharedCache = Pick<Cache, "keys" | "match">;

/** Calls `take` with each batch of files the app is launched or shared with. */
export function onIncomingFiles(take: (files: File[]) => void) {
	const queue = (window as { launchQueue?: LaunchQueue }).launchQueue;
	queue?.setConsumer(async ({ files }) => {
		const read = await Promise.all(
			files.map((handle) => handle.getFile().catch(() => null)),
		);
		const found = read.filter((f): f is File => f !== null);
		if (found.length > 0) take(found);
	});

	const url = new URL(window.location.href);
	if (!url.searchParams.has(SHARED_PARAM)) return;
	url.searchParams.delete(SHARED_PARAM);
	history.replaceState(history.state, "", url);
	if (!("caches" in window)) return;
	void caches
		.open(SHARED_CACHE)
		.then(readShared)
		.then(async (found) => {
			await caches.delete(SHARED_CACHE);
			if (found.length > 0) take(found);
		})
		.catch(() => {});
}

/** The shared files in the order they were shared; the worker numbers them. */
export async function readShared(cache: SharedCache): Promise<File[]> {
	const index = (request: Request) =>
		Number(new URL(request.url).pathname.split("/").pop());
	const requests = [...(await cache.keys())].sort(
		(a, b) => index(a) - index(b),
	);
	const files: File[] = [];
	for (const request of requests) {
		const response = await cache.match(request);
		if (!response) continue;
		const name = decodeURIComponent(
			response.headers.get("x-file-name") ?? "shared",
		);
		const type = response.headers.get("content-type") ?? "";
		files.push(new File([await response.blob()], name, { type }));
	}
	return files;
}

// Offline copy of the app. The build prepends PRECACHE (core files) and VERSION
// (a hash of their contents), so a deploy gets its own cache. There's no
// skipWaiting: a new version takes over only once every tab on the old one has
// closed, so an open tab keeps finding the chunks it lazy-loads.
/* global PRECACHE, VERSION */

const CACHE = `openmosh-${VERSION}`;

self.addEventListener("install", (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith("openmosh-") && key !== CACHE)
						.map((key) => caches.delete(key)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

// Files shared to the installed app; the page reads and clears them on load. Not
// prefixed "openmosh-", which activate would clear.
const SHARED = "shared-files";

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (
		request.method === "POST" &&
		new URL(request.url).pathname === "/share-target"
	) {
		event.respondWith(keepShared(request));
		return;
	}
	if (request.method !== "GET") return;
	if (new URL(request.url).origin !== self.location.origin) return;

	// Pages go to the network first, so a deploy shows up on the next load.
	if (request.mode === "navigate") {
		event.respondWith(
			fetch(request).catch(() => offlinePage(new URL(request.url).pathname)),
		);
		return;
	}
	event.respondWith(
		caches.match(request).then((hit) => hit ?? fetchAndKeep(request)),
	);
});

/** The share sheet posts here (the manifest's share_target); there's no server to take it. */
async function keepShared(request) {
	try {
		const files = (await request.formData())
			.getAll("media")
			.filter((f) => f instanceof File);
		await caches.delete(SHARED);
		const cache = await caches.open(SHARED);
		await Promise.all(
			files.map((file, i) =>
				cache.put(
					`/shared-files/${i}`,
					// The body carries the file's type, or none when it has none.
					new Response(file, {
						headers: { "x-file-name": encodeURIComponent(file.name) },
					}),
				),
			),
		);
		return Response.redirect("/?shared", 303);
	} catch {
		return Response.redirect("/", 303);
	}
}

/** The precached page for a path: the app, a static page, or the 404. */
async function offlinePage(path) {
	const page =
		path === "/" || path === "/index.html"
			? "/index.html"
			: `${path.replace(/\/$/, "")}/index.html`;
	return (
		(await caches.match(page)) ??
		(await caches.match("/404.html")) ??
		(await caches.match("/index.html")) ??
		Response.error()
	);
}

// Fonts and optional codec/3D decoder chunks aren't in PRECACHE; each is kept on first use.
async function fetchAndKeep(request) {
	const response = await fetch(request);
	const pathname = new URL(request.url).pathname;
	if (
		response.ok &&
		(pathname.startsWith("/fonts/") || pathname.startsWith("/assets/"))
	) {
		const copy = response.clone();
		caches.open(CACHE).then((cache) => cache.put(request, copy));
	}
	return response;
}

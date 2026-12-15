/** IndexedDB storage for sequence media; `pools` maps ids to songs. */

import { getAllTrackIds } from "../audio/track-library";
import { request, transact } from "../idb";
import { requestPersistentStorage } from "../persistent-storage";
import { mediaTypeForName } from "../media/file-type";
import { PROXY_BUILD } from "../video/proxy-build";

export interface StoredSequenceMedia {
	id: string;
	name: string;
	blob: Blob;
	type: string;
	addedAt: number;
	/** Source mtime; part of the id, so a rebuilt File without it gets a new id. */
	lastModified?: number;
}

/** A <=1080p preview re-encode (see video/proxy.ts), keyed by its source's id. */
export interface StoredSequenceProxy {
	id: string;
	blob: Blob;
	addedAt: number;
	/** Transcoder build that made it (see PROXY_BUILD); absent means rebuild. */
	build?: number;
	/** The size it opened at; set once it has, so a reopen needn't open it again. */
	width?: number;
	height?: number;
}

/** What adding a file worked out about it, so reopening skips the decode. Keyed by
 * its source's id. */
export interface StoredMediaProbe {
	id: string;
	/** See PROBE_BUILD; another build is ignored. */
	build: number;
	addedAt: number;
	width: number;
	height: number;
	/** Videos only; 0 for images. */
	duration: number;
	/** The chip's picture. */
	thumb: Blob | null;
	/** Videos only, once every frame is decoded. */
	filmstrip?: Blob[];
}

/** A probe as the registry hands it over; storage stamps the rest. */
export type MediaProbe = Omit<StoredMediaProbe, "build" | "addedAt">;

/** Bump when a probe's thumbnail or filmstrip would come out differently. */
const PROBE_BUILD = 1;

export interface StoredMediaPool {
	key: string;
	sourceIds: string[];
	/** Pool media that came in only as a slideshow's slides: the pool lists the
	 * slideshow in their place. */
	slideIds?: string[];
	updatedAt: number;
}

/** One song's timeline; hundreds of KB a song, which outgrew localStorage. */
export interface StoredTimeline {
	/** The mode-prefixed track key: `seq:<id>` or `single:<id>`. */
	key: string;
	/** Shape is owned by the editor, like a session's `state`. */
	state: unknown;
	updatedAt: number;
}

/** Modes that resume from a session record rather than a song's media pool. */
export type SessionMode = "single" | "slideshow";

/** A resumable edit outside sequence mode; the media *is* the identity. */
export interface StoredSession {
	key: string;
	mode: SessionMode;
	/** What the upload screen shows: the song's name, or the media's. */
	label: string;
	/** The song this edit belongs to, when one was loaded. Older edits are keyed by it. */
	trackId?: string;
	sourceIds: string[];
	/** Mode-specific; shape is owned by whoever wrote it. */
	state: unknown;
	updatedAt: number;
}

const DB_NAME = "openmosh-sequence-media";
const STORE = "media";
const POOL_STORE = "pools";
const SESSION_STORE = "sessions";
const TIMELINE_STORE = "timelines";
const PROXY_STORE = "proxies";
const PROBE_STORE = "probes";
const DB_VERSION = 6;
/** Timelines nothing keeps (a video opened once in single mode) kept up to this many. */
const MAX_UNREFERENCED_TIMELINES = 8;
/** Fresh files land here until the pool save catches up, kept up to this many. */
const MAX_UNREFERENCED = 64;
/** Media this new is never pruned: its pool may not be saved yet, in this tab or another. */
const FRESH_MEDIA_MS = 10 * 60_000;

/** Unreferenced proxies kept up to this many; a session-scoped source has no pool. */
const MAX_UNREFERENCED_PROXIES = 16;

/** The name is percent-encoded so two names can't collapse onto one id. */
export function stableSourceId(file: File): string {
	return `src:${encodeURIComponent(file.name)}:${file.size}:${file.lastModified}`;
}

/** One shared connection; a connection per call deadlocks when the version changes. */
let dbPromise: Promise<IDBDatabase> | null = null;

const REQUIRED_STORES = [
	STORE,
	POOL_STORE,
	SESSION_STORE,
	TIMELINE_STORE,
	PROXY_STORE,
	PROBE_STORE,
];

function hasAllStores(db: IDBDatabase): boolean {
	return REQUIRED_STORES.every((name) => db.objectStoreNames.contains(name));
}

/** Omit `version` to open at the stored version. */
function openAt(version?: number): Promise<IDBDatabase> {
	return new Promise<IDBDatabase>((resolve, reject) => {
		const req =
			version === undefined
				? indexedDB.open(DB_NAME)
				: indexedDB.open(DB_NAME, version);
		// Guarded: v1 databases already have `media`, so upgrading must only add the
		// missing store.
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(STORE)) {
				db.createObjectStore(STORE, { keyPath: "id" });
			}
			if (!db.objectStoreNames.contains(POOL_STORE)) {
				db.createObjectStore(POOL_STORE, { keyPath: "key" });
			}
			if (!db.objectStoreNames.contains(SESSION_STORE)) {
				db.createObjectStore(SESSION_STORE, { keyPath: "key" });
			}
			if (!db.objectStoreNames.contains(TIMELINE_STORE)) {
				db.createObjectStore(TIMELINE_STORE, { keyPath: "key" });
			}
			if (!db.objectStoreNames.contains(PROXY_STORE)) {
				db.createObjectStore(PROXY_STORE, { keyPath: "id" });
			}
			if (!db.objectStoreNames.contains(PROBE_STORE)) {
				db.createObjectStore(PROBE_STORE, { keyPath: "id" });
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
		// Another connection holds the old version open; fail loudly rather than
		// hang, since callers can retry.
		req.onblocked = () =>
			reject(
				new Error("openmosh-sequence-media upgrade blocked by another tab"),
			);
	});
}

async function readAll<T>(store: string): Promise<T[]> {
	const db = await openDb();
	return transact(db, store, "readonly", (tx) =>
		request(tx.objectStore(store).getAll() as IDBRequest<T[]>),
	);
}

async function readOne<T>(store: string, key: string): Promise<T | undefined> {
	const db = await openDb();
	return transact(db, store, "readonly", (tx) =>
		request(tx.objectStore(store).get(key) as IDBRequest<T | undefined>),
	);
}

async function write(
	store: string,
	body: (store: IDBObjectStore) => void,
): Promise<void> {
	const db = await openDb();
	await transact(db, store, "readwrite", (tx) => {
		body(tx.objectStore(store));
		// Committed now, not on auto-commit: a write started as the page unloads still lands.
		// Safari before 15 has no commit(); it auto-commits.
		if (typeof tx.commit === "function") tx.commit();
	});
}

function openDb(): Promise<IDBDatabase> {
	if (dbPromise) return dbPromise;
	dbPromise = (async () => {
		// Opened without a version first: DB_VERSION is a floor, and asking for a
		// specific version fails against a database already past it.
		let db = await openAt();
		// A database at/past the version but missing a store can't be repaired by
		// reopening, since `upgradeneeded` only fires on a bump; force the next version.
		if (db.version < DB_VERSION || !hasAllStores(db)) {
			const next = Math.max(DB_VERSION, db.version + 1);
			db.close();
			db = await openAt(next);
		}
		// Another tab upgrading needs us out of the way; the handle is dead
		// afterwards, so drop it and let the next call reopen.
		db.onversionchange = () => {
			db.close();
			dbPromise = null;
		};
		db.onclose = () => {
			dbPromise = null;
		};
		return db;
	})();
	// Don't cache a rejection: the blocking tab may be gone by the next call.
	const pending = dbPromise;
	pending.catch(() => {
		if (dbPromise === pending) dbPromise = null;
	});
	return pending;
}

export async function getAllSequenceMedia(): Promise<StoredSequenceMedia[]> {
	const all = await readAll<StoredSequenceMedia>(STORE);
	return all.sort((a, b) => a.addedAt - b.addedAt);
}

/** Just the ids; a full getAll deserializes a blob per record. */
export async function getAllSequenceMediaIds(): Promise<Set<string>> {
	const db = await openDb();
	const keys = await transact(db, STORE, "readonly", (tx) =>
		request(tx.objectStore(STORE).getAllKeys()),
	);
	return new Set(keys.map(String));
}

/** The named entries only, in the order asked for, skipping ids that are gone. */
export async function getSequenceMediaByIds(
	ids: string[],
): Promise<StoredSequenceMedia[]> {
	if (ids.length === 0) return [];
	const db = await openDb();
	const found = await transact(db, STORE, "readonly", (tx) => {
		const store = tx.objectStore(STORE);
		return Promise.all(
			ids.map((id) =>
				request(store.get(id) as IDBRequest<StoredSequenceMedia | undefined>),
			),
		);
	});
	return found.filter((m) => m !== undefined);
}

/** The stored preview proxy for this file, keyed by the same id as the media. */
export async function getSequenceMediaProxy(file: File): Promise<File | null> {
	try {
		const db = await openDb();
		if (!hasAllStores(db)) return null;
		const entry = await readOne<StoredSequenceProxy>(
			PROXY_STORE,
			stableSourceId(file),
		);
		if (!entry?.blob) return null;
		// Made by an older transcoder: drop it and let the caller build a current one.
		if (entry.build !== PROXY_BUILD) {
			void deleteSequenceProxy(entry.id).catch(() => {});
			return null;
		}
		return new File([entry.blob], file.name, { type: "video/mp4" });
	} catch {
		return null;
	}
}

/** A stored proxy that has opened before, with the size it opened at. */
export async function getCheckedSequenceMediaProxy(
	file: File,
): Promise<{ proxy: File; width: number; height: number } | null> {
	try {
		const entry = await readOne<StoredSequenceProxy>(
			PROXY_STORE,
			stableSourceId(file),
		);
		if (!entry?.blob || entry.build !== PROXY_BUILD) return null;
		if (!entry.width || !entry.height) return null;
		return {
			proxy: new File([entry.blob], file.name, { type: "video/mp4" }),
			width: entry.width,
			height: entry.height,
		};
	} catch {
		return null;
	}
}

/** Forget that this file's proxy opened, so the next open checks it again. */
export async function uncheckSequenceMediaProxy(file: File): Promise<void> {
	const db = await openDb();
	await transact(db, PROXY_STORE, "readwrite", async (tx) => {
		const store = tx.objectStore(PROXY_STORE);
		const entry = await request(
			store.get(stableSourceId(file)) as IDBRequest<
				StoredSequenceProxy | undefined
			>,
		);
		if (entry) store.put({ ...entry, width: undefined, height: undefined });
	});
}

export function putSequenceMediaProxy(
	file: File,
	proxy: Blob,
	opened?: { width: number; height: number },
): Promise<void> {
	const entry: StoredSequenceProxy = {
		id: stableSourceId(file),
		blob: proxy,
		addedAt: Date.now(),
		build: PROXY_BUILD,
		width: opened?.width,
		height: opened?.height,
	};
	return write(PROXY_STORE, (store) => {
		store.put(entry);
	});
}

/** Drops the stored proxy for this file; one that won't open fails on every retry. */
export async function deleteSequenceMediaProxy(file: File): Promise<void> {
	await deleteSequenceProxy(stableSourceId(file));
}

export function getAllSequenceProxies(): Promise<StoredSequenceProxy[]> {
	return readAll<StoredSequenceProxy>(PROXY_STORE);
}

export function deleteSequenceProxy(id: string): Promise<void> {
	return write(PROXY_STORE, (store) => {
		store.delete(id);
	});
}

export async function deleteSequenceProxies(
	ids: Iterable<string>,
): Promise<void> {
	const list = [...ids];
	if (list.length === 0) return;
	await write(PROXY_STORE, (store) => {
		for (const id of list) store.delete(id);
	});
}

export function clearSequenceProxies(): Promise<void> {
	return write(PROXY_STORE, (store) => {
		store.clear();
	});
}

export async function deleteSequenceMediaMany(
	ids: Iterable<string>,
): Promise<void> {
	const list = [...ids];
	if (list.length === 0) return;
	await write(STORE, (store) => {
		for (const id of list) store.delete(id);
	});
}

/** The stored probes for these ids; a miss, or storage that won't read, is left out. */
export async function getMediaProbes(
	ids: readonly string[],
): Promise<Map<string, StoredMediaProbe>> {
	const found = new Map<string, StoredMediaProbe>();
	if (ids.length === 0) return found;
	try {
		const db = await openDb();
		const entries = await transact(db, PROBE_STORE, "readonly", (tx) => {
			const store = tx.objectStore(PROBE_STORE);
			return Promise.all(
				ids.map((id) =>
					request(store.get(id) as IDBRequest<StoredMediaProbe | undefined>),
				),
			);
		});
		for (const e of entries) {
			if (e?.build === PROBE_BUILD) found.set(e.id, e);
		}
	} catch {
		// Nothing cached; the caller decodes.
	}
	return found;
}

/** One transaction for the batch. */
export async function putMediaProbes(probes: MediaProbe[]): Promise<void> {
	if (probes.length === 0) return;
	const addedAt = Date.now();
	await write(PROBE_STORE, (store) => {
		for (const p of probes) store.put({ ...p, build: PROBE_BUILD, addedAt });
	});
}

/** Adds a finished filmstrip to the probe already stored for `id`. */
export async function putMediaProbeFilmstrip(
	id: string,
	filmstrip: Blob[],
): Promise<void> {
	const db = await openDb();
	await transact(db, PROBE_STORE, "readwrite", async (tx) => {
		const store = tx.objectStore(PROBE_STORE);
		const probe = await request(
			store.get(id) as IDBRequest<StoredMediaProbe | undefined>,
		);
		if (probe?.build === PROBE_BUILD) store.put({ ...probe, filmstrip });
	});
}

/** One transaction for the batch; a call per file meant a few hundred database opens. */
export async function putSequenceMedia(
	entries: { id: string; file: File }[],
): Promise<void> {
	if (entries.length === 0) return;
	// First save of real work: ask to be exempt from quota eviction.
	void requestPersistentStorage();
	const addedAt = Date.now();
	await write(STORE, (store) => {
		for (const { id, file } of entries) {
			const entry: StoredSequenceMedia = {
				id,
				name: file.name,
				blob: file,
				type: file.type,
				addedAt,
				lastModified: file.lastModified,
			};
			store.put(entry);
		}
	});
}

/** Only pruning and the storage manager delete blobs; removing a source just unlinks it.
 * Its probe goes with it. */
export async function deleteSequenceMedia(id: string): Promise<void> {
	const db = await openDb();
	await transact(db, [STORE, PROBE_STORE], "readwrite", (tx) => {
		tx.objectStore(STORE).delete(id);
		tx.objectStore(PROBE_STORE).delete(id);
		if (typeof tx.commit === "function") tx.commit();
	});
}

/** A write refused because another tab changed or deleted the record since this tab
 * last read or wrote it: writing would replace that tab's newer work. */
export class StaleWriteError extends Error {
	constructor() {
		super("Changed in another tab");
		this.name = "StaleWriteError";
	}
}

/** Each record's `updatedAt` as this tab last saw it, null once seen absent. */
const seenStamps = new Map<string, number | null>();
/** Records another tab saved or deleted after this one last read them. */
const staleRecords = new Set<string>();

const stampKey = (store: string, key: string) => `${store}\n${key}`;

interface SaveNotice {
	id: string;
	updatedAt: number | null;
}

/** Tabs tell each other about every save and delete. Checked in memory, so a write
 * started as the page unloads is still queued at once rather than after a read. */
const saveNotices =
	typeof BroadcastChannel === "function"
		? new BroadcastChannel("openmosh-saves")
		: null;
saveNotices?.addEventListener("message", (e: MessageEvent<SaveNotice>) => {
	const { id, updatedAt } = e.data;
	if (seenStamps.has(id) && seenStamps.get(id) !== updatedAt)
		staleRecords.add(id);
});

function noteSaved(store: string, key: string, updatedAt: number | null) {
	const id = stampKey(store, key);
	seenStamps.set(id, updatedAt);
	staleRecords.delete(id);
	saveNotices?.postMessage({ id, updatedAt } satisfies SaveNotice);
}

async function readSeen<T extends { updatedAt: number }>(
	store: string,
	key: string,
): Promise<T | undefined> {
	const record = await readOne<T>(store, key);
	const id = stampKey(store, key);
	seenStamps.set(id, record?.updatedAt ?? null);
	staleRecords.delete(id);
	return record;
}

/** Put `body` unless another tab saved or deleted the record since this tab read it;
 * throws StaleWriteError then. */
async function putUnlessStale<T extends { key: string; updatedAt: number }>(
	store: string,
	body: Omit<T, "updatedAt">,
): Promise<void> {
	const id = stampKey(store, body.key);
	if (staleRecords.has(id)) throw new StaleWriteError();
	// First save of real work: ask to be exempt from quota eviction.
	void requestPersistentStorage();
	// Strictly newer than what this tab saw, so two writes never share a stamp.
	const record = {
		...body,
		updatedAt: Math.max(Date.now(), (seenStamps.get(id) ?? 0) + 1),
	} as T;
	await write(store, (os) => {
		os.put(record);
	});
	noteSaved(store, body.key, record.updatedAt);
}

/** The media ids saved for a song, or null when it has no pool yet. */
export async function loadMediaPool(key: string): Promise<string[] | null> {
	const pool = await readSeen<StoredMediaPool>(POOL_STORE, key);
	return pool ? pool.sourceIds : null;
}

/** See `StoredMediaPool.slideIds`. */
export async function loadMediaPoolSlides(key: string): Promise<string[]> {
	const pool = await readSeen<StoredMediaPool>(POOL_STORE, key);
	return Array.isArray(pool?.slideIds) ? pool.slideIds : [];
}

export function saveMediaPool(
	key: string,
	sourceIds: string[],
	slideIds: string[] = [],
): Promise<void> {
	const pooled = new Set(sourceIds);
	const slides = slideIds.filter((id) => pooled.has(id));
	return putUnlessStale<StoredMediaPool>(POOL_STORE, {
		key,
		sourceIds,
		...(slides.length > 0 ? { slideIds: slides } : {}),
	});
}

export function getAllMediaPools(): Promise<StoredMediaPool[]> {
	return readAll<StoredMediaPool>(POOL_STORE);
}

export function deleteMediaPool(key: string): Promise<void> {
	noteSaved(POOL_STORE, key, null);
	return write(POOL_STORE, (store) => {
		store.delete(key);
	});
}

export function getAllSessions(): Promise<StoredSession[]> {
	return readAll<StoredSession>(SESSION_STORE);
}

export async function getSession(key: string): Promise<StoredSession | null> {
	return (await readSeen<StoredSession>(SESSION_STORE, key)) ?? null;
}

/** Whether a session is stored, without counting as this tab having seen it. */
export async function hasSession(key: string): Promise<boolean> {
	const db = await openDb();
	const found = await transact(db, SESSION_STORE, "readonly", (tx) =>
		request(tx.objectStore(SESSION_STORE).getKey(key)),
	);
	return found !== undefined;
}

export function putSession(
	entry: Omit<StoredSession, "updatedAt">,
): Promise<void> {
	return putUnlessStale<StoredSession>(SESSION_STORE, entry);
}

export function deleteSession(key: string): Promise<void> {
	noteSaved(SESSION_STORE, key, null);
	return write(SESSION_STORE, (store) => {
		store.delete(key);
	});
}

/** One song's stored timeline, or null when it has none. */
export async function getTimeline(key: string): Promise<unknown | null> {
	const entry = await readSeen<StoredTimeline>(TIMELINE_STORE, key);
	return entry ? entry.state : null;
}

export function putTimeline(key: string, state: unknown): Promise<void> {
	return putUnlessStale<StoredTimeline>(TIMELINE_STORE, { key, state });
}

export async function getAllTimelines(): Promise<StoredTimeline[]> {
	return (await readAll<StoredTimeline>(TIMELINE_STORE)) ?? [];
}

export function deleteTimeline(key: string): Promise<void> {
	noteSaved(TIMELINE_STORE, key, null);
	return write(TIMELINE_STORE, (store) => {
		store.delete(key);
	});
}

/** Autosaves land every pause in editing; a prune reads every record, so it runs
 * at most this often from them. */
const PRUNE_INTERVAL_MS = 60_000;
let lastPruneAt = -Infinity;

/** pruneSequenceMedia for the autosave paths: skipped when one ran recently. */
export function pruneSequenceMediaThrottled(now = Date.now()): Promise<void> {
	if (now - lastPruneAt < PRUNE_INTERVAL_MS) return Promise.resolve();
	lastPruneAt = now;
	return pruneSequenceMedia();
}

/** Held while media is written ahead of what points at it, in any tab: a prune in
 * between would see that media as unreferenced. */
const MEDIA_WRITES_LOCK = "openmosh-media-writes";

function locks(): LockManager | null {
	return typeof navigator !== "undefined" && navigator.locks
		? navigator.locks
		: null;
}

/** Run a write that stores media before the record that keeps it, out of a prune's way. */
export async function withMediaWrites<T>(write: () => Promise<T>): Promise<T> {
	const manager = locks();
	return manager ? manager.request(MEDIA_WRITES_LOCK, write) : write();
}

/** Drops media no project or edit references, except the newest MAX_UNREFERENCED
 * and any added in the last few minutes. Projects and edits themselves go only when
 * the user deletes them. Skipped while any tab is part way through writing media and
 * its records. */
export async function pruneSequenceMedia(): Promise<void> {
	const manager = locks();
	if (!manager) return pruneNow();
	await manager.request(
		MEDIA_WRITES_LOCK,
		{ ifAvailable: true },
		async (lock) => {
			if (lock) await pruneNow();
		},
	);
}

async function pruneNow(): Promise<void> {
	const pools = await getAllMediaPools();

	const allSessions = await getAllSessions();
	const orphaned = allSessions.filter(isLegacySonglessSlideshow);
	if (orphaned.length > 0) {
		for (const stale of orphaned) noteSaved(SESSION_STORE, stale.key, null);
		await write(SESSION_STORE, (store) => {
			for (const stale of orphaned) store.delete(stale.key);
		});
	}

	const sessions = allSessions.filter((s) => !orphaned.includes(s));

	await pruneTimelines(pools, sessions);

	const referenced = new Set<string>();
	for (const pool of pools) {
		for (const id of pool.sourceIds) referenced.add(id);
	}
	// Sessions hold the only reference to single/slideshow media; miss these and
	// resuming comes back empty.
	for (const session of sessions) {
		for (const id of session.sourceIds) referenced.add(id);
	}

	const now = Date.now();
	// Read keys first so referenced media blobs are never deserialized during pruning.
	const unreferenced = (
		await readUnreferencedStamps(STORE, referenced, MAX_UNREFERENCED)
	).sort((a, b) => a.addedAt - b.addedAt);
	const staleMediaIds: string[] = [];
	for (const entry of unreferenced.slice(0, -MAX_UNREFERENCED)) {
		if (now - entry.addedAt < FRESH_MEDIA_MS) continue;
		staleMediaIds.push(entry.id);
	}
	await deleteSequenceMediaMany(staleMediaIds);

	// A proxy whose source is gone can never be looked up again, since its id
	// derives from the source file.
	const staleProxies = (
		await readUnreferencedStamps(
			PROXY_STORE,
			referenced,
			MAX_UNREFERENCED_PROXIES,
		)
	)
		.sort((a, b) => b.addedAt - a.addedAt)
		.slice(MAX_UNREFERENCED_PROXIES);
	await deleteSequenceProxies(staleProxies.map((e) => e.id));

	await pruneProbes(now);
}

/** Timestamps of unreferenced records in `storeName`, skipping blob reads when at or under `keep`. */
async function readUnreferencedStamps(
	storeName: string,
	referenced: Set<string>,
	keep: number,
): Promise<{ id: string; addedAt: number }[]> {
	const db = await openDb();
	return transact(db, storeName, "readonly", async (tx) => {
		const store = tx.objectStore(storeName);
		const keys = await request(store.getAllKeys() as IDBRequest<string[]>);
		const unref = keys.filter((id) => !referenced.has(id));
		if (unref.length <= keep) return [];
		const entries = await Promise.all(
			unref.map((id) =>
				request(
					store.get(id) as IDBRequest<
						{ id: string; addedAt: number } | undefined
					>,
				),
			),
		);
		const out: { id: string; addedAt: number }[] = [];
		for (const e of entries) {
			if (e) out.push({ id: e.id, addedAt: e.addedAt });
		}
		return out;
	});
}

/** Probes whose media was never stored. A fresh one may still be waiting on its media. */
async function pruneProbes(now: number) {
	const mediaIds = await getAllSequenceMediaIds();
	const stale = (await readUnreferencedStamps(PROBE_STORE, mediaIds, 0)).filter(
		(p) => now - p.addedAt >= FRESH_MEDIA_MS,
	);
	if (stale.length === 0) return;
	await write(PROBE_STORE, (store) => {
		for (const p of stale) store.delete(p.id);
	});
}

/** A song-less slideshow keyed by its media, from before a slideshow carried its own
 * key. Nothing opens one, so a prune deletes it. */
export function isLegacySonglessSlideshow(session: StoredSession): boolean {
	return (
		session.mode === "slideshow" &&
		!session.trackId &&
		!isOwnSessionKey(session.key)
	);
}

/** An edit keyed by its own id (`single:p:…`), not by the song or file it began with. */
export function isOwnSessionKey(key: string): boolean {
	return /^(?:single|slideshow):p:/.test(key);
}

/** The timelines a session's editor saves to: its own, else its song's, else its video's. */
export function sessionTimelineKeys(session: StoredSession): string[] {
	if (session.mode !== "single") return [];
	// The editor keys a single edit's timeline exactly as the session.
	if (isOwnSessionKey(session.key)) return [session.key];
	if (session.trackId) return [`single:${session.trackId}`];
	const id = session.sourceIds[0];
	const parts = id?.startsWith("src:") ? id.slice(4).split(":") : [];
	if (parts.length !== 3) return [];
	let name = parts[0];
	try {
		name = decodeURIComponent(name);
	} catch {
		// Not our encoding; the raw form can't match a video key anyway.
	}
	return [`single:video:${name}:${parts[1]}:${parts[2]}`];
}

/** Drop timelines nothing kept points at, past the newest few: a project's timeline
 * lives exactly as long as its pool, whatever else gets opened meanwhile. */
async function pruneTimelines(
	pools: StoredMediaPool[],
	sessions: StoredSession[],
): Promise<void> {
	const kept = new Set<string>();
	for (const pool of pools) {
		kept.add(`seq:${pool.key}`);
		// Saved before the mode prefix existed.
		kept.add(pool.key);
	}
	for (const session of sessions) {
		for (const key of sessionTimelineKeys(session)) kept.add(key);
	}
	// A song keeps its single-mode timeline: the BPM found for it lives there.
	for (const id of await getAllTrackIds()) kept.add(`single:${id}`);

	const db = await openDb();
	const keys = await transact(db, TIMELINE_STORE, "readonly", (tx) =>
		request(tx.objectStore(TIMELINE_STORE).getAllKeys()),
	);
	const loose = keys.map(String).filter((key) => !kept.has(key));
	if (loose.length <= MAX_UNREFERENCED_TIMELINES) return;
	const entries = (
		await Promise.all(
			loose.map((key) => readOne<StoredTimeline>(TIMELINE_STORE, key)),
		)
	).filter((t) => t !== undefined);
	entries.sort((a, b) => b.updatedAt - a.updatedAt);
	const stale = entries.slice(MAX_UNREFERENCED_TIMELINES);
	if (stale.length === 0) return;
	for (const s of stale) noteSaved(TIMELINE_STORE, s.key, null);
	await write(TIMELINE_STORE, (store) => {
		for (const s of stale) store.delete(s.key);
	});
}

/** Rebuilds a `File`; the constructor defaults `lastModified` to `Date.now()`. */
export function storedMediaToFile(entry: StoredSequenceMedia): File {
	return new File([entry.blob], entry.name, {
		// Stored untyped before intake typed files from their names.
		type: entry.type || entry.blob.type || mediaTypeForName(entry.name),
		lastModified: entry.lastModified ?? lastModifiedFromId(entry.id),
	});
}

/** Records written before `lastModified` existed still encode it in the id. */
function lastModifiedFromId(id: string): number {
	const n = Number(id.slice(id.lastIndexOf(":") + 1));
	return Number.isFinite(n) ? n : 0;
}

/** The stores a backup carries; proxies rebuild themselves. */
export type BackupStoreName =
	| typeof STORE
	| typeof POOL_STORE
	| typeof SESSION_STORE
	| typeof TIMELINE_STORE;

/** Write records exactly as a backup holds them, timestamps included. */
export async function putBackupRecords(
	store: BackupStoreName,
	entries: object[],
): Promise<void> {
	if (entries.length === 0) return;
	void requestPersistentStorage();
	await write(store, (s) => {
		for (const entry of entries) s.put(entry);
	});
}

/** Empties every store; clears rather than deleting the DB, which the open connection blocks. */
export async function clearAllSequenceStores(): Promise<void> {
	seenStamps.clear();
	staleRecords.clear();
	const db = await openDb();
	await transact(db, REQUIRED_STORES, "readwrite", (tx) => {
		for (const name of REQUIRED_STORES) tx.objectStore(name).clear();
	});
}

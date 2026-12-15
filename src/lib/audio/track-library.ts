import { generateId } from "../effects/types";
import { request, transact } from "../idb";
import { sameBytes } from "../utils";

export interface StoredTrack {
	id: string;
	/** What the library shows; the file's name until renamed. */
	name: string;
	/** The name the file came in with, set once the track is renamed. */
	fileName?: string;
	blob: Blob;
	addedAt: number;
	/** A mic take recorded in the editor: kept off the library's list, and deleted
	 * with the last project that plays it. */
	take?: true;
}

/** Lightweight track header stored alongside the blob store so listing and dedupe
 * never deserialize hundreds of MB of audio bytes. */
export interface TrackMeta {
	id: string;
	name: string;
	fileName?: string;
	size: number;
	addedAt: number;
	take?: true;
}

function toMeta(track: StoredTrack): TrackMeta {
	return {
		id: track.id,
		name: track.name,
		...(track.fileName !== undefined ? { fileName: track.fileName } : {}),
		size: track.blob.size,
		addedAt: track.addedAt,
		...(track.take ? { take: true as const } : {}),
	};
}

/** The name a dropped file is matched against, whatever the track is called now. */
export function trackFileName(
	track: Pick<StoredTrack, "name" | "fileName">,
): string {
	return track.fileName ?? track.name;
}

/** The stored song as a File. Stamped with when it was added, so every rebuild of
 * one track reads as the same file to the decode cache. */
export function trackToFile(track: StoredTrack): File {
	return new File([track.blob], track.name, {
		type: track.blob.type,
		lastModified: track.addedAt,
	});
}

const DB_NAME = "openmosh-tracks";
const TRACK_STORE = "tracks";
const META_STORE = "meta";
const DB_VERSION = 2;

let dbPromise: Promise<IDBDatabase> | null = null;

function openAt(version?: number): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req =
			version === undefined
				? indexedDB.open(DB_NAME)
				: indexedDB.open(DB_NAME, version);
		req.onupgradeneeded = () => {
			const db = req.result;
			const hadTracks = db.objectStoreNames.contains(TRACK_STORE);
			if (!hadTracks) db.createObjectStore(TRACK_STORE, { keyPath: "id" });
			if (!db.objectStoreNames.contains(META_STORE)) {
				const metaStore = db.createObjectStore(META_STORE, { keyPath: "id" });
				if (hadTracks && req.transaction) {
					const trackStore = req.transaction.objectStore(TRACK_STORE);
					trackStore.openCursor().onsuccess = (ev) => {
						const cursor = (ev.target as IDBRequest<IDBCursorWithValue | null>)
							.result;
						if (!cursor) return;
						metaStore.put(toMeta(cursor.value as StoredTrack));
						cursor.continue();
					};
				}
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

function openDb(): Promise<IDBDatabase> {
	if (dbPromise) return dbPromise;
	const pending = (async () => {
		let db = await openAt();
		if (
			db.version < DB_VERSION ||
			!db.objectStoreNames.contains(TRACK_STORE) ||
			!db.objectStoreNames.contains(META_STORE)
		) {
			const next = Math.max(DB_VERSION, db.version + 1);
			db.close();
			db = await openAt(next);
		}
		db.onversionchange = () => {
			db.close();
			if (dbPromise === pending) dbPromise = null;
		};
		db.onclose = () => {
			if (dbPromise === pending) dbPromise = null;
		};
		return db;
	})();
	dbPromise = pending;
	pending.catch(() => {
		if (dbPromise === pending) dbPromise = null;
	});
	return pending;
}

async function runTx<T>(
	stores: string | string[],
	mode: IDBTransactionMode,
	body: (tx: IDBTransaction) => T | Promise<T>,
): Promise<T> {
	const db = await openDb();
	try {
		return await transact(db, stores, mode, body);
	} catch (err) {
		if (err instanceof DOMException && err.name === "InvalidStateError") {
			dbPromise = null;
			const retry = await openDb();
			return await transact(retry, stores, mode, body);
		}
		throw err;
	}
}

export function getAllTracks(): Promise<StoredTrack[]> {
	return runTx(TRACK_STORE, "readonly", (tx) =>
		request(tx.objectStore(TRACK_STORE).getAll() as IDBRequest<StoredTrack[]>),
	);
}

/** Track metadata without audio blobs, for lists, storage stats and dedupe. */
export function getAllTrackMeta(): Promise<TrackMeta[]> {
	return runTx(META_STORE, "readonly", (tx) =>
		request(tx.objectStore(META_STORE).getAll() as IDBRequest<TrackMeta[]>),
	);
}

/** Just the ids, for checking what a song-keyed record still points at. */
export async function getAllTrackIds(): Promise<Set<string>> {
	const keys = await runTx(META_STORE, "readonly", (tx) =>
		request(tx.objectStore(META_STORE).getAllKeys()),
	);
	return new Set(keys.map(String));
}

export async function getTrack(id: string): Promise<StoredTrack | null> {
	return (
		(await runTx(TRACK_STORE, "readonly", (tx) =>
			request(
				tx.objectStore(TRACK_STORE).get(id) as IDBRequest<
					StoredTrack | undefined
				>,
			),
		)) ?? null
	);
}

const addedListeners = new Set<(track: StoredTrack) => void>();

/** Called with each song newly stored, from anywhere; mic takes stay off it. */
export function onTrackAdded(listener: (track: StoredTrack) => void) {
	addedListeners.add(listener);
	return () => {
		addedListeners.delete(listener);
	};
}

/**
 * Save the file, or hand back the entry it was already saved as. The lookup runs
 * inside the write transaction on purpose: two callers can save the same song at
 * once, and a lookup before it misses a write still in flight, storing it twice.
 */
export async function addTrack(
	file: File,
	{ take = false } = {},
): Promise<StoredTrack> {
	const different = new Set<string>();
	for (;;) {
		const { track, isNew } = await findOrSave(file, different, take);
		if (isNew) {
			if (!take) for (const listener of addedListeners) listener(track);
			return track;
		}
		// Name and size can match a different song. Its bytes are read out here, since an
		// await on anything but the store would end the write transaction.
		if (await sameBytes(track.blob, file)) return track;
		different.add(track.id);
	}
}

/** The stored song matching by name and size (`different` aside), else the file saved. */
function findOrSave(
	file: File,
	different: Set<string>,
	take: boolean,
): Promise<{ track: StoredTrack; isNew: boolean }> {
	return runTx([TRACK_STORE, META_STORE], "readwrite", async (tx) => {
		const metaStore = tx.objectStore(META_STORE);
		const trackStore = tx.objectStore(TRACK_STORE);
		const metas = await request(metaStore.getAll() as IDBRequest<TrackMeta[]>);
		const hit = metas.find(
			(t) =>
				trackFileName(t) === file.name &&
				t.size === file.size &&
				!different.has(t.id),
		);
		if (hit) {
			const found = await request(
				trackStore.get(hit.id) as IDBRequest<StoredTrack | undefined>,
			);
			if (found) return { track: found, isNew: false };
		}
		const track: StoredTrack = {
			id: generateId(),
			name: file.name,
			blob: file,
			addedAt: Date.now(),
			...(take ? { take: true as const } : {}),
		};
		trackStore.put(track);
		metaStore.put(toMeta(track));
		return { track, isNew: true };
	});
}

/** Give the track a display name; the dedupe file name is kept, blank reverts. */
export function renameTrack(id: string, name: string): Promise<void> {
	return runTx([TRACK_STORE, META_STORE], "readwrite", async (tx) => {
		const trackStore = tx.objectStore(TRACK_STORE);
		const track = await request(
			trackStore.get(id) as IDBRequest<StoredTrack | undefined>,
		);
		if (!track) return;
		const fileName = trackFileName(track);
		const next: StoredTrack = {
			...track,
			fileName,
			name: name.trim() || fileName,
		};
		trackStore.put(next);
		tx.objectStore(META_STORE).put(toMeta(next));
	});
}

/** Songs from a backup, under the ids their projects point at. */
export function putTracks(tracks: StoredTrack[]): Promise<void> {
	return runTx([TRACK_STORE, META_STORE], "readwrite", (tx) => {
		const trackStore = tx.objectStore(TRACK_STORE);
		const metaStore = tx.objectStore(META_STORE);
		for (const track of tracks) {
			trackStore.put(track);
			metaStore.put(toMeta(track));
		}
	});
}

export function deleteTrack(id: string): Promise<void> {
	return runTx([TRACK_STORE, META_STORE], "readwrite", (tx) => {
		tx.objectStore(TRACK_STORE).delete(id);
		tx.objectStore(META_STORE).delete(id);
	});
}

/** Every song at once, for the storage manager's "delete everything". */
export function clearTracks(): Promise<void> {
	return runTx([TRACK_STORE, META_STORE], "readwrite", (tx) => {
		tx.objectStore(TRACK_STORE).clear();
		tx.objectStore(META_STORE).clear();
	});
}

/** Resumable edits for single and slideshow mode, each under its own key. */

import {
	getAllTrackMeta,
	getTrack,
	trackToFile,
	type TrackMeta,
} from "../audio/track-library";
import { createListCache } from "../storage";
import { generateId } from "../effects/types";
import { rememberLastOpened } from "./last-opened";
import {
	projectKeyForSession,
	readProjectNames,
	setProjectName,
	uniqueName,
} from "./project-names";
import {
	getAllSequenceMediaIds,
	getAllSessions,
	getSequenceMediaByIds,
	getSession,
	hasSession,
	putSequenceMedia,
	putSession,
	stableSourceId,
	storedMediaToFile,
	withMediaWrites,
	isLegacySonglessSlideshow,
	type SessionMode,
	type StoredSession,
} from "./sequence-media-store";

import type { EffectInstance } from "../effects/types";
import type { TextTimeline } from "../text/types";

/** What single mode stores; older sessions may carry a `media` block, now ignored. */
export interface SingleSessionState {
	effects: EffectInstance[];
	text: TextTimeline | null;
	/** The song's trim, so it travels in a project file; absent before it was kept here. */
	span?: { start: number; end: number };
}

export interface SavedSession {
	key: string;
	mode: SessionMode;
	label: string;
	sourceCount: number;
	updatedAt: number;
}

/** A new edit's own key, so a second upload of the same file or song is a project of
 * its own. Edits saved before this are keyed by their song or file, and keep that key. */
export function newSessionKey(mode: SessionMode): string {
	return `${mode}:p:${generateId()}`;
}

function defaultLabel(mode: SessionMode, files: File[]): string {
	if (mode === "single") return files[0]?.name ?? "Untitled";
	return `${files.length} image${files.length === 1 ? "" : "s"}`;
}

/** What the upload screen would call each saved edit of a mode. */
async function shownLabels(
	mode: SessionMode,
	except: string,
): Promise<string[]> {
	const [sessions, tracks] = await Promise.all([
		getAllSessions(),
		getAllTrackMeta(),
	]);
	const trackName = new Map(tracks.map((t) => [t.id, t.name]));
	const names = readProjectNames();
	return sessions
		.filter((s) => s.mode === mode && s.key !== except)
		.map(
			(s) =>
				names[projectKeyForSession(s.key)] ??
				((s.trackId && trackName.get(s.trackId)) || s.label),
		);
}

/** Sessions this tab has saved, media and all, minus their state. */
const savedHere = new Map<string, Omit<StoredSession, "state" | "updatedAt">>();
/** The newest save per key; an older one still looking things up doesn't write. */
const latestSave = new Map<string, number>();
let saves = 0;

/** Drop what this tab knows of a deleted session, or of every one. */
export function forgetSavedSession(key?: string): void {
	if (key === undefined) savedHere.clear();
	else savedHere.delete(key);
}

function sameIds(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Store the media and editor state under this session's key.
 * A session this tab already saved with the same media writes before any lookup,
 * so a save started as the page closes still lands. */
export async function saveSession(
	key: string,
	mode: SessionMode,
	files: File[],
	state: unknown,
	trackId?: string | null,
): Promise<boolean> {
	const save = ++saves;
	latestSave.set(key, save);
	const entries = files.map((file) => ({ id: stableSourceId(file), file }));
	const sourceIds = entries.map((e) => e.id);

	const known = savedHere.get(key);
	if (
		known?.mode === mode &&
		known.trackId === (trackId ?? undefined) &&
		sameIds(known.sourceIds, sourceIds)
	) {
		await putSession({ ...known, state });
		rememberLastOpened({ mode, key });
		if (!touchCachedSession(mode, key, sourceIds.length, Date.now())) {
			await listSavedSessions(mode).catch(() => {});
		}
		return true;
	}

	const isNew = !(await hasSession(key).catch(() => false));
	// A song-keyed session is named after the song, matching the sequence list.
	let label = defaultLabel(mode, files);
	if (trackId) {
		const track = await getTrack(trackId).catch(() => null);
		if (track) label = track.name;
	}
	// A second edit of the same file or song reads "name (2)" rather than as the first.
	if (isNew) {
		const taken = await shownLabels(mode, key).catch((): string[] => []);
		if (taken.includes(label)) setProjectName(key, uniqueName(label, taken));
	}
	await withMediaWrites(async () => {
		// Only what isn't stored yet: a put copies the bytes again on every autosave.
		const stored = await getAllSequenceMediaIds();
		await putSequenceMedia(entries.filter((e) => !stored.has(e.id)));
		if (latestSave.get(key) !== save) return;
		const record = {
			key,
			mode,
			label,
			trackId: trackId ?? undefined,
			sourceIds,
		};
		await putSession({ ...record, state });
		savedHere.set(key, record);
	});
	// Saved edits are the open one, so this is what a reload comes back to.
	rememberLastOpened({ mode, key });
	// Refresh the mirror so the upload screen paints this edit next time.
	if (isNew || !touchCachedSession(mode, key, sourceIds.length, Date.now())) {
		await listSavedSessions(mode).catch(() => {});
	}
	return true;
}

export interface OpenedSession {
	key: string;
	files: File[];
	state: unknown;
	/** The song this edit was built against, when it was keyed by one. */
	trackId: string | null;
	trackFile: File | null;
}

/** Null when the session is gone, or its media has since been pruned. */
export async function openSession(key: string): Promise<OpenedSession | null> {
	let session;
	try {
		session = await getSession(key);
	} catch {
		return null;
	}
	if (!session) return null;

	let files: File[];
	try {
		files = (await getSequenceMediaByIds(session.sourceIds)).map(
			storedMediaToFile,
		);
	} catch {
		return null;
	}
	// A slideshow cleared by the user saves with no source ids and reopens empty;
	// non-empty ids that resolved to nothing means the stored media is gone.
	if (
		files.length === 0 &&
		(session.mode !== "slideshow" || session.sourceIds.length > 0)
	) {
		return null;
	}

	// The song comes back with the media, or lanes restore keyed to an unloaded track.
	let trackFile: File | null = null;
	if (session.trackId) {
		const track = await getTrack(session.trackId).catch(() => null);
		if (track) {
			trackFile = trackToFile(track);
		}
	}
	// Seed savedHere so subsequent edits on a reopened session take the fast path.
	savedHere.set(key, {
		key: session.key,
		mode: session.mode,
		label: session.label,
		trackId: session.trackId,
		sourceIds: session.sourceIds,
	});
	return {
		key,
		files,
		state: session.state,
		trackId: session.trackId ?? null,
		trackFile,
	};
}

export async function listSavedSessions(
	mode: SessionMode,
	prefetched?: {
		sessions?: readonly StoredSession[];
		tracks?: readonly Pick<TrackMeta, "id" | "name">[];
	},
): Promise<SavedSession[]> {
	let sessions, tracks;
	try {
		[sessions, tracks] = await Promise.all([
			prefetched?.sessions ?? getAllSessions(),
			prefetched?.tracks ?? getAllTrackMeta(),
		]);
	} catch {
		// A transient failure shouldn't blank the section.
		return readCachedSessions(mode);
	}
	// The stored label is the song's name at last save; a renamed song should read as elsewhere.
	const trackName = new Map(tracks.map((t) => [t.id, t.name]));
	const out = sessions
		.filter((s) => s.mode === mode)
		.filter((s) => !isLegacySonglessSlideshow(s))
		.map((s) => ({
			key: s.key,
			mode: s.mode,
			label: (s.trackId && trackName.get(s.trackId)) || s.label,
			sourceCount: s.sourceIds.length,
			updatedAt: s.updatedAt,
		}))
		.sort((a, b) => b.updatedAt - a.updatedAt);
	writeCache(mode, out);
	return out;
}

const cacheKey = (mode: SessionMode) => `openmosh-saved-sessions:${mode}`;

const cacheFor = (mode: SessionMode) =>
	createListCache(cacheKey(mode), isSavedSession);

/** Synchronous, so the upload screen can paint the list on its first render. */
export function readCachedSessions(mode: SessionMode): SavedSession[] {
	return cacheFor(mode).read();
}

function isSavedSession(value: unknown): value is SavedSession {
	const s = value as SavedSession | null;
	return (
		!!s &&
		typeof s.key === "string" &&
		typeof s.label === "string" &&
		typeof s.sourceCount === "number" &&
		typeof s.updatedAt === "number"
	);
}

function writeCache(mode: SessionMode, list: SavedSession[]): void {
	cacheFor(mode).write(list);
}

/** Bump an already-cached session to the top without re-reading every session and track. */
function touchCachedSession(
	mode: SessionMode,
	key: string,
	sourceCount: number,
	updatedAt: number,
): boolean {
	const list = readCachedSessions(mode);
	const idx = list.findIndex((s) => s.key === key);
	if (idx === -1) return false;
	const prev = list[idx];
	const next: SavedSession = {
		...prev,
		sourceCount,
		updatedAt: Math.max(updatedAt, prev.updatedAt),
	};
	const updated = [next, ...list.slice(0, idx), ...list.slice(idx + 1)];
	updated.sort((a, b) => b.updatedAt - a.updatedAt);
	writeCache(mode, updated);
	return true;
}

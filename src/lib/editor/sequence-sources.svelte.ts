import {
	createSourceEdit,
	isIdleSourceEdit,
	normalizeSourceEdits,
	type SourceEdit,
} from "../media";
import { GeneratedSizeSync, readGenerated, specRender } from "../generators";
import { isLiveSpec, type LiveSpec } from "../generators/live";
import { isSvgFile, rasterizeSvg } from "../media/svg";
import { gifsToVideo } from "../media/gif";
import { asMeshFile, isMeshFile } from "../mesh/file-type";
import type { Mesh, MeshAnimation } from "../mesh/mesh";
import { isCutListFile, readCutList, type CutList } from "../media/cut-list";
import type { SourceImage } from "../gl/renderer";
import { ImageCache } from "./image-cache";
import { probeSlideVideo, SlideVideoSampler } from "../slideshow/video-sampler";
import { decodeFilmstrip, filmstripFrameCount } from "../video/filmstrip";
import { needsProxy, startProxyJob, type ProxyJob } from "../video/proxy";
import { isProxyDisabled, setProxyDisabled } from "../video/proxy-preference";
import {
	deleteSequenceMediaProxy,
	getCheckedSequenceMediaProxy,
	getMediaProbes,
	getSequenceMediaByIds,
	getSequenceMediaProxy,
	putMediaProbeFilmstrip,
	putMediaProbes,
	putSequenceMedia,
	putSequenceMediaProxy,
	stableSourceId,
	storedMediaToFile,
	uncheckSequenceMediaProxy,
	type MediaProbe,
	type StoredMediaProbe,
	type StoredSequenceMedia,
} from "./sequence-media-store";

/** Full-resolution decodes held at once; the rest re-decode on demand. A fast
 * slideshow needs a second or so of its slides held ahead of the playhead. */
const DECODED_IMAGE_BYTES = 768 * 1024 * 1024;
const MIN_DECODED_IMAGES = 16;
const MAX_PREFETCHING = 6;
/** Videos probed concurrently while adding, to bound peak memory. */
const ADD_BATCH_SIZE = 8;
/** Thumbnails generated concurrently after the chips are already on screen. */
const THUMB_CONCURRENCY = 6;
/** Chip thumbnail edge, matching probeSlideVideo's default for videos. */
const THUMB_SIZE = 100;
/** Larger: a model's render is also what its preview shows. */
const MODEL_THUMB_SIZE = 512;

export interface SequenceSource {
	id: string;
	file: File;
	name: string;
	kind: "image" | "video" | "model" | "cuts";
	objectUrl: string;
	/** Grid thumbnail; images fill theirs in after the chip is on screen. */
	thumbUrl: string | null;
	/** Whether a thumbnail is still coming; a null `thumbUrl` alone can't say. */
	thumbPending: boolean;
	/** Videos only: frames spread evenly across it (see video/filmstrip.ts), each null
	 * until decoded. */
	filmstrip?: (string | null)[];
	/** Videos only, from the add-time probe. */
	width?: number;
	height?: number;
	/** Videos only; 0 for images. */
	duration: number;
	/** Models only: the animations a clip can pick from, in the file's order. */
	animations?: MeshAnimation[];
	/** A generated gradient, plasma or rings image: drawn live on a media lane, from
	 * this spec, with the clip's settings. Elsewhere it's the image. */
	live?: LiveSpec;
	/** Cut lists only: the slideshow it froze, whose slides are pool sources too. */
	cutList?: CutList;
	/** <=1080p stand-in the preview decodes; exports still read `file`. */
	proxyFile?: File;
	/** Proxy size: target while transcoding, finished size after; absent means still looking. */
	proxyWidth?: number;
	proxyHeight?: number;
	proxyPending?: boolean;
	/** 0-1, while `proxyPending`. */
	proxyProgress?: number;
	/** Transcoding failed; previews stay on the original. */
	proxyFailed?: boolean;
	proxyReason?: string;
	/** User asked this video to preview from the original (see video/proxy-preference.ts). */
	proxyDisabled?: boolean;
}

/** How the lightbox shows a source: a model as its render. */
export function lightboxItem(src: SequenceSource): {
	name: string;
	kind: "image" | "video";
	objectUrl: string;
	editable: boolean;
} {
	if (src.kind === "image" || src.kind === "video") {
		return {
			name: src.name,
			kind: src.kind,
			objectUrl: src.objectUrl,
			editable: true,
		};
	}
	// The media editor has no tools for a model or a slideshow.
	return {
		name: src.name,
		kind: "image",
		objectUrl: src.thumbUrl ?? "",
		editable: false,
	};
}

/** The media pool behind sequence mode; video decoding belongs to the layer driver. */
export class SequenceSourceRegistry {
	sources = $state<SequenceSource[]>([]);
	#byId = $derived.by(() => {
		const map = new Map<string, SequenceSource>();
		for (const s of this.sources) map.set(s.id, s);
		return map;
	});

	/** Per-source edits, keyed by id; an edit belongs to the media across the pool. */
	edits = $state<Record<string, SourceEdit>>({});

	/** Files in-flight `add` calls are working through, and how many are done. */
	loadingTotal = $state(0);
	loadingDone = $state(0);
	/** Overlapping loads share the counters; the last one out clears them. */
	#loads = 0;

	#images = new ImageCache<SourceImage>({
		decode: (id) => {
			const src = this.get(id);
			return src?.kind === "image"
				? decodeImage(src.objectUrl)
				: Promise.resolve(null);
		},
		stillWanted: (id) => !this.#disposed && !!this.get(id),
		onReady: () => this.#onReady?.(),
		maxBytes: DECODED_IMAGE_BYTES,
		minEntries: MIN_DECODED_IMAGES,
		maxPrefetching: MAX_PREFETCHING,
	});
	/** Parsed models, held while they're in the pool: they're small, and re-parsing isn't. */
	#meshes = new Map<string, Mesh>();
	/** Ids an in-flight `add` has claimed but not appended yet. */
	#pendingIds = new Set<string>();
	/** In-flight proxy transcodes, keyed by id, so remove() can stop one. */
	#proxyJobs = new Map<string, ProxyJob>();
	/** Hidden cut-list slides: frozen to their slideshow's PNG, never size-synced to output. */
	#frozenSlides: ReadonlySet<string> = new Set();
	#disposed = false;
	#onReady: (() => void) | undefined;
	#onPersist: ((write: Promise<void>) => void) | undefined;
	#onUnreadable: ((sources: SequenceSource[]) => void) | undefined;
	#onAdded: ((sources: SequenceSource[]) => void) | undefined;
	/** Generated images follow the output size; a re-render swaps the URL and drops the decode. */
	#sizeSync = new GeneratedSizeSync((id, url) => {
		const live = this.get(id);
		if (!live || this.#disposed) {
			URL.revokeObjectURL(url);
			return;
		}
		const old = live.objectUrl;
		live.objectUrl = url;
		this.#images.drop(id);
		URL.revokeObjectURL(old);
		this.#onReady?.();
	});

	/** Notified when a lazy decode lands, so a paused preview can redraw. `onPersist`
	 * follows each write of added media to storage. `onUnreadable` hears of images
	 * the browser couldn't decode, already out of the pool, once per add. `onAdded`
	 * hears of every source an add appended. */
	constructor(
		onReady?: () => void,
		onPersist?: (write: Promise<void>) => void,
		onUnreadable?: (sources: SequenceSource[]) => void,
		onAdded?: (sources: SequenceSource[]) => void,
	) {
		this.#onReady = onReady;
		this.#onPersist = onPersist;
		this.#onUnreadable = onUnreadable;
		this.#onAdded = onAdded;
	}

	get(id: string | null | undefined): SequenceSource | undefined {
		if (!id) return undefined;
		return this.#byId.get(id);
	}

	#beginLoad(count: number) {
		this.#loads++;
		this.loadingTotal += count;
	}

	#endLoad() {
		if (--this.#loads === 0) {
			this.loadingTotal = 0;
			this.loadingDone = 0;
		}
	}

	/** Ends a span whose files another load takes over; leaving them counted would double-count. */
	#handOffLoad(count: number) {
		this.loadingTotal -= count;
		this.#endLoad();
	}

	async add(files: File[], { persist = true } = {}): Promise<SequenceSource[]> {
		// Counted before the GIF conversion, which is part of the wait.
		this.#beginLoad(files.length);
		const fresh: File[] = [];
		const ok: SequenceSource[] = [];
		try {
			// Animated GIFs become videos here, before anything is keyed on the file.
			files = await gifsToVideo(files);
			files = files.map((f) => (isMeshFile(f) ? asMeshFile(f) : f));
			// Ids are reserved before the next await: probing is async, so overlapping
			// calls would both see an empty pool and append a duplicate key.
			for (const f of files) {
				const id = stableSourceId(f);
				if (this.get(id) || this.#pendingIds.has(id)) continue;
				this.#pendingIds.add(id);
				fresh.push(f);
			}
			// Duplicates were never going to land.
			this.loadingTotal -= files.length - fresh.length;

			const models = fresh.filter(isMeshFile);
			const cutLists = fresh.filter(isCutListFile);
			const images = fresh.filter(
				(f) =>
					!f.type.startsWith("video/") && !isMeshFile(f) && !isCutListFile(f),
			);
			const videos = fresh.filter((f) => f.type.startsWith("video/"));

			// Images need no pixels to enter the pool, so chips appear in one frame
			// instead of waiting on a decode and encode each. An SVG is drawn once first:
			// the layer shows that picture until it's redrawn at the output size.
			if (images.length > 0) {
				const svgs = new Map(
					await Promise.all(
						images
							.filter(isSvgFile)
							.map(
								async (f) =>
									[
										f,
										await rasterizeSvg(f, SVG_FIRST_SIDE, SVG_FIRST_SIDE).catch(
											() => null,
										),
									] as const,
							),
					),
				);
				const batch = this.#accept(
					images.map((f) => {
						if (!svgs.has(f)) return this.#buildImage(f);
						const raster = svgs.get(f);
						return raster ? this.#buildImage(f, raster.blob) : null;
					}),
				);
				if (this.#disposed) return [];
				ok.push(...batch);
				this.loadingDone += images.length;
				void this.#fillThumbnails(batch).catch(() => {});
				for (const s of batch) {
					const raster = svgs.get(s.file);
					if (raster) {
						this.#sizeSync.track(
							s.id,
							async (w, h) => (await rasterizeSvg(s.file, w, h)).blob,
							raster.width,
							raster.height,
						);
						continue;
					}
					void readGenerated(s.file).then((info) => {
						const live = info && !this.#disposed && this.get(s.id);
						if (!live) return;
						if (isLiveSpec(info.spec)) {
							// Drawn live on the GPU at output size; its PNG never needs re-rendering.
							live.live = info.spec;
							this.#onReady?.();
							return;
						}
						if (this.#frozenSlides.has(s.id)) return;
						this.#sizeSync.track(
							s.id,
							specRender(info.spec),
							info.width,
							info.height,
						);
					});
				}
			}

			// Parsed up front, like a video's probe: it's what rejects a file with nothing to draw.
			if (models.length > 0) {
				const probes = await getMediaProbes(models.map(stableSourceId));
				const built = await Promise.all(
					models.map((f) =>
						this.#buildModel(f, probes.get(stableSourceId(f))?.thumb),
					),
				);
				const batch = this.#accept(built);
				this.loadingDone += models.length;
				if (this.#disposed) return [];
				ok.push(...batch);
			}

			// Videos still need probing up front: it rejects undecodable files and
			// supplies the duration. One probed before comes back from storage.
			const probes = await getMediaProbes(videos.map(stableSourceId));
			for (let i = 0; i < videos.length; i += ADD_BATCH_SIZE) {
				const slice = videos.slice(i, i + ADD_BATCH_SIZE);
				const built = await Promise.all(
					slice.map((f) => this.#buildVideo(f, probes.get(stableSourceId(f)))),
				);
				const batch = this.#accept(built);
				// Counted per file probed, not per source accepted: a failed file is still
				// one the user stopped waiting on.
				this.loadingDone += slice.length;
				if (this.#disposed) return [];
				ok.push(...batch);
				// Started only once the source is in the pool: the job's callbacks resolve
				// the source by id.
				for (const s of batch) {
					if (s.proxyPending) void this.#makeProxy(s.id, s.file);
					void this.#makeFilmstrip(s, probes.get(s.id)?.filmstrip);
				}
			}

			// Last, so the slides they show are pooled for their thumbnails.
			if (cutLists.length > 0) {
				const built = await Promise.all(
					cutLists.map((f) => this.#buildCuts(f)),
				);
				const batch = this.#accept(built);
				this.loadingDone += cutLists.length;
				if (this.#disposed) return [];
				ok.push(...batch);
				for (const s of batch) void this.#makeCutsThumb(s);
			}
		} finally {
			// Released after the appends, so a waiting call sees the sources rather than
			// re-adding them.
			for (const f of fresh) this.#pendingIds.delete(stableSourceId(f));
			this.#endLoad();
		}

		if (ok.length > 0) this.#onAdded?.(ok);
		if (persist && ok.length > 0) {
			// No prune here: these blobs belong to no song's pool yet, and pruning now
			// would evict the batch just written.
			const write = putSequenceMedia(
				ok.map((s) => ({ id: s.id, file: s.file })),
			);
			// Storage full or blocked: the pool still works for this session.
			if (this.#onPersist) this.#onPersist(write);
			else void write.catch(() => {});
		}
		return ok;
	}

	/** The edit for this source, defaults included. */
	editFor(id: string): SourceEdit {
		return this.edits[id] ?? createSourceEdit();
	}

	/** An idle edit is dropped rather than stored, so the map stays sparse. */
	setEdit(id: string, edit: SourceEdit) {
		const next = { ...this.edits };
		if (isIdleSourceEdit(edit)) delete next[id];
		else next[id] = edit;
		this.edits = next;
	}

	/** Restore saved edits; not filtered against the pool, which arrives a tick later. */
	restoreEdits(raw: unknown) {
		this.edits = normalizeSourceEdits(raw);
	}

	/** Drops the source from this song; the stored blob stays for other pools. */
	remove(id: string) {
		const src = this.get(id);
		if (!src) return;
		this.#proxyJobs.get(id)?.cancel();
		this.#proxyJobs.delete(id);
		this.sources = this.sources.filter((s) => s.id !== id);
		if (this.edits[id]) {
			const next = { ...this.edits };
			delete next[id];
			this.edits = next;
		}
		this.#images.drop(id);
		this.#meshes.delete(id);
		this.#sizeSync.untrack(id);
		this.#revoke(src);
	}

	setOutputSize(width: number, height: number) {
		this.#sizeSync.resize(width, height);
	}

	/** Keep hidden slideshow slides out of background size-sync re-renders. */
	setFrozenSlides(ids: ReadonlySet<string>) {
		this.#frozenSlides = ids;
		for (const id of ids) this.#sizeSync.untrack(id);
	}

	/** Wait for any generated image still catching up with a size change. */
	settleGenerated(): Promise<void> {
		return this.#sizeSync.settle();
	}

	/** Move a source to another slot; assignments ride on ids, not order. */
	reorder(from: number, to: number) {
		const list = [...this.sources];
		if (from === to) return;
		if (from < 0 || from >= list.length || to < 0 || to >= list.length) return;
		const [moved] = list.splice(from, 1);
		list.splice(to, 0, moved);
		this.sources = list;
	}

	clear() {
		for (const s of [...this.sources]) this.remove(s.id);
	}

	/** Make the pool exactly `ids`, pulling missing ones from storage; `first` (what the
	 * timeline shows) is restored before the rest. */
	async setPool(ids: string[], first: readonly string[] = []): Promise<void> {
		const want = new Set(ids);
		for (const s of [...this.sources]) {
			if (!want.has(s.id)) this.remove(s.id);
		}
		const early = first.filter((id) => want.has(id));
		if (early.length > 0) await this.restore(early);
		await this.restore(ids);
	}

	/** Pulls stored media back into the pool; only ids saved clips reference are restored.
	 * Throws when storage can't be read, so the caller doesn't save the pool short. */
	async restore(wantedIds: Iterable<string>): Promise<void> {
		const wanted = new Set(wantedIds);
		for (const s of this.sources) wanted.delete(s.id);
		if (wanted.size === 0) return;
		let stored: StoredSequenceMedia[];
		// Reading a pool back is part of the wait the placeholder covers, so the
		// counters stay open until the add takes over.
		this.#beginLoad(wanted.size);
		try {
			stored = await getSequenceMediaByIds([...wanted]);
		} finally {
			this.#handOffLoad(wanted.size);
		}
		const files = stored.map(storedMediaToFile);
		if (files.length > 0) await this.add(files, { persist: false });
	}

	/** Undefined while the image decodes; the caller holds the previous frame. */
	image(id: string): SourceImage | undefined {
		return this.get(id)?.kind === "image" ? this.#images.get(id) : undefined;
	}

	/** Decode the images about to be shown, soonest first. */
	prefetchImages(ids: readonly string[]) {
		this.#images.prefetch(ids.filter((id) => this.get(id)?.kind === "image"));
	}

	/** A model's mesh; parsed on add, so only a removed source has none. */
	mesh(id: string): Mesh | undefined {
		return this.#meshes.get(id);
	}

	/** Turn the preview proxy on or off; the choice persists across sessions and modes. */
	setProxyEnabled(id: string, enabled: boolean) {
		const src = this.get(id);
		if (!src || src.kind !== "video") return;
		setProxyDisabled(src.file, !enabled);
		this.#applyProxy(src, enabled);
	}

	/** The "Optimize large videos" setting changed: follow it wherever a file has no say. */
	refreshProxies() {
		for (const src of this.sources) {
			if (src.kind !== "video" || !needsProxy(src.width ?? 0, src.height ?? 0))
				continue;
			const enabled = !isProxyDisabled(src.file);
			if (enabled === !src.proxyDisabled) continue;
			this.#applyProxy(src, enabled);
		}
	}

	#applyProxy(src: SequenceSource, enabled: boolean) {
		const id = src.id;
		this.#proxyJobs.get(id)?.cancel();
		this.#proxyJobs.delete(id);
		src.proxyFile = undefined;
		src.proxyWidth = undefined;
		src.proxyHeight = undefined;
		src.proxyProgress = undefined;
		src.proxyFailed = false;
		src.proxyReason = undefined;
		src.proxyDisabled = !enabled;
		const wanted = enabled && needsProxy(src.width ?? 0, src.height ?? 0);
		src.proxyPending = wanted;
		if (wanted) void this.#makeProxy(id, src.file);
	}

	retryProxy(id: string) {
		const src = this.get(id);
		if (!src || src.kind !== "video" || !src.proxyFailed) return;
		src.proxyFailed = false;
		src.proxyReason = undefined;
		src.proxyWidth = undefined;
		src.proxyHeight = undefined;
		src.proxyPending = true;
		void this.#makeProxy(id, src.file);
	}

	dispose() {
		this.#disposed = true;
		this.#sizeSync.dispose();
		for (const job of this.#proxyJobs.values()) job.cancel();
		this.#proxyJobs.clear();
		this.#images.clear();
		this.#meshes.clear();
		this.#pendingIds.clear();
		this.loadingTotal = 0;
		this.loadingDone = 0;
		for (const s of this.sources) this.#revoke(s);
		this.sources = [];
	}

	/** Append the ones that are still wanted, discarding late duplicates. */
	#accept(built: (SequenceSource | null)[]): SequenceSource[] {
		const batch: SequenceSource[] = [];
		for (const s of built) {
			if (!s) continue;
			// Belt and braces: anything that slipped in behind us is dropped.
			if (this.#disposed || this.get(s.id)) {
				this.#revoke(s);
				continue;
			}
			batch.push(s);
		}
		if (this.#disposed || batch.length === 0) return [];
		this.sources = [...this.sources, ...batch];
		return batch;
	}

	/** Fills in image thumbnails once chips are on screen; also the validation pass,
	 * which an image decoded on an earlier add has passed. */
	async #fillThumbnails(list: SequenceSource[]) {
		const stored = await getMediaProbes(list.map((s) => s.id));
		let made: MediaProbe[] = [];
		const failed: SequenceSource[] = [];
		const flushProbes = () => {
			if (made.length === 0) return;
			const batch = made;
			made = [];
			void putMediaProbes(batch).catch(() => {});
		};
		/** False when the decode failed and the source is still in the pool. */
		const fill = async (src: SequenceSource): Promise<boolean> => {
			let thumb: MediaProbe | null = stored.get(src.id) ?? null;
			if (!thumb?.thumb) {
				// Hidden cut-list slides never show as pool chips; their cut list makes its own thumb.
				if (this.#frozenSlides.has(src.id)) {
					const live = this.#disposed ? undefined : this.get(src.id);
					if (live) live.thumbPending = false;
					return true;
				}
				const fresh = await makeThumb(src.file);
				thumb = fresh && { id: src.id, ...fresh, duration: 0 };
				if (thumb) {
					made.push(thumb);
					if (made.length >= 12) flushProbes();
				}
			}
			// Removed while we were decoding, or the registry is gone.
			const live = this.#disposed ? undefined : this.get(src.id);
			if (!live) return true;
			if (!thumb?.thumb) return false;
			// `sources` is $state, so assigning through the proxy updates the chip.
			live.thumbUrl = URL.createObjectURL(thumb.thumb);
			live.thumbPending = false;
			live.width = thumb.width;
			live.height = thumb.height;
			return true;
		};
		let next = 0;
		const worker = async () => {
			while (next < list.length && !this.#disposed) {
				const src = list[next++];
				if (!(await fill(src))) failed.push(src);
			}
		};
		await Promise.all(
			Array.from({ length: Math.min(THUMB_CONCURRENCY, list.length) }, worker),
		);
		// Big photos decoded side by side can fail on memory alone, so each failure gets
		// one more try on its own before the image counts as unreadable.
		const unreadable: SequenceSource[] = [];
		for (const src of failed) {
			if (this.#disposed) break;
			if (await fill(src)) continue;
			const live = this.get(src.id);
			if (!live) continue;
			unreadable.push(live);
			this.remove(src.id);
		}
		flushProbes();
		if (unreadable.length > 0 && !this.#disposed) {
			this.#onUnreadable?.(unreadable);
		}
	}

	async #makeFilmstrip(src: SequenceSource, stored?: Blob[]) {
		const count = filmstripFrameCount(src.duration);
		if (stored?.length === count && count > 0) {
			const live = this.get(src.id);
			if (live) live.filmstrip = stored.map((f) => URL.createObjectURL(f));
			return;
		}
		const isLive = () => !this.#disposed && this.get(src.id)?.file === src.file;
		const frames: Blob[] = [];
		await decodeFilmstrip(
			src.file,
			src.duration,
			(index, frame) => {
				const live = this.get(src.id)!;
				live.filmstrip ??= new Array(count).fill(null);
				live.filmstrip[index] = URL.createObjectURL(frame);
				frames[index] = frame;
			},
			isLive,
		);
		const whole = frames.filter(Boolean).length === count;
		if (count > 0 && whole && isLive()) {
			void putMediaProbeFilmstrip(src.id, frames).catch(() => {});
		}
	}

	#revoke(src: SequenceSource) {
		for (const url of src.filmstrip ?? []) if (url) URL.revokeObjectURL(url);
		URL.revokeObjectURL(src.objectUrl);
		if (src.thumbUrl && src.thumbUrl !== src.objectUrl) {
			URL.revokeObjectURL(src.thumbUrl);
		}
	}

	/** Synchronous: an image needs no decoding to become a pool entry. */
	/** `pixels` stands in for a file the browser can't draw as is. */
	#buildImage(file: File, pixels: Blob = file): SequenceSource {
		return {
			id: stableSourceId(file),
			file,
			name: file.name,
			objectUrl: URL.createObjectURL(pixels),
			kind: "image",
			thumbUrl: null,
			thumbPending: true,
			duration: 0,
		};
	}

	async #buildModel(
		file: File,
		storedThumb?: Blob | null,
	): Promise<SequenceSource | null> {
		const { parseMesh } = await import("../mesh");
		const mesh = await parseMesh(file);
		if (!mesh) return null;
		const id = stableSourceId(file);
		let thumb = storedThumb ?? null;
		if (!thumb) {
			const { renderMeshThumb } = await import("../mesh/thumb");
			thumb = await renderMeshThumb(mesh, MODEL_THUMB_SIZE).catch(() => null);
			if (thumb) {
				void putMediaProbes([
					{ id, width: 0, height: 0, duration: 0, thumb },
				]).catch(() => {});
			}
		}
		// Kept even if #accept then drops the source as a duplicate: the one already
		// pooled under this id is the same file.
		if (!this.#disposed) this.#meshes.set(id, mesh);
		return {
			id,
			file,
			name: file.name,
			objectUrl: URL.createObjectURL(file),
			kind: "model",
			thumbUrl: thumb ? URL.createObjectURL(thumb) : null,
			thumbPending: false,
			duration: 0,
			animations: mesh.skin?.animations.length
				? mesh.skin.animations
				: undefined,
		};
	}

	async #buildCuts(file: File): Promise<SequenceSource | null> {
		const cutList = await readCutList(file);
		if (!cutList) return null;
		return {
			id: stableSourceId(file),
			file,
			name: cutList.name,
			objectUrl: URL.createObjectURL(file),
			kind: "cuts",
			thumbUrl: null,
			thumbPending: true,
			duration: cutList.duration,
			cutList,
		};
	}

	/** The first slide's picture, copied so the cut list owns its URL. */
	async #makeCutsThumb(src: SequenceSource) {
		const first = this.get(src.cutList?.slides[0]);
		let thumb: string | null = null;
		if (first?.kind === "image") {
			const made = await makeThumb(first.file);
			thumb = made && URL.createObjectURL(made.thumb);
		} else if (first?.thumbUrl) {
			const blob = await fetch(first.thumbUrl)
				.then((r) => r.blob())
				.catch(() => null);
			if (blob) thumb = URL.createObjectURL(blob);
		}
		const live = this.#disposed ? undefined : this.get(src.id);
		if (!live) {
			if (thumb) URL.revokeObjectURL(thumb);
			return;
		}
		live.thumbUrl = thumb;
		live.thumbPending = false;
	}

	async #buildVideo(
		file: File,
		stored?: StoredMediaProbe,
	): Promise<SequenceSource | null> {
		const objectUrl = URL.createObjectURL(file);
		const probe = stored ?? (await probeSlideVideo(file));
		if (!probe) {
			URL.revokeObjectURL(objectUrl);
			return null;
		}
		if (!stored) {
			void putMediaProbes([{ id: stableSourceId(file), ...probe }]).catch(
				() => {},
			);
		}
		const eligible = needsProxy(probe.width, probe.height);
		// Read here, not when the job starts: the user's choice decides whether there
		// is a job at all.
		const optedOut = eligible && isProxyDisabled(file);
		// In before the preview opens a decoder on the original.
		const checked =
			eligible && !optedOut ? await getCheckedSequenceMediaProxy(file) : null;
		return {
			id: stableSourceId(file),
			file,
			name: file.name,
			objectUrl,
			kind: "video",
			thumbUrl: probe.thumb ? URL.createObjectURL(probe.thumb) : null,
			// Settled either way: the probe is the only shot at a video thumbnail.
			thumbPending: false,
			width: probe.width,
			height: probe.height,
			duration: probe.duration,
			// The job starts after the append; see add().
			proxyPending: eligible && !optedOut && !checked,
			proxyDisabled: eligible && optedOut,
			proxyFile: checked?.proxy,
			proxyWidth: checked?.width,
			proxyHeight: checked?.height,
		};
	}

	/** The preview couldn't open this source's proxy: it goes back to the original. */
	proxyUnopenable(id: string, proxy: File) {
		const live = this.get(id);
		if (!live || live.proxyFile !== proxy) return;
		live.proxyFile = undefined;
		live.proxyWidth = undefined;
		live.proxyHeight = undefined;
		live.proxyFailed = true;
		// A busy decoder can fail too, so the next open checks it on its own first.
		void uncheckSequenceMediaProxy(live.file).catch(() => {});
	}

	/** Attach a <=1080p preview proxy; previews use the original until it lands. */
	async #makeProxy(id: string, file: File) {
		const stored = await getSequenceMediaProxy(file);
		if (this.#disposed) return;
		// Turned off or removed while storage was read.
		const wanted = this.get(id);
		if (!wanted || wanted.file !== file || wanted.proxyDisabled) return;
		let proxy = stored;
		if (!proxy) {
			const job = startProxyJob(file, {
				onProgress: (progress) => {
					const live = this.get(id);
					if (live) live.proxyProgress = progress;
				},
				onSized: (width, height) => {
					const live = this.get(id);
					if (live) {
						live.proxyWidth = width;
						live.proxyHeight = height;
					}
				},
				onFailed: (reason) => {
					const live = this.get(id);
					if (live) live.proxyReason = reason;
				},
			});
			this.#proxyJobs.set(id, job);
			proxy = await job.promise;
			// Removed meanwhile, or removed and added again with a job of its own.
			if (this.#proxyJobs.get(id) !== job) return;
			this.#proxyJobs.delete(id);
		}
		if (this.#disposed) return;
		// A proxy that won't open is worse than none, so it gets the same decodability
		// check; the size it opened at is stored, and a reopen trusts that.
		let opened: { width: number; height: number } | null = null;
		if (proxy) {
			const sampler = await SlideVideoSampler.create(proxy);
			if (sampler) opened = { width: sampler.width, height: sampler.height };
			sampler?.dispose();
			if (!sampler) {
				proxy = null;
				// A stored one that no longer opens has to go, or the retry finds it again.
				if (stored) void deleteSequenceMediaProxy(file).catch(() => {});
			}
		}
		const live = this.get(id);
		if (!live) return;
		// Persisted under the source's own id so the next run skips the transcode.
		if (proxy && opened)
			void putSequenceMediaProxy(file, proxy, opened).catch(() => {});
		// Turned off while the transcode ran: stored above, but the source's state stays put.
		if (live.proxyDisabled) return;
		if (proxy) {
			live.proxyFile = proxy;
			live.proxyWidth = opened?.width;
			live.proxyHeight = opened?.height;
			live.proxyPending = false;
			live.proxyProgress = undefined;
		} else {
			live.proxyPending = false;
			live.proxyFailed = true;
		}
	}
}

/** Side of the box an SVG is first drawn into, before the output size is known. */
const SVG_FIRST_SIDE = 2048;
/** Big enough for a crisp chip; the size reported is only read for its shape. */
const SVG_THUMB_SIDE = 512;

/** Cover-cropped square JPEG for a chip, and the image's own size. */
async function makeThumb(
	file: File,
	size = THUMB_SIZE,
): Promise<{ thumb: Blob; width: number; height: number } | null> {
	let bitmap: ImageBitmap | undefined;
	try {
		bitmap = await createImageBitmap(
			isSvgFile(file)
				? (await rasterizeSvg(file, SVG_THUMB_SIDE, SVG_THUMB_SIDE)).blob
				: file,
		);
		const w = bitmap.width;
		const h = bitmap.height;
		if (w <= 0 || h <= 0) return null;
		const scale = Math.max(size / w, size / h);
		const crop = size / scale;
		const canvas = new OffscreenCanvas(size, size);
		const ctx = canvas.getContext("2d");
		if (!ctx) return null;
		paintChecker(ctx, size);
		ctx.drawImage(
			bitmap,
			(w - crop) / 2,
			(h - crop) / 2,
			crop,
			crop,
			0,
			0,
			size,
			size,
		);
		const blob = await canvas.convertToBlob({
			type: "image/jpeg",
			quality: 0.8,
		});
		return { thumb: blob, width: w, height: h };
	} catch {
		// Not a decodable image, or no OffscreenCanvas.
		return null;
	} finally {
		bitmap?.close();
	}
}

/** Mid-grey squares, so a JPEG chip of a cut-out shows its shape, dark or light. */
function paintChecker(ctx: OffscreenCanvasRenderingContext2D, size: number) {
	const cell = Math.max(4, Math.round(size / 16));
	ctx.fillStyle = "#5c5c5c";
	ctx.fillRect(0, 0, size, size);
	ctx.fillStyle = "#7a7a7a";
	for (let y = 0; y < size; y += cell) {
		for (let x = (y / cell) % 2 ? cell : 0; x < size; x += cell * 2) {
			ctx.fillRect(x, y, cell, cell);
		}
	}
}

/** Decoded off the main thread and unpremultiplied, as WebGL takes it: an <img>
 * decodes during the upload instead, on the main thread, every time it's evicted. */
async function decodeImage(url: string): Promise<SourceImage | null> {
	try {
		const blob = await (await fetch(url)).blob();
		return await createImageBitmap(blob, {
			premultiplyAlpha: "none",
			imageOrientation: "from-image",
		});
	} catch {
		return decodeImageElement(url);
	}
}

function decodeImageElement(url: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = url;
	});
}

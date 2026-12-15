<script lang="ts">
	import { onDestroy } from "svelte";
	import { chainHasKeys } from "../../effects/param-keys";
	import KeyRows from "../timeline/KeyRows.svelte";
	import KeyRowsToggle from "../timeline/KeyRowsToggle.svelte";
	import { clipAt, type FadeEdge } from "../../timeline/clips";
	import type { FadeCurve } from "../../timeline/fade-curve";
	import { effectFocus } from "../../effects/effect-focus.svelte";
	import {
		chainKeyRows,
		laneKeyRows,
		keyedLookup,
		touchesLane,
		withChainTracks,
		withLaneTracks,
		type KeyRow,
		type RowTracks,
	} from "../../timeline/key-rows";
	import { gridKeyTarget } from "../../timeline/key-grid.svelte";
	import ChainClipKeys from "../timeline/ChainClipKeys.svelte";
	import { laneKeysAt, pasteKeysOnto } from "../../timeline/key-clipboard";
	import ClipKeys from "../timeline/ClipKeys.svelte";
	import {
		hasLaneKeys,
		laneEaseLookup,
		laneKeyTimes,
		moveLaneKeys,
		clearLaneKeys,
		removeLaneKeysAt,
		repeatLaneKeys,
		repeatLaneKeysEvery,
		setLaneEaseAt,
		simplifyLaneKeys,
	} from "../../media/lane-keys";
	import type { EffectInstance } from "../../effects/types";
	import { chainClipAnchor, type ChainClip } from "../../editor/chain-clip";
	import { updateClipsIn } from "../../timeline/clips";
	import { Copy, Focus, Volume2, VolumeX } from "lucide-svelte";
	import type { MixSegment } from "../../mix/plan";
	import { DEFAULT_LANE_AUDIO } from "../../mix/types";
	import LaneWaveform from "../timeline/LaneWaveform.svelte";
	import ClipRepeats from "../timeline/ClipRepeats.svelte";
	import ClipFilmstrip from "./ClipFilmstrip.svelte";
	import {
		repeatNote,
		videoClipRepeats,
		videoSourceEnds,
	} from "../../mix/plan";
	import { TRANSITION_OPTIONS, transitionLength } from "../../media/transition";
	import { latestCopy, markCopied } from "../../editor/copy-stamp";
	import type { Preset } from "../../effects";
	import type { ChainMode } from "../../editor/sequence";
	import { getTimelineStack } from "../../editor/timeline-stack.svelte";
	import { ClipLaneController } from "../../timeline/clip-lane-controller.svelte";
	import {
		addClip,
		autoOnSlideshow,
		autoOnSlideshows,
		clipSourceId,
		copyMediaClips,
		createMediaClip,
		mediaSourceAnchor,
		newClipSourceId,
		newClipSpan,
		pasteMediaClips,
		pasteMediaContentOnto,
		setMediaClipSources,
		splitMediaClipAt,
		updateMediaLane,
		type MediaClip,
		type MediaClipboardEntry,
		type MediaLane,
		type MediaTimeline,
		type SourceEdit,
	} from "../../media";
	import type { SequenceSource } from "../../editor/sequence-sources.svelte";
	import {
		droppedClipLength,
		SOURCE_DND_TYPE,
	} from "../../editor/sequence-source-ui";
	import { draggedSourceId } from "../../editor/source-drag.svelte";
	import { stackIndex, type LayerRef } from "../../timeline/layer-order";
	import ChainClipBar from "../timeline/ChainClipBar.svelte";
	import ClipFades from "../timeline/ClipFades.svelte";
	import ClipVolume from "../timeline/ClipVolume.svelte";
	import ClipBoundaries from "../timeline/ClipBoundaries.svelte";
	import ClipLaneGutter from "../timeline/ClipLaneGutter.svelte";
	import LaneDeleteDialog from "../timeline/LaneDeleteDialog.svelte";
	import TransitionPopover from "./TransitionPopover.svelte";
	import { updateMediaClips } from "../../media/resolve";
	import { keyBox, keyFocus } from "../../timeline/key-focus.svelte";

	const DEFAULT_CLIP_LENGTH = 2;
	const LANE_HEIGHT = 30;
	/** A folded lane: clips stay readable, but not at a height that pays for the
	 * text inside. */
	const LANE_FOLDED_HEIGHT = 14;
	const NO_FOLDS: ReadonlySet<string> = new Set();
	/** Below this the label is all ellipsis and no word. */
	const MIN_LABEL_PX = 44;

	interface Props {
		timeline: MediaTimeline;
		layerOrder?: LayerRef[];
		onLaneDragStart?: (laneId: string, e: PointerEvent) => void;
		draggingLaneId?: string | null;
		foldedLaneIds?: ReadonlySet<string>;
		onToggleFold?: (laneId: string) => void;
		sources?: SequenceSource[];
		edits?: Record<string, SourceEdit>;
		soloLaneId?: string | null;
		onToggleSolo?: (laneId: string) => void;
		/** Absent once the lane cap is reached. */
		onCopyLane?: (laneId: string) => void;
		/** A video known to have no sound track. */
		isSilent?: (sourceId: string) => boolean;
		selectedClipId?: string | null;
		/** The whole selection, so the media rail can assign to all of it. `selectedClipId`
		 * stays the primary and is always a member here. */
		selectedClipIds?: string[];
		onChange: (timeline: MediaTimeline) => void;
		/** Called before a change lands, while the pre-edit state is intact. */
		onBeforeEdit?: (coalesceKey?: string) => void;
		/** Beats per minute, when known: unlocks the beat-spaced re-roll options. */
		bpm?: number;
		/** Seconds to the first beat, which dragged keys snap to. */
		beatOffset?: number;
		onSeek?: (time: number) => void;
		/** Lanes whose animated settings show in rows under them. */
		keyRowsOpen?: Set<string>;
		onToggleKeyRows?: (laneId: string) => void;
		/** Where the playhead is, for the clip a lane's setting rows show. */
		playhead?: number;
		/** The paused playhead, where the panel's sliders key; null while playing. */
		editAt?: number | null;
		onApplyPreset?: (clipIds: string[], preset: Preset) => void;
		onRoll?: (clipIds: string[]) => void;
		onClear?: (clipIds: string[]) => void;
		onModeChange?: (
			clipIds: string[],
			mode: ChainMode,
			intervalSec?: number,
			intervalBeats?: number | null,
		) => void;
		/** The mix, for the sound strip under each video clip. */
		plan?: MixSegment[];
		peaksOf?: (sourceId: string) => Float32Array | null;
		audioVersion?: number;
	}

	let {
		timeline,
		layerOrder = [],
		onLaneDragStart,
		draggingLaneId = null,
		foldedLaneIds = NO_FOLDS,
		onToggleFold,
		sources = [],
		edits = {},
		soloLaneId = null,
		onToggleSolo,
		onCopyLane,
		isSilent = () => false,
		selectedClipId = $bindable(null),
		selectedClipIds = $bindable([]),
		onChange,
		onBeforeEdit,
		bpm = 0,
		beatOffset = 0,
		onSeek,
		keyRowsOpen = new Set<string>(),
		onToggleKeyRows,
		playhead = 0,
		editAt = null,
		onApplyPreset,
		onRoll,
		onClear,
		onModeChange,
		plan,
		peaksOf,
		audioVersion = 0,
	}: Props = $props();

	let sourceMap = $derived.by(() => {
		const map = new Map<string, SequenceSource>();
		for (const s of sources) map.set(s.id, s);
		return map;
	});

	let segmentsByLane = $derived.by(() => {
		const map = new Map<string, MixSegment[]>();
		if (!plan) return map;
		for (const seg of plan) {
			let list = map.get(seg.laneId);
			if (!list) {
				list = [];
				map.set(seg.laneId, list);
			}
			list.push(seg);
		}
		return map;
	});

	let keyedLaneIds = $derived.by(() => {
		const set = new Set<string>();
		for (const l of timeline.lanes) {
			if (l.clips.some((c) => chainHasKeys(c.effects))) set.add(l.id);
		}
		return set;
	});

	function selectedClipOn(lane: MediaLane) {
		return (
			lane.clips.find((c) => c.id === selectedClipId) ??
			lane.clips.find((c) => selectedClipIds.includes(c.id))
		);
	}

	/** The clip a lane's setting rows show: the one picked on it, else the one
	 * under the playhead. */
	function rowClip(lane: MediaLane) {
		return selectedClipOn(lane) ?? clipAt(lane, playhead);
	}

	function keyedRowClip(lane: MediaLane) {
		if (!keyedLaneIds.has(lane.id)) return undefined;
		const picked = selectedClipOn(lane);
		if (picked) return chainHasKeys(picked.effects) ? picked : undefined;
		return clipAt(lane, playhead);
	}

	/** The rows show a clip the panel edits, so its sliders key them. */
	function rowsEditable(lane: MediaLane): boolean {
		return lane.clips.some((c) => selectedClipIds.includes(c.id));
	}

	function editKeyRows(
		lane: MediaLane,
		tracks: RowTracks,
		coalesceKey?: string,
	) {
		const clip = rowClip(lane);
		onBeforeEdit?.(coalesceKey);
		onChange({
			...timeline,
			lanes: timeline.lanes.map((l) => {
				if (l.id !== lane.id) return l;
				const next = touchesLane(tracks) ? withLaneTracks(l, tracks) : l;
				return {
					...next,
					clips: next.clips.map((c) =>
						c.id === clip?.id
							? { ...c, effects: withChainTracks(c.effects, tracks) }
							: c,
					),
				};
			}),
		});
	}

	function openKeyRow(lane: MediaLane, row: KeyRow) {
		const clip = rowClip(lane);
		if (clip && !selectedClipIds.includes(clip.id)) ctrl.selectOnly(clip.id);
		if (row.instanceId) effectFocus.id = row.instanceId;
	}

	/** A keyframe edit made on a lane's own keys. */
	function editLane(
		laneId: string,
		edit: (lane: MediaLane) => MediaLane,
		coalesceKey?: string,
	) {
		onBeforeEdit?.(coalesceKey);
		onChange({
			...timeline,
			lanes: timeline.lanes.map((l) => (l.id === laneId ? edit(l) : l)),
		});
	}

	/** A keyframe edit made on a clip's bar. */
	function editClipKeys(
		clipId: string,
		edit: (effects: EffectInstance[]) => EffectInstance[],
		coalesceKey?: string,
	) {
		onBeforeEdit?.(coalesceKey);
		onChange({
			...timeline,
			lanes: updateClipsIn(
				timeline.lanes,
				new Set([clipId]),
				(c: ChainClip) => ({
					...c,
					effects: edit(c.effects),
				}),
			),
		});
	}

	// One axis for the whole stack: zoom, pan and playhead-following live in
	// TimelineStack.
	const stack = getTimelineStack();
	const vp = stack.vp;
	let trackDuration = $derived(stack.trackDuration);
	let sourceDurations = $derived(
		Object.fromEntries(sources.map((s) => [s.id, s.duration])),
	);

	/** Media that plays out over time and wraps: a video, or a slideshow's cuts. */
	const isTimed = (src: SequenceSource) =>
		src.kind === "video" || src.kind === "cuts";
	const isSlideshow = (id: string | null | undefined) =>
		!!id && sources.find((s) => s.id === id)?.kind === "cuts";
	const slideThumb = (id: string) =>
		sources.find((s) => s.id === id)?.thumbUrl ?? null;

	// Selection, drags, scrubbing, split/add/delete and the keyboard: the gestures
	// every clip lane shares.
	const ctrl = new ClipLaneController<MediaClip, MediaLane>(
		{
			kind: "media",
			defaultClipLength: DEFAULT_CLIP_LENGTH,
			get lanes() {
				return timeline.lanes;
			},
			setLanes: (lanes) => onChange({ ...timeline, lanes }),
			onBeforeEdit: (key) => onBeforeEdit?.(key),
			get selectedClipId() {
				return selectedClipId;
			},
			set selectedClipId(v) {
				selectedClipId = v;
			},
			get selectedClipIds() {
				return selectedClipIds;
			},
			set selectedClipIds(v) {
				selectedClipIds = v;
			},
			createClip: (start, end, lane) => {
				const sourceId = newClipSourceId(lane, start);
				return autoOnSlideshow(
					createMediaClip(
						start,
						end,
						0,
						sourceId && sourceId !== lane.sourceId ? sourceId : undefined,
					),
					isSlideshow(sourceId),
				);
			},
			splitClipAt: (lane, at) =>
				splitMediaClipAt(lane, at, edits, sourceDurations, isSlideshow),
			clipSpanAt: (lane, time) =>
				clipSpanAt(lane, time, newClipSourceId(lane, time)),
			// A clip keeps showing what it showed: one that inherited its old lane's source
			// has it pinned, unless the new lane shows the same.
			remapOnLaneChange: (clip, from, to) => {
				const sourceId = clip.sourceId ?? from.sourceId ?? undefined;
				return {
					...clip,
					sourceId: sourceId === to.sourceId ? undefined : sourceId,
				};
			},
			copy: copySelection,
			paste: pasteClipboard,
			pasteKeys: (at) => {
				const lane = timeline.lanes.find((l) =>
					l.clips.some((c) => c.id === selectedClipId),
				);
				const clip = lane?.clips.find((c) => c.id === selectedClipId);
				if (!lane || !clip) return false;
				const pasted = pasteKeysOnto(clip, at, lane);
				if (!pasted) return true;
				onBeforeEdit?.();
				onChange({
					...timeline,
					lanes: timeline.lanes.map((l) =>
						l.id !== lane.id
							? l
							: {
									...(pasted.lane ?? l),
									clips: l.clips.map((c) =>
										c.id === clip.id ? pasted.clip : c,
									),
								},
					),
				});
				return true;
			},
			onJoinClick: (ids, anchor) => (joinPopover = { ids, anchor }),
			sourceEnds: (clip, lane, until) => {
				const src = clipSource(lane, clip);
				return src && isTimed(src)
					? videoSourceEnds(edits[src.id], src.duration, clip, until)
					: [];
			},
			get sourceAnchor() {
				return chainClipAnchor(
					mediaSourceAnchor((clip) => {
						const lane = timeline.lanes.find((l) =>
							l.clips.some((c) => c.id === clip.id),
						);
						const src = lane && clipSource(lane, clip);
						return src && isTimed(src)
							? { edit: edits[src.id], length: src.duration }
							: null;
					}),
				);
			},
			readJoin: (clip) => clip.transition,
			writeJoin: (clip, transition) => ({
				...clip,
				transition: transition as MediaClip["transition"],
			}),
		},
		stack,
	);

	/** The joins a click opened the transition editor on, by the clip blending in. */
	let joinPopover = $state<{ ids: string[]; anchor: DOMRect } | null>(null);
	let joinClips = $derived(
		joinPopover
			? timeline.lanes.flatMap((l) =>
					l.clips.filter((c) => joinPopover!.ids.includes(c.id)),
				)
			: [],
	);
	// Merged, deleted or undone away while open: nothing left to edit.
	$effect(() => {
		if (joinPopover && joinClips.length === 0) joinPopover = null;
	});

	function editJoinTransitions(
		edit: (t: MediaClip["transition"]) => MediaClip["transition"],
	) {
		if (!joinPopover) return;
		onBeforeEdit?.();
		onChange(
			updateMediaClips(timeline, new Set(joinPopover.ids), (c) => ({
				...c,
				transition: edit(c.transition),
			})),
		);
	}
	$effect(() => ctrl.syncSelection());
	onDestroy(() => ctrl.dispose());

	// Rendered in the stack's shared selection bar, like the fx lanes'.
	let selectedClips = $derived(ctrl.selectedClips);

	let rollsOnCuts = $derived(
		selectedClipIds.length > 0 &&
			timeline.lanes.every((lane) =>
				lane.clips.every(
					(c) =>
						!selectedClipIds.includes(c.id) ||
						clipSource(lane, c)?.kind === "cuts",
				),
			),
	);

	/** Selected clips playing their video's own sound, which the bar's volume sets. */
	let soundClips = $derived(
		timeline.lanes.flatMap((lane) =>
			(lane.audio ?? DEFAULT_LANE_AUDIO).muted
				? []
				: lane.clips.filter(
						(c) =>
							selectedClipIds.includes(c.id) &&
							!c.audioDetached &&
							clipSource(lane, c)?.kind === "video",
					),
		),
	);
	let commonGain = $derived.by(() => {
		const gains = soundClips.map((c) => c.gain ?? 1);
		return gains.every((g) => g === gains[0]) ? gains[0] : undefined;
	});

	function setSoundGain(gain: number | undefined, coalesceKey?: string) {
		onBeforeEdit?.(coalesceKey);
		onChange(
			updateMediaClips(timeline, new Set(soundClips.map((c) => c.id)), (c) => ({
				...c,
				gain,
			})),
		);
	}

	function commonFade(edge: FadeEdge): number | undefined {
		const fades = selectedClips.map((c) => (c as MediaClip)[edge] ?? 0);
		return fades.every((f) => f === fades[0]) ? fades[0] : undefined;
	}

	let commonCurve = $derived.by(() => {
		const curves = selectedClips.map(
			(c): FadeCurve => (c as MediaClip).fadeCurve ?? "linear",
		);
		return curves.every((v) => v === curves[0]) ? curves[0] : undefined;
	});

	function setFadeCurve(curve: FadeCurve) {
		onBeforeEdit?.();
		onChange(
			updateMediaClips(timeline, new Set(selectedClipIds), (c) => ({
				...c,
				fadeCurve: curve === "linear" ? undefined : curve,
			})),
		);
	}

	function setFade(edge: FadeEdge, sec: number) {
		onBeforeEdit?.();
		onChange(
			updateMediaClips(timeline, new Set(selectedClipIds), (c) => ({
				...c,
				[edge]: sec > 0 ? sec : undefined,
			})),
		);
	}

	$effect(() => {
		if (selectedClips.length === 0 || !onModeChange) return;
		return stack.registerSelectionBar("media", clipBar);
	});

	// The same payload the media rail and the sequence grid send, so a thumb dragged
	// onto a lane either retargets the clip it lands on or lays down a new one.
	let dropLaneId = $state<string | null>(null);
	let dropClipId = $state<string | null>(null);
	/** Where a drop on empty space would put its clip, drawn as a ghost. */
	let dropGhost = $state<{
		laneId: string;
		start: number;
		end: number;
	} | null>(null);
	/** Where a Ctrl+click would add a clip, and the media it would show. */
	let addGhost = $state<{
		laneId: string;
		start: number;
		end: number;
		sourceId: string | null;
	} | null>(null);
	let lastPointer: { laneId: string; clientX: number } | null = null;
	let ghost = $derived(
		dropGhost
			? { ...dropGhost, source: sourceById(draggedSourceId()) }
			: addGhost && { ...addGhost, source: sourceById(addGhost.sourceId) },
	);
	let dropClipIds = $derived(dropClipId ? dropTargetIds(dropClipId) : []);

	function updateAddGhost(ctrlHeld: boolean) {
		addGhost = null;
		const at = lastPointer;
		if (!ctrlHeld || !at || ctrl.drag || dropGhost) return;
		if (dropTargetClip(at.laneId, at.clientX)) return;
		const lane = ctrl.laneOf(at.laneId);
		if (!lane || trackDuration <= 0 || !ctrl.overTrack(at.clientX)) return;
		const time = ctrl.timeAt(at.clientX);
		const sourceId = newClipSourceId(lane, time);
		const span = clipSpanAt(lane, time, sourceId);
		if (span) addGhost = { laneId: at.laneId, ...span, sourceId };
	}

	function onTrackPointerMove(e: PointerEvent, laneId: string) {
		lastPointer = { laneId, clientX: e.clientX };
		updateAddGhost((e.ctrlKey || e.metaKey) && e.buttons === 0);
		ctrl.onPointerMove(e);
	}

	function onTrackPointerLeave() {
		lastPointer = null;
		addGhost = null;
	}

	function onModifierKey(e: KeyboardEvent) {
		if (e.key === "Control" || e.key === "Meta") {
			updateAddGhost(e.ctrlKey || e.metaKey);
		}
	}

	function isSourceDrag(e: DragEvent): boolean {
		return !!e.dataTransfer?.types.includes(SOURCE_DND_TYPE);
	}

	function clearDrop() {
		dropLaneId = null;
		dropClipId = null;
		dropGhost = null;
	}

	function onLaneDragOver(e: DragEvent, laneId: string) {
		if (!isSourceDrag(e)) return;
		// Without preventDefault the browser refuses the drop entirely.
		e.preventDefault();
		const onClip = dropTargetClip(laneId, e.clientX);
		dropLaneId = laneId;
		dropClipId = onClip?.id ?? null;
		dropGhost = onClip ? null : ghostAt(laneId, e.clientX);
		// "none" over a gap too narrow to hold a clip: the cursor is the only thing that
		// can say so before the drop does nothing.
		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = onClip || dropGhost ? "copy" : "none";
		}
	}

	function ghostAt(
		laneId: string,
		clientX: number,
	): { laneId: string; start: number; end: number } | null {
		const lane = ctrl.laneOf(laneId);
		if (!lane || trackDuration <= 0 || !ctrl.overTrack(clientX)) return null;
		const span = clipSpanAt(lane, ctrl.timeAt(clientX), draggedSourceId());
		return span && { laneId, ...span };
	}

	function dropTargetClip(laneId: string, clientX: number): MediaClip | null {
		const lane = ctrl.laneOf(laneId);
		if (!lane || !ctrl.overTrack(clientX)) return null;
		const t = ctrl.timeAt(clientX);
		return lane.clips.find((c) => t >= c.start && t < c.end) ?? null;
	}

	/** A drop on a selected clip lands on the whole selection. */
	function dropTargetIds(clipId: string): string[] {
		return selectedClipIds.includes(clipId) ? selectedClipIds : [clipId];
	}

	function onLaneDragLeave(e: DragEvent) {
		// Ignore the leaves fired crossing between a row's own children.
		if (
			e.currentTarget instanceof Element &&
			e.relatedTarget instanceof Node &&
			e.currentTarget.contains(e.relatedTarget)
		) {
			return;
		}
		clearDrop();
	}

	/** A thumb dropped on a clip retargets it, or the whole selection when it is part
	 * of one; one dropped on the lane's empty space lays down a new clip there. */
	function onLaneDrop(e: DragEvent, laneId: string) {
		if (!isSourceDrag(e)) return;
		e.preventDefault();
		const sourceId = e.dataTransfer?.getData(SOURCE_DND_TYPE) ?? "";
		const onClip = dropTargetClip(laneId, e.clientX);
		const ghost = dropGhost;
		clearDrop();
		const lane = ctrl.laneOf(laneId);
		if (!sourceId || !lane) return;
		if (onClip) {
			const ids = new Set(dropTargetIds(onClip.id));
			const changes = timeline.lanes.some((l) =>
				l.clips.some((c) => ids.has(c.id) && clipSourceId(l, c) !== sourceId),
			);
			if (!changes) return;
			onBeforeEdit?.();
			onChange(
				autoOnSlideshows(
					setMediaClipSources(timeline, [...ids], sourceId),
					ids,
					isSlideshow,
				),
			);
			return;
		}
		if (!ghost || ghost.laneId !== laneId) return;
		// A lane with no media of its own takes the drop as its default too.
		const inherits = lane.sourceId === null || lane.sourceId === sourceId;
		const clip = autoOnSlideshow(
			createMediaClip(
				ghost.start,
				ghost.end,
				0,
				inherits ? undefined : sourceId,
			),
			isSlideshow(sourceId),
		);
		onBeforeEdit?.();
		onChange(
			updateMediaLane(timeline, laneId, (l) => ({
				...addClip(l, clip, trackDuration),
				sourceId: inherits ? sourceId : l.sourceId,
			})),
		);
		ctrl.selectOnly(clip.id);
	}

	function sourceById(id: string | null): SequenceSource | undefined {
		return id ? sourceMap.get(id) : undefined;
	}

	function clipSource(
		lane: MediaLane,
		clip: MediaClip,
	): SequenceSource | undefined {
		return sourceById(clipSourceId(lane, clip));
	}

	function clipLabel(lane: MediaLane, clip: MediaClip): string {
		return clipSource(lane, clip)?.name ?? "No source";
	}

	function transitionNote(clip: MediaClip): string {
		const t = clip.transition;
		if (!t || transitionLength(clip) <= 0) return "";
		const label = TRANSITION_OPTIONS.find((o) => o.value === t.type)?.label;
		return ` — ${label} in`;
	}

	/** Only a lane with a video still holding its own sound has anything to mute. */
	function laneHasSound(lane: MediaLane): boolean {
		return lane.clips.some((c) => {
			const source = clipSource(lane, c);
			return (
				!c.audioDetached && source?.kind === "video" && !isSilent(source.id)
			);
		});
	}

	function toggleSound(lane: MediaLane) {
		const audio = lane.audio ?? DEFAULT_LANE_AUDIO;
		onBeforeEdit?.();
		onChange(
			updateMediaLane(timeline, lane.id, (l) => ({
				...l,
				audio: { ...audio, muted: !audio.muted },
			})),
		);
	}

	function chainLabel(clip: MediaClip): string | null {
		if (clip.label === "clean" && !clip.modified) return null;
		return clip.modified && clip.mode !== "interval"
			? `${clip.label}*`
			: clip.label;
	}

	/** Turning solo on aims the sidebar at the lane too. Only ever an existing clip,
	 * unlike `openLane`: soloing must not write to the timeline. */
	function soloLane(lane: MediaLane) {
		const turningOn = soloLaneId !== lane.id;
		onToggleSolo?.(lane.id);
		if (!turningOn) return;
		const first = [...lane.clips].sort((a, b) => a.start - b.start)[0];
		if (first) ctrl.selectOnly(first.id);
	}

	/** The span a clip added at `time` gets. A dropped video keeps its whole shot (as
	 * trimmed and at its speed) when that runs past the drop length. */
	function clipSpanAt(
		lane: MediaLane,
		time: number,
		sourceId?: string | null,
	): { start: number; end: number } | null {
		const source = sourceById(sourceId ?? null);
		const want = source
			? droppedClipLength(source, edits[source.id])
			: DEFAULT_CLIP_LENGTH;
		return newClipSpan(lane, time, trackDuration, want);
	}

	// Local to the lanes. The selections are mutually exclusive, so a Ctrl+C with
	// clips selected can only mean these.
	let clipboard = $state<MediaClipboardEntry[]>([]);
	/** What the clipboard was copied from, plus every copy stamped since. */
	let copiedIds = new Set<string>();
	/** The copy stamp when the clipboard was last filled; a paste answers only if it
	 * matches. */
	let clipStamp = -1;

	function copySelection(): boolean {
		if (selectedClipIds.length === 0) return false;
		clipboard = copyMediaClips(timeline, selectedClipIds);
		copiedIds = new Set(selectedClipIds);
		if (clipboard.length === 0) return false;
		clipStamp = markCopied();
		return true;
	}

	function pasteClipboard(): boolean {
		if (clipboard.length === 0 || latestCopy() !== clipStamp) return false;
		const ontoSelf =
			selectedClipIds.length > 0 &&
			selectedClipIds.every((id) => copiedIds.has(id));
		if (selectedClipIds.length > 0 && !ontoSelf) {
			onBeforeEdit?.();
			onChange(pasteMediaContentOnto(timeline, selectedClipIds, clipboard));
			return true;
		}
		return pasteClips();
	}

	/** Where the Ctrl ghost shows, so Ctrl+V lands like a Ctrl+click would. */
	function pasteClips(): boolean {
		const at = addGhost
			? { time: addGhost.start, laneId: addGhost.laneId }
			: stack.pasteTarget();
		const result = pasteMediaClips(
			timeline,
			clipboard,
			at.time,
			trackDuration,
			at.laneId,
		);
		if (result.clipIds.length === 0) return false;
		onBeforeEdit?.();
		onChange(result.timeline);
		for (const id of result.clipIds) copiedIds.add(id);
		selectedClipIds = result.clipIds;
		selectedClipId = result.clipIds[result.clipIds.length - 1];
		return true;
	}
</script>

<svelte:window
	onkeydown={(e) => {
		onModifierKey(e);
		ctrl.onKeyDown(e);
	}}
	onkeyup={onModifierKey}
	onblur={onTrackPointerLeave}
/>

<div class="media-tl">
	{#each timeline.lanes as lane (lane.id)}
		{const activeRowClip = $derived(keyedRowClip(lane))}
		{const laneRows = $derived(laneKeyRows(lane))}
		{const rows = $derived(
			activeRowClip
				? [...laneRows, ...chainKeyRows(activeRowClip, laneRows.length)]
				: laneRows,
		)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="tl-row"
			class:lifted={draggingLaneId === lane.id}
			class:drop-target={dropLaneId === lane.id && !dropClipId}
			class:folded={foldedLaneIds.has(lane.id)}
			style="order: {stackIndex(layerOrder, lane.id)}"
			data-layer-id={lane.id}
			data-lane-kind="media"
			ondragover={(e) => onLaneDragOver(e, lane.id)}
			ondragleave={onLaneDragLeave}
			ondrop={(e) => onLaneDrop(e, lane.id)}
		>
			<ClipLaneGutter
				{lane}
				{layerOrder}
				{onLaneDragStart}
				folded={foldedLaneIds.has(lane.id)}
				{onToggleFold}
				onToggleEnabled={() => ctrl.setLane(lane.id, "enabled", !lane.enabled)}
				nameTitle="{lane.name} — click to edit this lane's placement and effects."
				onNameClick={() => ctrl.openLane(lane)}
				onRename={(name) => ctrl.setLane(lane.id, "name", name)}
				onDelete={() => ctrl.requestDeleteLane(lane)}
			>
				{#if onToggleSolo}
					<button
						class="lane-solo"
						class:on={soloLaneId === lane.id}
						title={soloLaneId === lane.id
							? "Stop soloing — show the whole frame again"
							: "Solo: show only this lane on the canvas"}
						aria-pressed={soloLaneId === lane.id}
						onclick={() => soloLane(lane)}
					>
						<Focus size={12} />
					</button>
				{/if}
				{#if onCopyLane}
					<button
						class="lane-copy"
						title="Copy this lane with its clips and effects into a new lane above it"
						onclick={() => onCopyLane(lane.id)}
					>
						<Copy size={12} />
					</button>
				{/if}
				{#snippet trailing()}
					{#if onToggleKeyRows && rows.length > 0}
						<KeyRowsToggle
							open={keyRowsOpen.has(lane.id)}
							onToggle={() => onToggleKeyRows(lane.id)}
						/>
					{/if}
					{#if plan && laneHasSound(lane)}
						{const muted = $derived(lane.audio?.muted ?? false)}
						<button
							class="lane-sound"
							class:off={muted}
							aria-pressed={!muted}
							title={muted
								? "Sound muted — click to hear this lane's videos"
								: "Sound on — click to mute this lane's videos"}
							onclick={() => toggleSound(lane)}
						>
							{#if muted}<VolumeX size={12} />{:else}<Volume2 size={12} />{/if}
						</button>
					{/if}
				{/snippet}
			</ClipLaneGutter>

			<div
				class="tl-lane lane-track"
				use:ctrl.laneTrack={lane.id}
				style={foldedLaneIds.has(lane.id)
					? `min-height: ${LANE_FOLDED_HEIGHT}px`
					: `height: ${LANE_HEIGHT}px`}
				role="group"
				aria-label="{lane.name} clips"
				ondblclick={(e) => ctrl.onTrackDblClick(e, lane.id)}
				onpointerdown={(e) => {
					addGhost = null;
					ctrl.onLanePointerDown(e, lane.id);
				}}
				onpointermove={(e) => onTrackPointerMove(e, lane.id)}
				onpointerleave={onTrackPointerLeave}
				onpointerup={(e) => ctrl.onPointerUp(e)}
				onpointercancel={(e) => ctrl.onPointerUp(e)}
			>
				{#if hasLaneKeys(lane) && lane.clips.some( (c) => selectedClipIds.includes(c.id) )}
					{const from = $derived(vp.viewStart)}
					{const layerTarget = $derived(gridKeyTarget(editAt))}
					{const easeAt = $derived(laneEaseLookup(lane))}
					{const keyedAt = $derived(keyedLookup(laneRows))}
					<ClipKeys
						scope="layer"
						times={laneKeyTimes(lane).map((t) => t - from)}
						length={vp.viewEnd - from}
						start={from}
						easeAt={(t) => easeAt(from + t)}
						beatSec={bpm > 0 ? 60 / bpm : 0}
						{beatOffset}
						onSeek={(t) => onSeek?.(t)}
						onMove={(times, delta, key) =>
							editLane(
								lane.id,
								(l) =>
									moveLaneKeys(
										l,
										times.map((t) => from + t),
										delta,
									),
								key,
							)}
						onEase={(times, ease) =>
							editLane(lane.id, (l) =>
								setLaneEaseAt(
									l,
									times.map((t) => from + t),
									ease,
								),
							)}
						onDelete={(times) =>
							editLane(lane.id, (l) =>
								removeLaneKeysAt(
									l,
									times.map((t) => from + t),
								),
							)}
						onDeleteAll={() => editLane(lane.id, clearLaneKeys)}
						onSimplify={() => editLane(lane.id, simplifyLaneKeys)}
						onRepeatEvery={(times, period) =>
							editLane(lane.id, (l) =>
								repeatLaneKeysEvery(
									l,
									times.map((t) => from + t),
									period,
									Math.max(...l.clips.map((c) => c.end)),
								),
							)}
						describe={(t) => keyedAt(from + t)}
						onCopy={(times) =>
							laneKeysAt(
								lane,
								times.map((t) => from + t),
							)}
						onRepeat={(times) =>
							editLane(lane.id, (l) =>
								repeatLaneKeys(
									l,
									Math.max(...l.clips.map((c) => c.end)),
									times.map((t) => from + t),
								),
							)}
						focus={keyFocus.current?.owner === lane.id
							? { ...keyFocus.current, t: keyFocus.current.t - from }
							: null}
						box={keyBox.current?.laneId === lane.id
							? {
									...keyBox.current,
									from: keyBox.current.from - from,
									to: keyBox.current.to - from,
								}
							: null}
						target={layerTarget === null ? null : layerTarget - from}
					/>
				{/if}
				{#each lane.clips as clip (clip.id)}
					{const left = $derived(vp.toPct(clip.start))}
					{const width = $derived(vp.toPct(clip.end) - left)}
					{#if left < 100 && left + width > 0}
						{@const edge = ctrl.edgeWidth(clip)}
						{@const src = clipSource(lane, clip)}
						{@const repeats =
							src && isTimed(src)
								? videoClipRepeats(edits[src.id], src.duration, clip)
								: []}
						<div
							class="clip"
							class:selected={selectedClipIds.includes(clip.id)}
							class:primary={selectedClipIds.length > 1 &&
								clip.id === selectedClipId}
							class:muted={!lane.enabled}
							class:retargeted={!!clip.sourceId}
							class:drop-target={dropClipIds.includes(clip.id)}
							style="left: {left}%; width: {width}%"
							role="button"
							tabindex="0"
							title="{clipLabel(lane, clip)}{transitionNote(clip)}{repeatNote(
								repeats,
							)} — double-click to edit"
							ondblclick={() => ctrl.selectOnly(clip.id)}
							draggable="false"
							ondragstart={(e) => e.preventDefault()}
							onpointerdown={(e) =>
								ctrl.onClipPointerDown(e, lane.id, clip.id, "move")}
							onkeydown={(e) => ctrl.onClipKeydown(e, clip.id)}
						>
							<span
								class="clip-edge start"
								style="width: {edge}px"
								role="presentation"
								onpointerdown={(e) =>
									ctrl.onClipPointerDown(e, lane.id, clip.id, "start")}
							></span>
							{#if src && isTimed(src)}
								<ClipFilmstrip
									{clip}
									{src}
									{slideThumb}
									{edits}
									durations={sourceDurations}
									pxPerSec={ctrl.clipPx({ start: 0, end: 1 })}
									viewStart={vp.viewStart}
									viewEnd={vp.viewEnd}
									tilePx={LANE_HEIGHT}
								/>
							{:else if src?.thumbUrl}
								<span
									class="clip-thumb"
									style="background-image: url({src.thumbUrl})"
								></span>
							{/if}
							{#if transitionLength(clip) > 0}
								<span
									class="clip-transition"
									style="width: {(transitionLength(clip) /
										(clip.end - clip.start)) *
										100}%"
								></span>
							{/if}
							<ClipRepeats {clip} times={repeats} px={ctrl.clipPx(clip)} />
							{#if ctrl.clipPx(clip) >= MIN_LABEL_PX}
								<span class="clip-label">
									{clipLabel(lane, clip)}
									{#if chainLabel(clip)}
										<span class="clip-chain">{chainLabel(clip)}</span>
									{/if}
								</span>
							{/if}
							<ChainClipKeys
								{clip}
								laneId={lane.id}
								selected={selectedClipIds.includes(clip.id)}
								summary={!keyRowsOpen.has(lane.id)}
								{bpm}
								{beatOffset}
								{onSeek}
								{editAt}
								onEdit={(edit, key) => editClipKeys(clip.id, edit, key)}
							/>
							<span
								class="clip-edge end"
								style="width: {edge}px"
								role="presentation"
								onpointerdown={(e) =>
									ctrl.onClipPointerDown(e, lane.id, clip.id, "end")}
							></span>
						</div>
					{/if}
				{/each}

				{#if plan && peaksOf && !foldedLaneIds.has(lane.id)}
					{@const segs = segmentsByLane.get(lane.id)}
					{#if segs && segs.length > 0}
						<LaneWaveform
							variant="strip"
							segments={segs}
							{peaksOf}
							version={audioVersion}
						/>
					{/if}
				{/if}

				{#if ghost?.laneId === lane.id}
					{const left = $derived(vp.toPct(ghost.start))}
					{const width = $derived(vp.toPct(ghost.end) - left)}
					<div class="clip ghost" style="left: {left}%; width: {width}%">
						{#if ghost.source?.thumbUrl}
							<span
								class="clip-thumb"
								style="background-image: url({ghost.source.thumbUrl})"
							></span>
						{/if}
						{#if ctrl.clipPx(ghost) >= MIN_LABEL_PX}
							<span class="clip-label">{ghost.source?.name ?? "New clip"}</span>
						{/if}
					</div>
				{/if}

				<ClipBoundaries {ctrl} {lane} />
			</div>
		</div>
		{#if keyRowsOpen.has(lane.id) && rows.length > 0}
			<KeyRows
				{rows}
				order={stackIndex(layerOrder, lane.id)}
				toPct={(t) => vp.toPct(t)}
				viewStart={vp.viewStart}
				viewEnd={vp.viewEnd}
				{bpm}
				{beatOffset}
				onSeek={(t) => onSeek?.(t)}
				editAt={rowsEditable(lane) ? editAt : null}
				onTracks={(tracks, key) => editKeyRows(lane, tracks, key)}
				onOpenRow={(row) => openKeyRow(lane, row)}
				laneId={lane.id}
			/>
		{/if}
	{/each}

	{#if joinPopover}
		<TransitionPopover
			anchor={joinPopover.anchor}
			transitions={joinClips.map((c) => c.transition)}
			onChange={editJoinTransitions}
			onClose={() => (joinPopover = null)}
		/>
	{/if}

	{#if ctrl.lanePendingDelete}
		<LaneDeleteDialog
			lane={ctrl.lanePendingDelete}
			laneNoun="media lane"
			onConfirm={(id) => ctrl.deleteLane(id)}
			onCancel={() => (ctrl.lanePendingDelete = null)}
		/>
	{/if}
</div>

{#snippet clipBar()}
	<ChainClipBar
		title="Media"
		{selectedClips}
		label={(c) => chainLabel(c as MediaClip) ?? "clean"}
		{bpm}
		{onApplyPreset}
		{onRoll}
		{onClear}
		{onModeChange}
		{rollsOnCuts}
	>
		{#snippet leading()}
			{#if soundClips.length > 0}
				<ClipVolume
					value={commonGain}
					onInput={(v) =>
						setSoundGain(
							v === 1 ? undefined : v,
							`media-gain-${selectedClipIds.join(",")}`,
						)}
					onReset={() => setSoundGain(undefined)}
				/>
			{/if}
		{/snippet}
		{#snippet trailing()}
			<ClipFades
				fadeInSec={commonFade("fadeInSec")}
				fadeOutSec={commonFade("fadeOutSec")}
				fadeCurve={commonCurve}
				onFade={setFade}
				onCurve={setFadeCurve}
			/>
		{/snippet}
	</ChainClipBar>
{/snippet}

<style>
	/* The chain rides after the media name, dimmer: what it shows first, what runs on
	   it second. */
	.clip-chain {
		margin-left: 0.35rem;
		color: var(--mosh);
		opacity: 0.85;
	}

	/* No box of its own: the rows join the layer column their sibling renders into. */
	.media-tl {
		display: contents;
	}

	/* A source is being dragged over this row's empty space and a clip would be cut. */
	.tl-row.drop-target .lane-track {
		border-color: var(--live);
		box-shadow: inset 0 0 0 1px var(--live);
	}

	.lane-sound:hover,
	.lane-copy:hover {
		color: var(--text);
	}

	.lane-sound.off {
		color: var(--text-4);
	}

	/* Lit rather than dimmed, unlike the eye: solo is a mode the editor is in. */
	.lane-solo:hover {
		color: var(--text);
	}

	.lane-solo.on {
		color: var(--mosh);
	}

	.clip.retargeted::after {
		content: "";
		position: absolute;
		top: 2px;
		left: 2px;
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: var(--mosh);
		pointer-events: none;
	}

	/* The clip a drop would make, at the span it would get. */
	.clip.ghost {
		border-style: dashed;
		border-color: var(--mosh);
		background: rgba(0, 0, 0, 0.35);
		color: var(--text-2);
		pointer-events: none;
	}

	.clip.drop-target {
		border-color: var(--mosh);
		box-shadow: inset 0 0 0 1px var(--mosh);
	}

	/* The source's thumbnail, tiled along the clip: a filmstrip reads as "this media"
	   faster than the file name. */
	/* A wedge over the stretch the clip spends blending in. */
	.clip-transition {
		position: absolute;
		top: 0;
		bottom: 0;
		left: 0;
		background: linear-gradient(
			to top right,
			color-mix(in srgb, var(--clip-accent) 40%, transparent) 50%,
			transparent 50%
		);
		border-right: 1px solid
			color-mix(in srgb, var(--clip-accent) 60%, transparent);
		pointer-events: none;
	}

	.clip-thumb {
		position: absolute;
		inset: 0;
		background-size: auto 100%;
		background-repeat: repeat-x;
		opacity: 0.35;
		pointer-events: none;
	}
</style>

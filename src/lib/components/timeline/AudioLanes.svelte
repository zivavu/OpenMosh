<script lang="ts">
	import { onDestroy } from "svelte";
	import { Activity, Metronome, Mic, Repeat } from "lucide-svelte";
	import { getTimelineStack } from "../../editor/timeline-stack.svelte";
	import {
		applyLook,
		copyLooks,
		lookOf,
		pasteAction,
		pasteLooks,
	} from "../../editor/clip-look";
	import {
		draggedTrackId,
		endTrackDrag,
		TRACK_DND_TYPE,
	} from "../../editor/source-drag.svelte";
	import { freeRangeAt, MIN_CLIP_LENGTH } from "../../timeline/clips";
	import { startLayerRowDrag, type LayerRef } from "../../timeline/layer-order";
	import {
		copyAudioClips,
		pasteAudioClips,
		type AudioClipboardEntry,
	} from "../../mix/clipboard";
	import { ClipLaneController } from "../../timeline/clip-lane-controller.svelte";
	import { repeatNote, type MixSegment } from "../../mix/plan";
	import type { SourceEdit } from "../../media/source-edit";
	import ClipRepeats from "./ClipRepeats.svelte";
	import {
		audioSourceAnchor,
		createAudioClip,
		splitAudioClipAt,
		trackSourceId,
		type AudioClip,
		type AudioLane,
	} from "../../mix/types";
	import ClipBoundaries from "./ClipBoundaries.svelte";
	import ClipLaneGutter from "./ClipLaneGutter.svelte";
	import LaneDeleteDialog from "./LaneDeleteDialog.svelte";
	import LaneWaveform from "./LaneWaveform.svelte";
	import RepeatButton from "./RepeatButton.svelte";
	import ClipVolume from "./ClipVolume.svelte";
	import ClipFades from "./ClipFades.svelte";
	import { AudioClipSelection } from "../../editor/audio-clip-selection.svelte";

	const LANE_HEIGHT = 30;
	const LANE_FOLDED_HEIGHT = 14;
	const NO_FOLDS: ReadonlySet<string> = new Set();
	const MIN_LABEL_PX = 44;

	interface Props {
		lanes: AudioLane[];
		selectedClipId?: string | null;
		selectedClipIds?: string[];
		onChange: (lanes: AudioLane[]) => void;
		onBeforeEdit?: (coalesceKey?: string) => void;
		/** The mix, for the waveforms. */
		plan: MixSegment[];
		peaksOf: (sourceId: string) => Float32Array | null;
		version: number;
		sourceName: (sourceId: string | null) => string;
		/** The source the BPM is measured from: the song, or a video's sound. */
		bpmSourceId?: string | null;
		onSetBpmSource?: (sourceId: string) => void;
		/** Where each clip's sound starts over, if it does. */
		repeatsOf?: (clip: AudioClip) => number[];
		/** Per-source edits, so a video's sound splits where its picture would. */
		edits?: Record<string, SourceEdit>;
		/** Pool videos' lengths, where a bouncing clip's sound turns. */
		videoLengths?: Record<string, number>;
		/** Where a clip's sound runs out, measured as if it ran to `until`: snap targets. */
		sourceEndsOf?: (clip: AudioClip, until: number) => number[];
		/** Sits under the layer rows, whatever their stacking. */
		orderBase: number;
		foldedLaneIds?: ReadonlySet<string>;
		onToggleFold?: (laneId: string) => void;
		/** A decoded track's length, for the drop ghost; null until it decodes. */
		trackLength?: (sourceId: string) => number | null;
		/** A library song dropped on clips swaps their sound; on empty space, it adds a clip. */
		onDropTrack?: (
			trackId: string,
			target: { clipIds: string[] } | { laneId: string; time: number },
		) => void;
		/** Starts a mic take on the lane, or stops the one running. */
		onRecord?: (laneId: string) => void;
		/** The take running, up to where it has got. */
		recording?: { laneId: string; start: number; end: number } | null;
		/** The lane whose mic is being asked for. */
		armingLaneId?: string | null;
	}

	let {
		lanes,
		selectedClipId = $bindable(null),
		selectedClipIds = $bindable([]),
		onChange,
		onBeforeEdit,
		plan,
		peaksOf,
		version,
		sourceName,
		bpmSourceId = null,
		onSetBpmSource,
		repeatsOf = () => [],
		edits = {},
		videoLengths = {},
		sourceEndsOf,
		orderBase,
		foldedLaneIds = NO_FOLDS,
		onToggleFold,
		trackLength = () => null,
		onDropTrack,
		onRecord,
		recording = null,
		armingLaneId = null,
	}: Props = $props();

	const stack = getTimelineStack();
	const vp = stack.vp;

	/** Sound lanes stack only among themselves, and their order is just for the eye. */
	let laneOrder = $derived<LayerRef[]>(
		lanes.map((l, i) => ({ ...l, kind: "media", z: lanes.length - i })),
	);
	let draggingLaneId = $state<string | null>(null);

	function moveLane(laneId: string, to: number, coalesceKey: string) {
		const from = lanes.findIndex((l) => l.id === laneId);
		if (from === -1 || from === to) return;
		const next = lanes.slice();
		next.splice(to, 0, ...next.splice(from, 1));
		onBeforeEdit?.(coalesceKey);
		onChange(next);
	}

	function startLaneDrag(laneId: string, e: PointerEvent) {
		startLayerRowDrag(e, laneId, {
			order: () => laneOrder,
			reorder: moveLane,
			setDragging: (id) => (draggingLaneId = id),
		});
	}

	const ctrl = new ClipLaneController<AudioClip, AudioLane>(
		{
			kind: "audio",
			defaultClipLength: 4,
			get lanes() {
				return lanes;
			},
			setLanes: (next) => onChange(next),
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
			createClip: (start, end) => createAudioClip(start, end, null),
			splitClipAt: (lane, at) =>
				splitAudioClipAt(lane, at, edits, videoLengths),
			// Sound comes in as files, never as an empty clip drawn on the lane.
			clipSpanAt: () => null,
			copy: copySelection,
			paste: pasteClipboard,
			sourceEnds: (clip, _lane, until) => sourceEndsOf?.(clip, until) ?? [],
			get sourceAnchor() {
				return audioSourceAnchor(edits);
			},
		},
		stack,
	);
	$effect(() => ctrl.syncSelection());
	onDestroy(() => ctrl.dispose());

	let selectedClips = $derived(ctrl.selectedClips);
	let selectionName = $derived(
		selectedClips.length > 1
			? `${selectedClips.length} clips`
			: sourceName(selectedClips[0]?.sourceId ?? null),
	);
	$effect(() => {
		if (selectedClips.length === 0) return;
		return stack.registerSelectionBar("audio", clipBar);
	});

	const selection = new AudioClipSelection({
		get lanes() {
			return lanes;
		},
		get clipIds() {
			return selectedClipIds;
		},
		onChange: (next) => onChange(next),
		onBeforeEdit: (key) => onBeforeEdit?.(key),
	});
	let laneNoun = $derived(
		selection.lanes.length > 1 ? "these clips' lanes" : "this clip's lane",
	);

	let segmentsByLane = $derived.by(() => {
		const map = new Map<string, MixSegment[]>();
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

	let clipboard: AudioClipboardEntry[] = [];
	/** What the clipboard was copied from, plus every copy stamped since. */
	let copiedIds = new Set<string>();
	/** The copy stamp when the clipboard was last filled. */
	let clipStamp = 0;

	function copySelection(): boolean {
		const stamp = copyLooks(lanes, selectedClipIds, lookOf.audio);
		if (!stamp) return false;
		clipboard = copyAudioClips(lanes, selectedClipIds);
		copiedIds = new Set(selectedClipIds);
		clipStamp = stamp;
		return true;
	}

	/** Onto the selection when there is one; otherwise whole clips under the pointer,
	 * or at the start marker on the lane last clicked. */
	function pasteClipboard(): boolean {
		const action = pasteAction(
			selectedClipIds,
			copiedIds,
			clipStamp,
			stack.hasSelection(),
		);
		if (action === "look") {
			onBeforeEdit?.();
			onChange(pasteLooks(lanes, selectedClipIds, applyLook.audio));
			return true;
		}
		return action === "clips" && pasteClips();
	}

	function pasteClips(): boolean {
		const at = stack.pasteTarget();
		const result = pasteAudioClips(
			lanes,
			clipboard,
			at.time,
			stack.trackDuration,
			at.laneId,
		);
		if (result.clipIds.length === 0) return false;
		onBeforeEdit?.();
		onChange(result.lanes);
		for (const id of result.clipIds) copiedIds.add(id);
		selectedClipIds = result.clipIds;
		selectedClipId = result.clipIds[result.clipIds.length - 1];
		return true;
	}

	let dropLaneId = $state<string | null>(null);
	let dropClipId = $state<string | null>(null);
	/** Where a drop on empty space would put its clip. */
	let dropGhost = $state<{
		laneId: string;
		start: number;
		end: number;
	} | null>(null);
	/** A drop on a selected clip lands on the whole selection. */
	let dropClipIds = $derived(
		dropClipId
			? selectedClipIds.includes(dropClipId)
				? selectedClipIds
				: [dropClipId]
			: [],
	);

	function isTrackDrag(e: DragEvent): boolean {
		return !!onDropTrack && !!e.dataTransfer?.types.includes(TRACK_DND_TYPE);
	}

	function clearDrop() {
		dropLaneId = null;
		dropClipId = null;
		dropGhost = null;
	}

	function dropTargetClip(laneId: string, clientX: number): AudioClip | null {
		const lane = ctrl.laneOf(laneId);
		if (!lane || !ctrl.overTrack(clientX)) return null;
		const t = ctrl.timeAt(clientX);
		return lane.clips.find((c) => t >= c.start && t < c.end) ?? null;
	}

	/** The span the clip gets: from the drop to the song's end, or the next clip. */
	function ghostAt(laneId: string, clientX: number) {
		const lane = ctrl.laneOf(laneId);
		const duration = stack.trackDuration;
		if (!lane || duration <= 0 || !ctrl.overTrack(clientX)) return null;
		const time = ctrl.timeAt(clientX);
		const range = freeRangeAt(lane, time, duration);
		if (!range) return null;
		const trackId = draggedTrackId();
		const length = trackId ? trackLength(trackSourceId(trackId)) : null;
		const end = Math.min(range.end, length === null ? Infinity : time + length);
		return end - time >= MIN_CLIP_LENGTH ? { laneId, start: time, end } : null;
	}

	function onLaneDragOver(e: DragEvent, laneId: string) {
		if (!isTrackDrag(e)) return;
		// Without preventDefault the browser refuses the drop entirely.
		e.preventDefault();
		const onClip = dropTargetClip(laneId, e.clientX);
		dropLaneId = laneId;
		dropClipId = onClip?.id ?? null;
		dropGhost = onClip ? null : ghostAt(laneId, e.clientX);
		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = onClip || dropGhost ? "copy" : "none";
		}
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

	function onLaneDrop(e: DragEvent, laneId: string) {
		if (!isTrackDrag(e)) return;
		e.preventDefault();
		const trackId = e.dataTransfer?.getData(TRACK_DND_TYPE) ?? "";
		const clipIds = dropClipIds;
		const ghost = dropGhost;
		clearDrop();
		endTrackDrag();
		if (!trackId) return;
		if (clipIds.length > 0) onDropTrack?.(trackId, { clipIds });
		else if (ghost?.laneId === laneId) {
			onDropTrack?.(trackId, { laneId, time: ghost.start });
		}
	}

	function clipLabel(clip: AudioClip): string {
		const gain = clip.gain ?? 1;
		const name = sourceName(clip.sourceId);
		return gain === 1 ? name : `${name} · ${Math.round(gain * 100)}%`;
	}
</script>

<svelte:window onkeydown={(e) => ctrl.onKeyDown(e)} />

<div class="audio-tl">
	{#each lanes as lane, i (lane.id)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="tl-row audio-row"
			class:lifted={draggingLaneId === lane.id}
			class:folded={foldedLaneIds.has(lane.id)}
			class:drop-target={dropLaneId === lane.id && !dropClipId}
			style="order: {orderBase + i}"
			data-layer-id={lane.id}
			ondragover={(e) => onLaneDragOver(e, lane.id)}
			ondragleave={onLaneDragLeave}
			ondrop={(e) => onLaneDrop(e, lane.id)}
		>
			<ClipLaneGutter
				{lane}
				layerOrder={laneOrder}
				onLaneDragStart={startLaneDrag}
				folded={foldedLaneIds.has(lane.id)}
				{onToggleFold}
				eyeTitles={["Mute this lane", "Unmute this lane"]}
				eyeIcon="sound"
				onToggleEnabled={() => ctrl.setLane(lane.id, "enabled", !lane.enabled)}
				nameTitle="{lane.name} — sound only. Double-click to rename."
				onNameClick={() => {
					const first = lane.clips[0];
					if (first) ctrl.selectOnly(first.id);
				}}
				onRename={(name) => ctrl.setLane(lane.id, "name", name)}
				onDelete={() => ctrl.requestDeleteLane(lane)}
			>
				{#if onRecord}
					{@const live =
						recording?.laneId === lane.id || armingLaneId === lane.id}
					<button
						class="lane-record"
						class:on={live}
						aria-pressed={live}
						disabled={!live && (!!recording || !!armingLaneId)}
						title={live
							? "Stop recording"
							: "Record your microphone onto this lane from the playhead while the project plays. Wear headphones to keep the playback out of the take."}
						onclick={() => onRecord?.(lane.id)}
					>
						<Mic size={12} />
					</button>
				{/if}
			</ClipLaneGutter>

			<div
				class="tl-lane lane-track"
				use:ctrl.laneTrack={lane.id}
				style={foldedLaneIds.has(lane.id)
					? `min-height: ${LANE_FOLDED_HEIGHT}px`
					: `height: ${LANE_HEIGHT}px`}
				role="group"
				aria-label="{lane.name} clips"
				onpointerdown={(e) => ctrl.onLanePointerDown(e, lane.id)}
				onpointermove={(e) => ctrl.onPointerMove(e)}
				onpointerup={(e) => ctrl.onPointerUp(e)}
				onpointercancel={(e) => ctrl.onPointerUp(e)}
			>
				{#each lane.clips as clip (clip.id)}
					{const left = $derived(vp.toPct(clip.start))}
					{const width = $derived(vp.toPct(clip.end) - left)}
					{#if left < 100 && left + width > 0}
						{@const edge = ctrl.edgeWidth(clip)}
						{@const repeats = repeatsOf(clip)}
						<div
							class="clip"
							class:selected={selectedClipIds.includes(clip.id)}
							class:primary={selectedClipIds.length > 1 &&
								clip.id === selectedClipId}
							class:muted={!lane.enabled}
							class:orphan={!clip.sourceId}
							class:drop-target={dropClipIds.includes(clip.id)}
							style="left: {left}%; width: {width}%"
							role="button"
							tabindex="0"
							title="{clipLabel(clip)}{repeatNote(repeats)}"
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
							<ClipRepeats {clip} times={repeats} px={ctrl.clipPx(clip)} />
							{#if ctrl.clipPx(clip) >= MIN_LABEL_PX}
								<span class="clip-label">{clipLabel(clip)}</span>
							{/if}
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

				{#if recording?.laneId === lane.id}
					{const left = $derived(vp.toPct(recording.start))}
					{const width = $derived(Math.max(0, vp.toPct(recording.end) - left))}
					<div class="clip take" style="left: {left}%; width: {width}%"></div>
				{/if}

				{#if dropGhost?.laneId === lane.id}
					{const left = $derived(vp.toPct(dropGhost.start))}
					{const width = $derived(vp.toPct(dropGhost.end) - left)}
					<div class="clip ghost" style="left: {left}%; width: {width}%"></div>
				{/if}

				{#if !foldedLaneIds.has(lane.id)}
					{@const segs = segmentsByLane.get(lane.id)}
					{#if segs && segs.length > 0}
						<LaneWaveform segments={segs} {peaksOf} {version} />
					{/if}
				{/if}

				<ClipBoundaries {ctrl} {lane} />
			</div>
		</div>
	{/each}

	{#if ctrl.lanePendingDelete}
		<LaneDeleteDialog
			lane={ctrl.lanePendingDelete}
			clipNoun="audio clip"
			onConfirm={(id) => ctrl.deleteLane(id)}
			onCancel={() => (ctrl.lanePendingDelete = null)}
		/>
	{/if}
</div>

{#snippet clipBar()}
	<!-- Can outlive the selection by a frame, while the bar is being taken down. -->
	{#if selectedClips.length > 0}
		<div class="audio-bar">
			<span class="audio-title">Audio</span>
			<span class="tl-tool-label tl-tool-name" title={selectionName}
				>{selectionName}</span
			>
			<ClipVolume
				value={selection.gain}
				onInput={(v) => selection.setGain(v)}
				onReset={() => selection.resetGain()}
			/>
			<div class="tl-tool-sep"></div>
			<button
				class="tl-tool-btn"
				class:active={selection.allLoop}
				aria-pressed={selection.allLoop}
				title={selection.allLoop
					? "Looping: the sound starts over when it runs out. Click to play it once."
					: "Loop: start the sound over when it runs out, then drag the clip's end out as far as you want"}
				onclick={() => selection.setLoop(!selection.allLoop)}
			>
				<Repeat size={12} /> Loop
			</button>
			{#if selection.sourceId && onSetBpmSource}
				{@const sourceId = selection.sourceId}
				{@const isSource = sourceId === bpmSourceId}
				<button
					class="tl-tool-btn"
					class:active={isSource}
					aria-pressed={isSource}
					title={isSource
						? "The BPM comes from this sound"
						: "Measure the BPM from this sound instead, and time the beat grid by it"}
					onclick={() => onSetBpmSource(sourceId)}
				>
					<Metronome size={12} /> BPM source
				</button>
			{/if}
			<button
				class="tl-tool-btn drives"
				class:active={selection.allDrive}
				aria-pressed={selection.allDrive}
				title={selection.allDrive
					? `Effects react to the sound on ${laneNoun}. Click to stop.`
					: `Let the sound on ${laneNoun} drive the audio links, so effects react to it`}
				onclick={() => selection.setDrives(!selection.allDrive)}
			>
				<Activity size={12} /> Drives FX
			</button>
			<ClipFades
				fadeInSec={selection.fadeInSec}
				fadeOutSec={selection.fadeOutSec}
				fadeCurve={selection.fadeCurve}
				onFade={(edge, sec) => selection.setFade(edge, sec)}
				onCurve={(curve) => selection.setFadeCurve(curve)}
			/>
			<RepeatButton clipIds={selectedClipIds} />
		</div>
	{/if}
{/snippet}

<style>
	.audio-tl {
		display: contents;
	}

	/* Mint: sound, set apart from the layers' blue and the effects' violet. */
	.audio-row {
		--clip-accent: var(--live);
		--clip-accent-dim: var(--live-dim);
		--clip-bg: #173029;
		--clip-fg: var(--live);
	}

	/* A song is being dragged over this row's empty space and a clip would be added. */
	.tl-row.drop-target .lane-track {
		border-color: var(--live);
		box-shadow: inset 0 0 0 1px var(--live);
	}

	/* The clip a drop would add, at the span it would get. */
	.clip.ghost {
		border-style: dashed;
		border-color: var(--mosh);
		background: rgba(0, 0, 0, 0.35);
		pointer-events: none;
	}

	.clip.take {
		border-color: var(--rec);
		background: color-mix(in srgb, var(--rec) 22%, transparent);
		pointer-events: none;
	}

	.lane-record:hover:not(:disabled) {
		color: var(--text);
	}

	.lane-record:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.lane-record.on {
		color: var(--rec);
		animation: record-pulse 1s ease-in-out infinite;
	}

	@keyframes record-pulse {
		50% {
			opacity: 0.45;
		}
	}

	.clip.drop-target {
		border-color: var(--mosh);
		box-shadow: inset 0 0 0 1px var(--mosh);
	}

	.clip.orphan {
		border-style: dashed;
		opacity: 0.6;
	}

	/* Violet, as the effects it drives. */
	.tl-tool-btn.drives.active {
		border-color: var(--mosh-dim);
		color: var(--mosh);
	}

	.audio-bar {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		justify-content: safe center;
		gap: 0.35rem;
		padding: 0 0.25rem;
	}

	.audio-title {
		font-size: 0.68rem;
		font-weight: 600;
		color: var(--live);
		white-space: nowrap;
	}
</style>

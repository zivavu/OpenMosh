<script lang="ts">
	import LoadFailed from "../ui/LoadFailed.svelte";
	import { ArrowUpDown, SlidersHorizontal, X } from "lucide-svelte";
	import {
		autoOnSlideshow,
		clipSourceId,
		DEFAULT_MEDIA_STYLE,
		DEFAULT_SOURCE_EDIT,
		hasAnimation,
		isFullCrop,
		MEDIA_FIT_OPTIONS,
		mediaClipSpeed,
		sourceSpan,
		sourceSpeed,
		SPEED_MAX,
		SPEED_MIN,
		type MediaClip,
		type MediaLane,
		type MediaStyle,
		type SourceEdit,
	} from "../../media";
	import type { SequenceSource } from "../../editor/sequence-sources.svelte";
	import type { SpectrumData } from "../../types";
	import type { FreqBand } from "../../effects";
	import type { AudioResponse } from "../../audio/auto-range";
	import {
		DEFAULT_LANE_AUDIO,
		MAX_GAIN,
		type LaneAudio,
	} from "../../mix/types";
	import Checkbox from "../ui/Checkbox.svelte";
	import RangeSlider from "../ui/RangeSlider.svelte";
	import {
		degrees,
		hundredths,
		percent,
		seconds,
		speedFactor,
	} from "../../value-field";
	import ClipChainSection from "../timeline/ClipChainSection.svelte";
	import KeyDiamond from "../ui/KeyDiamond.svelte";
	import { keyState, type KeyState } from "../../key-state";
	import { snapToKeyGrid } from "../../timeline/key-grid.svelte";
	import DualRangeSlider from "../ui/DualRangeSlider.svelte";
	import { groupColor } from "../../timeline/key-rows";
	import { keyNear } from "../../keyframes";
	import type { KeyLink } from "../../key-groups";
	import { adjacentKeyTime } from "../../effects/param-keys";
	import { focusKey } from "../../timeline/key-focus.svelte";
	import { laneGroupRowId, laneRowId } from "../../timeline/key-rows";
	import {
		groupPlacement,
		hasLaneKeys,
		isPlacementKey,
		isPlacementKeyed,
		movesAnimated,
		setLaneStyleMoved,
		laneGroupNames,
		PLACEMENT_RANGES,
		setPlacementGroupRange,
		ungroupPlacement,
		laneKeyAt,
		laneStyleAt,
		setLaneStyleAt,
		toggleLaneKey,
		type PlacementKey,
	} from "../../media/lane-keys";

	const PLACEMENT_KEY_HINT =
		"Animate this on the whole layer, whichever clip is playing. A key goes here with the value it has now; move the playhead and the value to add more. Hold it while the song plays to record your moves.";
	import ClipPanel from "../timeline/ClipPanel.svelte";
	import FadeRows from "../timeline/FadeRows.svelte";
	import type { FadeCurve } from "../../timeline/fade-curve";
	import TransitionRows from "./TransitionRows.svelte";
	import LayerCompositeRows from "../timeline/LayerCompositeRows.svelte";
	import { lazy } from "../../lazy";
	import { onDestroy, setContext } from "svelte";
	import { MASK_LANE_CONTEXT } from "../../effects/mask-paint.svelte";
	import { withGeneratorEffect } from "../../generators/live";

	// Same chunk the source rail opens; only fetched when an edit starts.
	const loadSourceEditor = lazy(() => import("../editor/SourceEditor.svelte"));

	interface Props {
		lane: MediaLane | null;
		clip: MediaClip | null;
		sources?: SequenceSource[];
		onLaneChange: (lane: MediaLane) => void;
		onClipChange: (clip: MediaClip) => void;
		onBeforeEdit?: (coalesceKey?: string) => void;
		/** Deselects the clip, which puts the image effects back in the sidebar. */
		onClose?: () => void;
		hasTrack?: boolean;
		beatSync?: boolean;
		spectrumData?: SpectrumData | null;
		response?: AudioResponse;
		/** Per-source edits, keyed by source id. Sparse: only edited media. */
		edits?: Record<string, SourceEdit>;
		onEditChange?: (sourceId: string, edit: SourceEdit) => void;
		/** Fired as the media edit modal opens and closes. The editor stops playback
		 * while it is up. */
		onEditingChange?: (open: boolean) => void;
		/** Which half to show: the clip's controls, or the lane's effect chain. */
		section?: "clip" | "chain";
		/** Whether chain edits also reach the rest of a multi-selection. */
		chainNote?: string | null;
		/** Whether placement and clip edits also reach the rest of a multi-selection. */
		selectionNote?: string | null;
		/** "All links" in the chain, for the rest of a multi-selection to follow. */
		onAllBands?: (band: FreqBand) => void;
		/** False once the clip's video is known to have no sound. */
		sourceHasAudio?: boolean;
		/** Move the clip's sound onto an audio lane of its own. */
		onDetachAudio?: () => void;
		/** Bring the sound back from the audio lanes into the clip. */
		onAttachAudio?: () => void;
		/** Freeze a slideshow source again from the slideshow as it is now. */
		onRefreshSlideshow?: (sourceId: string) => void;
		/** Read the single edit this clip came from again. */
		onRefreshSingle?: (sessionKey: string) => void;
		/** The playhead, which keys land at. */
		time?: number | null;
		onSeek?: (time: number) => void;
		/** The song is playing: a keyed value held now records a pass. */
		playing?: boolean;
		/** A keyed placement held through playback; false when it isn't one. */
		onPlacementTake?: (laneId: string, style: MediaStyle) => boolean;
		/** A pass is recording this lane's placement. */
		recording?: boolean;
	}

	let {
		lane,
		clip,
		sources = [],
		onLaneChange,
		onClipChange,
		onBeforeEdit,
		onClose,
		hasTrack = false,
		beatSync = false,
		spectrumData = null,
		response = undefined,
		edits = {},
		onEditChange,
		onEditingChange,
		section = "clip",
		chainNote = null,
		selectionNote = null,
		onAllBands,
		sourceHasAudio = true,
		onDetachAudio,
		onAttachAudio,
		onRefreshSlideshow,
		onRefreshSingle,
		time = null,
		onSeek,
		playing = false,
		onPlacementTake,
		recording = false,
	}: Props = $props();

	// This chain runs on the lane's media, so a Mask paints over its box.
	setContext(MASK_LANE_CONTEXT, () => lane?.id ?? null);

	let laneAudio = $derived(lane?.audio ?? DEFAULT_LANE_AUDIO);

	function setLaneAudio<K extends keyof LaneAudio>(
		key: K,
		value: LaneAudio[K],
		coalesceKey?: string,
	) {
		if (!lane) return;
		onBeforeEdit?.(coalesceKey);
		onLaneChange({ ...lane, audio: { ...laneAudio, [key]: value } });
	}

	function setClipGain(v: number) {
		if (!clip) return;
		onBeforeEdit?.(`mc-gain-${clip.id}`);
		onClipChange({ ...clip, gain: v === 1 ? undefined : v });
	}

	let editingSource = $state(false);

	// Report the modal's state up, so the editor can stop the preview behind it.
	$effect(() => onEditingChange?.(editingSource));
	onDestroy(() => onEditingChange?.(false));

	/** Whether the media this clip draws is not what its file holds. */
	let sourceEdited = $derived.by(() => {
		const e = source ? edits[source.id] : undefined;
		return (
			!!e &&
			(e.chromaKey.enabled ||
				!!e.still?.enabled ||
				!isFullCrop(e.crop) ||
				!!e.mask ||
				!!e.span ||
				hasAnimation(e))
		);
	});

	let source = $derived(
		lane ? sources.find((s) => s.id === clipSourceId(lane, clip)) : undefined,
	);
	let laneSource = $derived(sources.find((s) => s.id === lane?.sourceId));

	/** The clip as its chain shows: a live generator's settings up front. */
	let chainClip = $derived.by(() => {
		if (!clip) return null;
		const effects = withGeneratorEffect(clip.effects, source?.live, clip.id);
		return effects === clip.effects ? clip : { ...clip, effects };
	});

	let hasTime = $derived(time !== null);
	let hasKeys = $derived(lane ? hasLaneKeys(lane) : false);

	/** The placement as the playhead sees it, keys sampled. */
	let shown = $derived(
		lane
			? hasKeys
				? laneStyleAt(lane, time)
				: lane.style
			: DEFAULT_MEDIA_STYLE,
	);

	function setStyle<K extends keyof MediaStyle>(
		key: K,
		value: MediaStyle[K],
		coalesceKey?: string,
	) {
		if (!lane) return;
		const next = { ...shown, [key]: value };
		if (onPlacementTake?.(lane.id, next)) return;
		onBeforeEdit?.(coalesceKey);
		if (time === null || !movesAnimated(lane, next, time)) {
			onLaneChange(setLaneStyleAt(lane, next, time));
			return;
		}
		onLaneChange(setLaneStyleMoved(lane, next, time, keyAt!));
		followKey(isPlacementKey(key) ? key : null);
	}

	/** Where a placement key set now lands: the playhead, or the grid line nearest it. */
	let keyAt = $derived(time === null ? null : snapToKeyGrid(time));

	function keyRowOf(key: PlacementKey): string {
		const link = lane?.keyLinks?.[key];
		return link ? laneGroupRowId(link.group) : laneRowId(key);
	}

	/** A key that landed off the playhead brings it along, so the panel reads it,
	 * and gets selected on the timeline, so it's clear which key moved. */
	function followKey(key: PlacementKey | null) {
		if (keyAt === null) return;
		if (keyAt !== time && !playing) onSeek?.(keyAt);
		if (lane && key) focusKey(lane.id, keyRowOf(key), keyAt);
	}

	function toggleKey(key: PlacementKey, clear: boolean) {
		if (!lane || time === null || keyAt === null) return;
		onBeforeEdit?.();
		onLaneChange(toggleLaneKey(lane, key, clear ? time : keyAt, clear));
		if (!clear) followKey(key);
	}

	function groupKey(key: PlacementKey, group: string | null | "leave") {
		if (!lane || time === null) return;
		onBeforeEdit?.();
		onLaneChange(
			group === "leave"
				? ungroupPlacement(lane, key)
				: groupPlacement(lane, key, group, keyAt ?? time),
		);
	}

	function setGroupRange(
		key: PlacementKey,
		range: Partial<Pick<KeyLink, "min" | "max" | "inverted">>,
	) {
		if (!lane) return;
		onBeforeEdit?.(`group-range:${lane.id}:${key}`);
		onLaneChange(setPlacementGroupRange(lane, key, range));
	}

	function placementGroupMenu(
		key: PlacementKey,
		current: string | undefined,
	): { label: string; onSelect: () => void }[] {
		if (!lane || !hasTime) return [];
		if (current)
			return [
				{
					label: `Leave group ${current}`,
					onSelect: () => groupKey(key, "leave"),
				},
			];
		return [
			{ label: "New group", onSelect: () => groupKey(key, null) },
			...laneGroupNames(lane).map((g) => ({
				label: `Add to group ${g}`,
				onSelect: () => groupKey(key, g),
			})),
		];
	}

	const GROUP_UPRIGHT_HINT =
		"When the group is high, this sits at the top of its range";
	const GROUP_INVERTED_HINT =
		"Inverted: when the group is high, this sits at the bottom of its range";
	const GROUP_LEAVE_HINT =
		"Leave the group and keep the motion as keys of its own";

	function rowKeyState(key: PlacementKey): KeyState | undefined {
		if (!lane || !hasTime) return undefined;
		const link = lane.keyLinks?.[key];
		const keyed = isPlacementKeyed(lane, key) || !!link;
		return keyState({
			keyed,
			here: !keyed
				? false
				: link
					? !!keyNear(link.keys, time!)
					: !!laneKeyAt(lane, key, time!),
			grouped: !!link,
			recording,
		});
	}

	function rowGroupColor(key: PlacementKey): string | undefined {
		const link = lane?.keyLinks?.[key];
		return link ? groupColor(link.group) : undefined;
	}

	/** The playhead's way to the lane's next key on `key`, or null with none that way. */
	function stepTo(key: PlacementKey, direction: -1 | 1): (() => void) | null {
		if (!lane || !hasTime || !onSeek) return null;
		const link = lane.keyLinks?.[key];
		const keys = link?.keys ?? lane.keys?.[key];
		if (!keys?.length) return null;
		const t = adjacentKeyTime(keys, time!, direction);
		if (t === null) return null;
		const { id } = lane;
		return () => {
			onSeek(t);
			focusKey(id, keyRowOf(key), t);
		};
	}

	function resetStyle(e: MouseEvent, key: keyof MediaStyle) {
		const t = e.target as HTMLElement | null;
		if (t?.closest('input[type="text"], textarea')) return;
		setStyle(key, DEFAULT_MEDIA_STYLE[key]);
	}

	/** Point this clip at its own media. The empty value hands it back to the lane,
	 * so a clip that never chose keeps following the lane's picker. */
	function setClipSource(id: string) {
		if (!clip || !lane) return;
		onBeforeEdit?.();
		const shown = sources.find((s) => s.id === (id || lane.sourceId));
		onClipChange(
			autoOnSlideshow(
				{ ...clip, sourceId: id && id !== lane.sourceId ? id : undefined },
				shown?.kind === "cuts",
			),
		);
	}

	/** Zero means no ramp at all, which the clip carries as an absent field. */
	function setFade(edge: "fadeInSec" | "fadeOutSec", sec: number) {
		if (!clip) return;
		onBeforeEdit?.(`mc-${edge}-${clip.id}`);
		onClipChange({ ...clip, [edge]: sec > 0 ? sec : undefined });
	}

	function setFadeCurve(curve: FadeCurve) {
		if (!clip) return;
		onBeforeEdit?.();
		onClipChange({
			...clip,
			fadeCurve: curve === "linear" ? undefined : curve,
		});
	}

	/** Whether a clip on the lane ends right where this one starts. */
	let followsClip = $derived(
		!!clip &&
			!!lane?.clips.some(
				(c) => c.id !== clip.id && Math.abs(c.end - clip.start) < 1e-3,
			),
	);

	function editTransition(
		edit: (t: MediaClip["transition"]) => MediaClip["transition"],
	) {
		if (!clip) return;
		onBeforeEdit?.();
		onClipChange({ ...clip, transition: edit(clip.transition) });
	}

	function setAnimation(index: number) {
		if (!clip) return;
		onBeforeEdit?.();
		onClipChange({ ...clip, animation: index > 0 ? index : undefined });
	}

	/** Seconds the clip's chosen animation loops over; 0 for a still model. */
	let animationLength = $derived(
		source?.animations?.[clip?.animation ?? 0]?.duration ??
			source?.animations?.[0]?.duration ??
			0,
	);

	function setBounce(on: boolean) {
		if (!clip) return;
		onBeforeEdit?.();
		onClipChange({ ...clip, bounce: on || undefined, bounceBack: undefined });
	}

	function setSourceStart(v: number) {
		if (!clip) return;
		onBeforeEdit?.(`media-in-${clip.id}`);
		onClipChange({ ...clip, sourceStart: v });
	}

	// A model's rate is the clip's own; a video's is its source edit, as in the dialog.
	let speed = $derived(
		source?.kind === "video"
			? sourceSpeed(edits[source.id])
			: clip
				? mediaClipSpeed(clip)
				: 1,
	);

	/** Log₂ track, as the media edit dialog's, with 1× snapped to. */
	function setSpeedFromTrack(v: number) {
		if (!clip) return;
		const next = Math.abs(v) < 0.08 ? 1 : 2 ** v;
		if (source?.kind === "video") {
			const { speed: _, ...rest } = edits[source.id] ?? DEFAULT_SOURCE_EDIT;
			onEditChange?.(source.id, next === 1 ? rest : { ...rest, speed: next });
			return;
		}
		onBeforeEdit?.(`media-speed-${clip.id}`);
		onClipChange({ ...clip, speed: next === 1 ? undefined : next });
	}
</script>

{#snippet speedRow(title: string)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="row" {title} ondblclick={() => setSpeedFromTrack(0)}>
		<label for="mc-speed">Speed</label>
		<RangeSlider
			id="mc-speed"
			value={Math.log2(speed)}
			min={Math.log2(SPEED_MIN)}
			max={Math.log2(SPEED_MAX)}
			step={0.05}
			oninput={setSpeedFromTrack}
			display={speedFactor}
		/>
		<span class="val">
			{speed >= 1 ? speed.toFixed(1) : speed.toFixed(2)}×
		</span>
	</div>
{/snippet}

{#snippet keyDiamond(key: PlacementKey, label: string)}
	{#if lane && hasTime}
		{@const link = lane.keyLinks?.[key]}
		{@const keyed = isPlacementKeyed(lane, key) || !!link}
		<KeyDiamond
			{label}
			{keyed}
			here={!keyed
				? false
				: link
					? !!keyNear(link.keys, keyAt ?? time!)
					: !!laneKeyAt(lane, key, keyAt ?? time!)}
			startHint={PLACEMENT_KEY_HINT}
			onToggle={(clear) => toggleKey(key, clear)}
			prev={keyed ? stepTo(key, -1) : null}
			next={keyed ? stepTo(key, 1) : null}
			group={link ? { name: link.group, color: groupColor(link.group) } : null}
			menu={placementGroupMenu(key, link?.group)}
		/>
	{/if}
{/snippet}

{#snippet groupRange(key: PlacementKey)}
	{@const link = lane?.keyLinks?.[key]}
	{#if lane && link}
		{@const range = PLACEMENT_RANGES[key]}
		<div class="row group-range">
			<span class="group-label" style="--group: {groupColor(link.group)}">
				Group {link.group} →
			</span>
			<DualRangeSlider
				min={range.min}
				max={range.max}
				step={range.step}
				valueLow={link.min}
				valueHigh={link.max}
				onChangeLow={(v) => setGroupRange(key, { min: v })}
				onChangeHigh={(v) => setGroupRange(key, { max: v })}
				formatValue={(v) => parseFloat(v.toString()).toFixed(2)}
			/>
			<button
				type="button"
				class="group-btn"
				class:on={link.inverted}
				title={link.inverted ? GROUP_INVERTED_HINT : GROUP_UPRIGHT_HINT}
				onclick={() => setGroupRange(key, { inverted: !link.inverted })}
			>
				<ArrowUpDown size={12} />
			</button>
			<button
				type="button"
				class="group-btn"
				title={GROUP_LEAVE_HINT}
				onclick={() => groupKey(key, "leave")}
			>
				<X size={12} />
			</button>
		</div>
	{/if}
{/snippet}

<ClipPanel
	open={!!clip && !!lane}
	emptyText="Select a media clip to edit it."
	{section}
	title={lane?.name ?? ""}
	subtitle={source?.name}
	{onClose}
	closeLabel="Close media clip"
>
	{#snippet controls()}
		{#if clip && lane}
			{#if selectionNote}
				<p class="hint">{selectionNote}</p>
			{/if}
			{#if sources.length > 0}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="What this clip shows. Every clip on the lane shares its placement and effects, so cutting the lane up is how one lane plays several images."
				>
					<label for="mc-source">Media</label>
					<select
						id="mc-source"
						value={clip.sourceId ?? ""}
						onchange={(e) =>
							setClipSource((e.currentTarget as HTMLSelectElement).value)}
					>
						<option value="">
							Lane default{laneSource ? ` — ${laneSource.name}` : ""}
						</option>
						{#each sources as s (s.id)}
							<option value={s.id}>{s.name}</option>
						{/each}
					</select>
					{#if source && onEditChange && (source.kind === "image" || source.kind === "video")}
						<!-- The other way in is a small button on a rail thumb, nowhere near this decision. -->
						<button
							class="src-edit"
							class:on={sourceEdited}
							onclick={() => (editingSource = true)}
							title="Edit “{source.name}” — crop it, erase parts, remove its background. Applies everywhere this media is used."
							aria-label="Edit {source.name}"
						>
							<SlidersHorizontal size={11} />
						</button>
					{/if}
				</div>
			{/if}

			{#if source?.kind === "cuts" && onRefreshSlideshow}
				<div class="row">
					<span class="label-spacer"></span>
					<button
						class="detach"
						title="Brings in the changes made to the slideshow since you added it. Clips keep their place and effects."
						onclick={() => onRefreshSlideshow(source.id)}
					>
						Update from slideshow
					</button>
				</div>
			{/if}

			{#if clip.single && onRefreshSingle}
				{@const link = clip.single}
				<div class="row">
					<span class="label-spacer"></span>
					<button
						class="detach"
						title="Brings in what changed in “{link.name}” since you added it, its effects and media. Clips keep their place and any effects you locked."
						onclick={() => onRefreshSingle(link.sessionKey)}
					>
						Update from single edit
					</button>
				</div>
			{/if}

			{#if source?.kind === "cuts" && source.cutList?.frame}
				{@const frame = source.cutList.frame}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="Draws each slide in the slideshow's frame, fitted the way the slideshow fits it. Off, every slide keeps its own shape. Double-click to reset."
					ondblclick={(e) => resetStyle(e, "slideFrame")}
				>
					<label for="mc-slide-frame">Slideshow frame</label>
					<Checkbox
						id="mc-slide-frame"
						checked={lane.style.slideFrame}
						onchange={(e) =>
							setStyle(
								"slideFrame",
								(e.currentTarget as HTMLInputElement).checked,
							)}
					/>
					<span class="frame-size">
						{frame.width}×{frame.height}, {frame.fit}
					</span>
				</div>
			{/if}

			{#if !source}
				<p class="warn">
					This clip has nothing to draw — pick media above, or drag a thumb from
					the media rail onto it.
				</p>
			{/if}

			{#if source?.kind === "model" && source.animations && source.animations.length > 1}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="Which of the model's animations this clip plays"
				>
					<label for="mc-animation">Animation</label>
					<select
						id="mc-animation"
						value={clip.animation ?? 0}
						onchange={(e) =>
							setAnimation(
								Number((e.currentTarget as HTMLSelectElement).value),
							)}
					>
						{#each source.animations as a, i (i)}
							<option value={i}>{a.name} ({a.duration.toFixed(1)}s)</option>
						{/each}
					</select>
				</div>
			{/if}

			{#if source?.kind === "model" && animationLength}
				{const length = animationLength}
				<!-- The animation loops, so a split clip's in-point past the end wraps back. -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="Where in the model's animation this clip starts"
				>
					<label for="mc-in">Start at</label>
					<RangeSlider
						id="mc-in"
						value={clip.sourceStart % length}
						min={0}
						max={length}
						step={0.05}
						oninput={setSourceStart}
						display={seconds}
					/>
					<span class="val">{(clip.sourceStart % length).toFixed(1)}s</span>
				</div>
				{@render speedRow(
					"How fast the model's animation plays. Double-click to reset.",
				)}
			{/if}

			{#if source?.kind === "model"}
				<p class="hint">
					Add a 3D Transform to this clip's effects to turn the model around in
					3D.
				</p>
			{/if}

			{#if source?.kind === "video" && source.duration > 0}
				{const span = $derived(sourceSpan(edits[source.id], source.duration))}
				<!-- Bounded by the trim: an in-point before it starts at the trim's start anyway. -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="row" title="Where in the video this clip starts">
					<label for="mc-in">Start at</label>
					<RangeSlider
						id="mc-in"
						value={Math.min(Math.max(clip.sourceStart, span.start), span.end)}
						min={span.start}
						max={span.end}
						step={0.05}
						oninput={setSourceStart}
						display={seconds}
					/>
					<span class="val">{clip.sourceStart.toFixed(1)}s</span>
				</div>
				{#if onEditChange}
					{@render speedRow(
						`How fast “${source.name}” plays, everywhere it's used. It's the same speed as in its edit dialog. Double-click to reset.`,
					)}
				{/if}
				<div
					class="row"
					title="Play the video to its end, then backward to the start, and on again, instead of jumping back to the beginning"
				>
					<label for="mc-bounce">Bounce</label>
					<Checkbox
						id="mc-bounce"
						checked={!!clip.bounce}
						onchange={(e) =>
							setBounce((e.currentTarget as HTMLInputElement).checked)}
					/>
				</div>
			{/if}

			<FadeRows
				{clip}
				noun="this media"
				idPrefix="mc"
				onFade={setFade}
				onCurve={setFadeCurve}
			/>

			<TransitionRows
				transitions={[clip.transition]}
				follows={followsClip}
				idPrefix="mc"
				onChange={editTransition}
			/>

			{#if source?.kind === "video"}
				{#if !sourceHasAudio}
					<p class="hint">This video has no sound.</p>
				{:else if clip.audioDetached}
					<p class="hint">
						This clip's sound was moved to an audio lane, where it plays on its
						own.
					</p>
					{#if onAttachAudio}
						<div class="row">
							<span class="label-spacer"></span>
							<button
								class="detach"
								title="Put the sound back in this clip so it moves with the picture again. This removes its clip from the audio lane."
								onclick={onAttachAudio}
							>
								Attach sound
							</button>
						</div>
					{/if}
				{:else}
					<div class="row" title="Play this lane's video sound">
						<label for="mc-sound">Sound</label>
						<Checkbox
							id="mc-sound"
							checked={!laneAudio.muted}
							onchange={(e) =>
								setLaneAudio(
									"muted",
									!(e.currentTarget as HTMLInputElement).checked,
								)}
						/>
						<span class="val">{laneAudio.muted ? "muted" : "on"}</span>
					</div>
					{#if !laneAudio.muted}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="row"
							title="How loud this clip plays. Double-click to reset."
							ondblclick={() => setClipGain(1)}
						>
							<label for="mc-gain">Clip volume</label>
							<RangeSlider
								id="mc-gain"
								value={clip.gain ?? 1}
								min={0}
								max={MAX_GAIN}
								step={0.01}
								oninput={setClipGain}
								display={percent}
							/>
							<span class="val">{Math.round((clip.gain ?? 1) * 100)}%</span>
						</div>
						<div
							class="row"
							title="Let this lane's sound drive the audio links, so effects react to it"
						>
							<label for="mc-drives">Drives FX</label>
							<Checkbox
								id="mc-drives"
								checked={laneAudio.drives}
								onchange={(e) =>
									setLaneAudio(
										"drives",
										(e.currentTarget as HTMLInputElement).checked,
									)}
							/>
						</div>
					{/if}
					{#if onDetachAudio}
						<div class="row">
							<span class="label-spacer"></span>
							<button
								class="detach"
								title="Move this clip's sound onto an audio lane, so it can be trimmed and moved apart from the picture"
								onclick={onDetachAudio}
							>
								Detach sound
							</button>
						</div>
					{/if}
				{/if}
			{/if}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="How the media fills the frame. Contain keeps all of it in frame, cover fills the frame and crops what hangs over, stretch bends it to the frame's shape. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "fit")}
			>
				<label for="mc-fit">Fit</label>
				<select
					id="mc-fit"
					value={lane.style.fit}
					onchange={(e) =>
						setStyle(
							"fit",
							(e.currentTarget as HTMLSelectElement).value as MediaStyle["fit"],
						)}
				>
					{#each MEDIA_FIT_OPTIONS as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				data-key-state={rowKeyState("scale")}
				style:--group={rowGroupColor("scale")}
				title="Size of the media on top of whatever the fit gave it. 100% is the fitted size. Dragging a corner handle on the preview moves this. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "scale")}
			>
				<label for="mc-scale">Scale</label>
				<RangeSlider
					id="mc-scale"
					value={shown.scale}
					min={0.05}
					max={3}
					step={0.01}
					oninput={(v) => setStyle("scale", v, `mc-scale-${lane.id}`)}
					display={percent}
				/>
				<span class="val">{Math.round(shown.scale * 100)}%</span>
				{@render keyDiamond("scale", "Scale")}
			</div>
			{@render groupRange("scale")}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				data-key-state={rowKeyState("scaleX")}
				style:--group={rowGroupColor("scaleX")}
				title="Stretch across, on top of the scale. Below 0% mirrors it. Dragging a side handle on the preview moves this; drag it past the far side to flip. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "scaleX")}
			>
				<label for="mc-scale-x">Scale X</label>
				<RangeSlider
					id="mc-scale-x"
					value={shown.scaleX}
					min={-3}
					max={3}
					step={0.01}
					oninput={(v) => setStyle("scaleX", v, `mc-scale-x-${lane.id}`)}
					display={percent}
				/>
				<span class="val">{Math.round(shown.scaleX * 100)}%</span>
				{@render keyDiamond("scaleX", "Scale X")}
			</div>
			{@render groupRange("scaleX")}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				data-key-state={rowKeyState("scaleY")}
				style:--group={rowGroupColor("scaleY")}
				title="Stretch down, on top of the scale. Below 0% mirrors it. Dragging a top or bottom handle on the preview moves this; drag it past the far side to flip. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "scaleY")}
			>
				<label for="mc-scale-y">Scale Y</label>
				<RangeSlider
					id="mc-scale-y"
					value={shown.scaleY}
					min={-3}
					max={3}
					step={0.01}
					oninput={(v) => setStyle("scaleY", v, `mc-scale-y-${lane.id}`)}
					display={percent}
				/>
				<span class="val">{Math.round(shown.scaleY * 100)}%</span>
				{@render keyDiamond("scaleY", "Scale Y")}
			</div>
			{@render groupRange("scaleY")}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Room around the media for its own effects to spread into, as a share of its size on each side. Without it, a blur or a glow stops at the media's edge. 100% gives a margin as big as the media itself. Any bleed adds render time while the layer has effects, and past 50% the media renders softer. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "bleed")}
			>
				<label for="mc-bleed">Bleed</label>
				<RangeSlider
					id="mc-bleed"
					value={lane.style.bleed}
					min={0}
					max={1}
					step={0.01}
					oninput={(v) => setStyle("bleed", v, `mc-bleed-${lane.id}`)}
					display={percent}
				/>
				<span class="val">{Math.round(lane.style.bleed * 100)}%</span>
			</div>

			{#if lane.style.bleed > 0}
				<!-- Only with a margin to fade: at a bleed of 0 there is nothing between the edges. -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="How much of the bleed margin fades out instead of ending in a hard edge. The room the effects spill into still stops somewhere, and a glow cut off there draws the rectangle the bleed was meant to hide. Never eats into the media itself. Double-click to reset."
					ondblclick={(e) => resetStyle(e, "bleedFade")}
				>
					<label for="mc-bleed-fade">Bleed fade</label>
					<RangeSlider
						id="mc-bleed-fade"
						value={lane.style.bleedFade}
						min={0}
						max={1}
						step={0.01}
						oninput={(v) => setStyle("bleedFade", v, `mc-bleedfade-${lane.id}`)}
						display={percent}
					/>
					<span class="val">{Math.round(lane.style.bleedFade * 100)}%</span>
				</div>
			{/if}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				data-key-state={rowKeyState("x")}
				style:--group={rowGroupColor("x")}
				title="Where the media's centre sits across the frame — 0 at the left edge, 100 at the right. Past either takes it off screen. Dragging it on the preview moves this too. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "x")}
			>
				<label for="mc-x">Position X</label>
				<RangeSlider
					id="mc-x"
					value={shown.x}
					min={-0.5}
					max={1.5}
					step={0.005}
					oninput={(v) => setStyle("x", v, `mc-x-${lane.id}`)}
					display={hundredths}
				/>
				<span class="val">{Math.round(shown.x * 100)}</span>
				{@render keyDiamond("x", "X")}
			</div>
			{@render groupRange("x")}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				data-key-state={rowKeyState("y")}
				style:--group={rowGroupColor("y")}
				title="Where the media's centre sits down the frame — 0 at the top edge, 100 at the bottom. Past either takes it off screen. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "y")}
			>
				<label for="mc-y">Position Y</label>
				<RangeSlider
					id="mc-y"
					value={shown.y}
					min={-0.5}
					max={1.5}
					step={0.005}
					oninput={(v) => setStyle("y", v, `mc-y-${lane.id}`)}
					display={hundredths}
				/>
				<span class="val">{Math.round(shown.y * 100)}</span>
				{@render keyDiamond("y", "Y")}
			</div>
			{@render groupRange("y")}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				data-key-state={rowKeyState("rotation")}
				style:--group={rowGroupColor("rotation")}
				title="Turns the media around its own centre, in degrees. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "rotation")}
			>
				<label for="mc-rot">Rotation</label>
				<RangeSlider
					id="mc-rot"
					value={shown.rotation}
					min={-180}
					max={180}
					step={1}
					oninput={(v) => setStyle("rotation", v, `mc-rot-${lane.id}`)}
					display={degrees}
				/>
				<span class="val">{Math.round(shown.rotation)}°</span>
				{@render keyDiamond("rotation", "Rotation")}
			</div>
			{@render groupRange("rotation")}

			<LayerCompositeRows
				style={shown}
				noun="the media"
				idPrefix="mc"
				onStyle={(key, value, coalesceKey) =>
					setStyle(key, value as never, coalesceKey)}
				onReset={resetStyle}
				opacityKeyState={rowKeyState("opacity")}
				opacityGroupColor={rowGroupColor("opacity")}
			>
				{#snippet opacityKey()}
					{@render keyDiamond("opacity", "Opacity")}
				{/snippet}
			</LayerCompositeRows>
			{@render groupRange("opacity")}
		{/if}
	{/snippet}

	{#snippet chain()}
		{#if chainClip}
			<ClipChainSection
				clip={chainClip}
				{onClipChange}
				{onBeforeEdit}
				{hasTrack}
				{beatSync}
				{spectrumData}
				{response}
				hint="this clip's media"
				note={chainNote}
				{onAllBands}
				{time}
				{onSeek}
				{playing}
			/>
		{/if}
	{/snippet}
</ClipPanel>

{#if editingSource && source && onEditChange}
	{#await loadSourceEditor() then SourceEditor}
		<SourceEditor
			{source}
			edit={edits[source.id] ?? DEFAULT_SOURCE_EDIT}
			onChange={(edit) => onEditChange(source!.id, edit)}
			onClose={() => (editingSource = false)}
		/>
	{:catch}
		<LoadFailed onclose={() => (editingSource = false)} />
	{/await}
{/if}

<style>
	/* Lines the button up with the controls, under the labels' column. */
	.label-spacer {
		flex-shrink: 0;
		min-width: 84px;
	}

	.detach {
		flex: 1;
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-1);
		background: var(--ink);
		color: var(--text-2);
		font-size: 0.7rem;
		cursor: pointer;
	}

	.frame-size {
		color: var(--text-3);
		font-size: 0.7rem;
	}

	.detach:hover {
		color: var(--text);
		border-color: var(--live);
	}

	/* Lit when the media carries an edit, the way the rail's own button is. */
	.src-edit {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 1.5rem;
		height: 1.5rem;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-1);
		background: var(--ink);
		color: var(--text-3);
		cursor: pointer;
	}

	.src-edit:hover {
		color: var(--text);
	}

	.src-edit.on {
		border-color: var(--live);
		color: var(--live);
	}

	.group-range {
		padding-left: 0.75rem;
	}

	.group-label {
		-webkit-user-select: none;
		user-select: none;
		flex-shrink: 0;
		font-family: var(--font-mono);
		font-size: 0.6rem;
		letter-spacing: 0.04em;
		color: var(--group);
	}

	.group-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.15rem;
		background: none;
		border: none;
		border-radius: var(--r-1);
		color: var(--text-3);
		cursor: pointer;
	}

	.group-btn:hover,
	.group-btn.on {
		color: var(--text);
	}
</style>

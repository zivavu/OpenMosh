<script lang="ts">
	import BpmControl from "../ui/BpmControl.svelte";
	import Checkbox from "../ui/Checkbox.svelte";
	import RangeSlider from "../ui/RangeSlider.svelte";
	import { percent } from "../../value-field";
	import type { BeatSubdivision, SlideshowConfig } from "../../slideshow/types";
	import {
		MOSH_STYLE_HINT,
		MOSH_STYLES,
		type MoshStyle,
	} from "../../editor/mosh";

	interface Props {
		config: SlideshowConfig;
		bpmDetecting: boolean;
		hasTrack?: boolean;
		onDetectBpm: () => void;
		onConfigChange: (config: SlideshowConfig) => void;
		/** Playhead time in seconds; beat division row shows the segment at this time. */
		trackCurrentTime?: number;
		/** Where the playing song is, or null while it's stopped. */
		songTime?: () => number | null;
	}

	let {
		config,
		bpmDetecting,
		hasTrack = false,
		onDetectBpm,
		onConfigChange,
		trackCurrentTime = 0,
		songTime,
	}: Props = $props();

	// The segment under the playhead: the last one starting at or before it.
	let currentSegment = $derived.by(() => {
		const sorted = [...config.segments].sort(
			(a, b) => a.startTime - b.startTime,
		);
		const started = sorted.filter((s) => s.startTime <= trackCurrentTime);
		return started.at(-1) ?? sorted[0] ?? null;
	});

	function set<K extends keyof SlideshowConfig>(
		key: K,
		value: SlideshowConfig[K],
	) {
		onConfigChange({ ...config, [key]: value });
	}
</script>

<div class="config-panel">
	<h3 class="panel-title">Timing</h3>

	<BpmControl
		id="ss-bpm"
		bpm={config.bpm}
		onBpmChange={(v) => set("bpm", v)}
		beatOffset={config.beatOffset}
		onBeatOffsetChange={(v) => set("beatOffset", v)}
		songTime={hasTrack ? songTime : undefined}
		{bpmDetecting}
		{hasTrack}
		{onDetectBpm}
	/>

	<div class="config-row">
		<label for="ss-subdiv">Beat division</label>
		<select
			id="ss-subdiv"
			value={currentSegment ? currentSegment.subdivision : config.subdivision}
			onchange={(e) => {
				const val = +(e.currentTarget as HTMLSelectElement)
					.value as BeatSubdivision;
				if (currentSegment) {
					onConfigChange({
						...config,
						segments: config.segments.map((s) =>
							s.id === currentSegment!.id ? { ...s, subdivision: val } : s,
						),
					});
				} else {
					set("subdivision", val);
				}
			}}
		>
			<option value={0.03125}>1/32 beat</option>
			<option value={0.0625}>1/16 beat</option>
			<option value={0.125}>1/8 beat</option>
			<option value={0.25}>1/4 beat</option>
			<option value={0.5}>1/2 beat</option>
			<option value={1}>Every beat</option>
			<option value={2}>Every 2 beats</option>
			<option value={4}>Every 4 beats</option>
			<option value={0}>Stop</option>
		</select>
	</div>

	<h3 class="panel-title section-title">Mosh</h3>

	<div class="config-row">
		<label for="ss-mode">Mosh mode</label>
		<select
			id="ss-mode"
			value={config.moshMode}
			onchange={(e) =>
				set(
					"moshMode",
					(e.currentTarget as HTMLSelectElement)
						.value as SlideshowConfig["moshMode"],
				)}
		>
			<option value="random">Random</option>
			<option value="consistent">Consistent</option>
			<option value="smooth">Smooth</option>
		</select>
	</div>

	<div class="config-row" title={MOSH_STYLE_HINT}>
		<label for="ss-style">Style</label>
		<select
			id="ss-style"
			value={config.moshStyle}
			onchange={(e) =>
				set(
					"moshStyle",
					(e.currentTarget as HTMLSelectElement).value as MoshStyle,
				)}
		>
			{#each MOSH_STYLES as style (style.id)}
				<option value={style.id} title={style.title}>{style.label}</option>
			{/each}
		</select>
	</div>

	{#if config.moshMode === "random" || config.moshMode === "smooth"}
		<div class="config-row">
			<label for="ss-mosh-min">Min effects</label>
			<RangeSlider
				id="ss-mosh-min"
				value={config.moshMin}
				min={1}
				max={20}
				step={1}
				oninput={(v) => {
					set("moshMin", v);
					if (config.moshMax < v) set("moshMax", v);
				}}
			/>
			<span class="val">{config.moshMin}</span>
		</div>
		<div class="config-row">
			<label for="ss-mosh-max">Max effects</label>
			<RangeSlider
				id="ss-mosh-max"
				value={config.moshMax}
				min={1}
				max={20}
				step={1}
				oninput={(v) => {
					set("moshMax", v);
					if (config.moshMin > v) set("moshMin", v);
				}}
			/>
			<span class="val">{config.moshMax}</span>
		</div>
	{/if}

	{#if config.moshMode === "smooth"}
		<div class="config-row">
			<label for="ss-smooth-speed">Change rate</label>
			<RangeSlider
				id="ss-smooth-speed"
				value={config.smoothSpeed ?? 1}
				min={1}
				max={5}
				step={1}
				oninput={(v) => set("smoothSpeed", v)}
			/>
			<span class="val">{config.smoothSpeed ?? 1}</span>
		</div>
	{/if}

	{#if hasTrack && (config.moshMode === "random" || config.moshMode === "smooth")}
		<div class="config-row">
			<label for="ss-audio-link">Random audio links</label>
			<Checkbox
				id="ss-audio-link"
				checked={config.moshAudioLink}
				onchange={(e) =>
					set("moshAudioLink", (e.currentTarget as HTMLInputElement).checked)}
			/>
		</div>

		{#if config.moshAudioLink}
			<div class="config-row">
				<label for="ss-audio-link-strength">Link strength</label>
				<RangeSlider
					id="ss-audio-link-strength"
					value={config.moshAudioLinkStrength}
					min={0}
					max={1}
					step={0.05}
					oninput={(v) => set("moshAudioLinkStrength", v)}
					display={percent}
				/>
				<span class="val">
					{Math.round(config.moshAudioLinkStrength * 100)}%
				</span>
			</div>
		{/if}
	{/if}
</div>

<style>
	.config-panel {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.75rem;
		border-bottom: 1px solid var(--line);
	}

	.panel-title {
		font-size: 0.7rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		color: var(--text-3);
		text-transform: uppercase;
		margin-bottom: 0.25rem;
	}

	.section-title {
		margin-top: 0.25rem;
		padding-top: 0.75rem;
		border-top: 1px solid var(--line);
	}

	.config-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.78rem;
	}

	.config-row label {
		flex-shrink: 0;
		min-width: 80px;
		color: var(--text-2);
		font-size: 0.75rem;
	}

	.config-row select {
		flex: 1;
		padding-block: 0.2rem;
		padding-left: 0.3rem;
		border-radius: 4px;
		background-color: var(--surface);
		color: var(--text);
		font-size: 0.75rem;
		font-family: inherit;
	}

	.val {
		min-width: 24px;
		text-align: right;
		color: var(--text-3);
		font-size: 0.75rem;
	}
</style>

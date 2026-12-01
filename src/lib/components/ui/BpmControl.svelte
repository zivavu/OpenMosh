<script lang="ts">
	import { onDestroy } from "svelte";
	import NumberField from "./NumberField.svelte";
	import {
		MAX_BPM,
		MIN_BPM,
		TAPS_KEPT,
		nudgedBeatOffset,
		scaledBpm,
		tappedBeatOffset,
		tappedBpm,
	} from "../../audio/tap-tempo";

	interface Props {
		bpm: number;
		onBpmChange: (bpm: number) => void;
		bpmDetecting?: boolean;
		/** Detection needs audio to analyse; without it the button is disabled. */
		hasTrack?: boolean;
		onDetectBpm?: () => void;
		/** Field id, so each host can keep its label association unique. */
		id?: string;
		/** Seconds into the song of its first beat. With it, the beat can be nudged, and
		 * tapping while the song plays sets it too. */
		beatOffset?: number;
		onBeatOffsetChange?: (offset: number) => void;
		/** Where the playing song is, or null while it's stopped. */
		songTime?: () => number | null;
	}

	let {
		bpm,
		onBpmChange,
		bpmDetecting = false,
		hasTrack = false,
		onDetectBpm,
		id = "bpm",
		beatOffset = 0,
		onBeatOffsetChange,
		songTime,
	}: Props = $props();

	const NUDGE_SEC = 0.01;

	let detectHint = $derived(
		bpmDetecting
			? "Listening for the beat"
			: hasTrack && onDetectBpm
				? "Measure the BPM from the music"
				: "Add music to detect its BPM. You can type the BPM or tap it in instead.",
	);

	/** Where the steppers start from when no tempo has been set yet. */
	const DEFAULT_BPM = 120;

	let tapTimes: number[] = $state([]);
	/** The song's time at each tap, while it plays; empty when it doesn't. */
	let tapSongTimes: number[] = [];
	let tapResetTimer: ReturnType<typeof setTimeout> | null = null;
	const TAP_RESET_MS = 2000;

	onDestroy(() => {
		if (tapResetTimer) clearTimeout(tapResetTimer);
	});

	function handleTap() {
		const now = performance.now();
		if (tapResetTimer) clearTimeout(tapResetTimer);
		tapResetTimer = setTimeout(() => {
			tapTimes = [];
			tapSongTimes = [];
		}, TAP_RESET_MS);

		tapTimes = [...tapTimes, now].slice(-TAPS_KEPT);
		const at = songTime?.() ?? null;
		tapSongTimes = at === null ? [] : [...tapSongTimes, at].slice(-TAPS_KEPT);

		const tapped = tappedBpm(tapTimes);
		if (tapped === null) return;
		onBpmChange(tapped);
		if (!onBeatOffsetChange || tapSongTimes.length < 2) return;
		const offset = tappedBeatOffset(tapSongTimes, tapped);
		if (offset !== null) onBeatOffsetChange(offset);
	}
</script>

<div class="config-row">
	<label for={id}>BPM</label>
	<div class="bpm-cluster">
		<NumberField
			{id}
			value={bpm}
			min={MIN_BPM}
			max={MAX_BPM}
			step={1}
			fineStep={0.5}
			emptyValue={DEFAULT_BPM}
			unit="BPM"
			upTitle="Faster (shift for half a beat)"
			downTitle="Slower (shift for half a beat)"
			onChange={onBpmChange}
		/>
		<div class="scale-stack">
			<button
				type="button"
				class="scale-btn"
				disabled={bpm <= 0 || bpm >= MAX_BPM}
				title="Double the BPM, for a detection that counted half the beats"
				onclick={() => onBpmChange(scaledBpm(bpm, 2))}>×2</button
			>
			<button
				type="button"
				class="scale-btn"
				disabled={bpm <= 0 || bpm <= MIN_BPM}
				title="Halve the BPM, for a detection that counted twice the beats"
				onclick={() => onBpmChange(scaledBpm(bpm, 0.5))}>÷2</button
			>
		</div>
	</div>
	<!-- The hint sits on a wrapper: a disabled button doesn't always get the hover. -->
	<span class="detect-wrap" title={detectHint}>
		<button
			type="button"
			class="pill detect-auto"
			class:detecting={bpmDetecting}
			onclick={onDetectBpm}
			disabled={bpmDetecting || !hasTrack || !onDetectBpm}
		>
			{#if bpmDetecting}
				<span class="detect-lamp"></span>
				Detecting
			{:else}
				Detect
			{/if}
		</button>
	</span>
	<button
		type="button"
		class="pill"
		title={onBeatOffsetChange
			? "Tap along to the beat to set the BPM. Tap while the song plays and the beat lines up with your taps too."
			: "Tap along to the beat to set the BPM"}
		onclick={handleTap}
	>
		Tap{tapTimes.length >= 2 ? ` (${tapTimes.length})` : ""}
	</button>
</div>
{#if bpm > 0 && onBeatOffsetChange}
	<div class="config-row">
		<span class="row-label">Beat offset</span>
		<span class="beat-nudge">
			<button
				type="button"
				class="pill"
				title="Move the beat 10 ms earlier"
				aria-label="Move the beat earlier"
				onclick={() =>
					onBeatOffsetChange(nudgedBeatOffset(beatOffset, -NUDGE_SEC, bpm))}
				>−</button
			>
			<span class="beat-offset" title="Where the first beat falls in the song"
				>{Math.round(beatOffset * 1000)} ms</span
			>
			<button
				type="button"
				class="pill"
				title="Move the beat 10 ms later"
				aria-label="Move the beat later"
				onclick={() =>
					onBeatOffsetChange(nudgedBeatOffset(beatOffset, NUDGE_SEC, bpm))}
				>+</button
			>
		</span>
	</div>
{/if}

<style>
	.config-row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.78rem;
	}

	/* Reads as the host panel's own row labels, at its own width: the field and both
	   buttons need the rest of a sidebar's row. */
	.config-row label,
	.row-label {
		flex-shrink: 0;
		font-size: 0.76rem;
		color: var(--text-2);
		user-select: none;
	}

	.bpm-cluster {
		--number-field-w: 56px;
		--number-field-px: 0.35rem;
		display: flex;
		align-items: stretch;
		gap: 0.2rem;
	}

	.scale-stack {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.scale-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		flex: 1;
		min-height: 0;
		padding: 0;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-1);
		background: var(--sunken);
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 0.56rem;
		font-weight: 600;
		line-height: 1;
		letter-spacing: -0.02em;
		cursor: pointer;
		transition:
			color var(--t-fast),
			border-color var(--t-fast),
			background var(--t-fast);
	}

	.scale-btn:hover:not(:disabled) {
		color: var(--live);
		border-color: var(--live-dim);
		background: rgba(110, 231, 192, 0.1);
	}

	.scale-btn:disabled {
		opacity: 0.35;
		cursor: default;
	}

	.beat-nudge {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		margin-left: auto;
	}

	.beat-offset {
		min-width: 4.5ch;
		text-align: right;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 0.7rem;
		font-variant-numeric: tabular-nums;
	}

	.detect-wrap {
		display: inline-flex;
	}

	/* Wide enough for "Detecting" and its lamp in every state: the settings panel
	   is shrink-to-fit, so a button that grows mid-run drags the sidebar wider. */
	.detect-auto {
		min-width: 94px;
	}

	/* Live work in progress, so it reads with the same green as everything else
	   running, and keeps full contrast despite being disabled. */
	.pill.detecting,
	.pill.detecting:disabled {
		opacity: 1;
		border-color: var(--live-dim);
		background: rgba(110, 231, 192, 0.1);
		color: var(--live);
	}

	.detect-lamp {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--live);
		box-shadow: 0 0 6px rgba(110, 231, 192, 0.8);
		animation: detect-pulse 1s ease-in-out infinite;
	}

	@keyframes detect-pulse {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.25;
		}
	}
</style>

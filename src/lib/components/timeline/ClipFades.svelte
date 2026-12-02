<script lang="ts">
	import type { FadeEdge } from "../../timeline/clips";
	import type { FadeCurve } from "../../timeline/fade-curve";
	import FadeCurveSelect from "./FadeCurveSelect.svelte";

	const FADES = [0.1, 0.25, 0.5, 1, 2, 5, 10];

	/** A selection bar's fade in, fade out and curve, each undefined when the selection disagrees. */
	interface Props {
		fadeInSec: number | undefined;
		fadeOutSec: number | undefined;
		fadeCurve: FadeCurve | undefined;
		onFade: (edge: FadeEdge, sec: number) => void;
		onCurve: (curve: FadeCurve) => void;
	}

	let { fadeInSec, fadeOutSec, fadeCurve, onFade, onCurve }: Props = $props();

	let anyFade = $derived(fadeInSec !== 0 || fadeOutSec !== 0);

	/** The presets, plus a length set in the sidebar's slider so it still shows. */
	function optionsFor(value: number | undefined): number[] {
		if (value === undefined || value <= 0 || FADES.includes(value))
			return FADES;
		return [...FADES, value].sort((a, b) => a - b);
	}
</script>

<div class="tl-tool-sep"></div>
{#each [["Fade in", "fadeInSec", fadeInSec], ["Fade out", "fadeOutSec", fadeOutSec]] as const as [label, edge, value] (edge)}
	<span class="tl-tool-label">{label}</span>
	<select
		class="fade-select"
		aria-label={label}
		value={value === undefined ? "" : String(value)}
		onchange={(e) => {
			const v = e.currentTarget.value;
			if (v !== "") onFade(edge, Number(v));
		}}
	>
		{#if value === undefined}
			<option value="" disabled>—</option>
		{/if}
		<option value="0">none</option>
		{#each optionsFor(value) as sec}
			<option value={String(sec)}>{+sec.toFixed(2)}s</option>
		{/each}
	</select>
{/each}
{#if anyFade}
	<span class="tl-tool-label">Curve</span>
	<FadeCurveSelect value={fadeCurve} onChange={onCurve} compact />
{/if}

<style>
	/* Fixed: sized to its options, it jumped as the sidebar's slider set lengths like "2.85s". */
	.fade-select {
		width: calc(5ch + 1.75rem);
		padding-block: 0.15rem;
		padding-left: 0.25rem;
		border-radius: 4px;
		background-color: var(--surface);
		color: var(--text-2);
		font-size: 0.65rem;
		font-family: inherit;
	}
</style>

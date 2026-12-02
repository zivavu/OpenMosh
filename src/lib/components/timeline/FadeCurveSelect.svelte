<script lang="ts">
	import {
		FADE_CURVE_OPTIONS,
		type FadeCurve,
	} from "../../timeline/fade-curve";

	interface Props {
		/** Undefined when a selection disagrees. */
		value: FadeCurve | undefined;
		onChange: (curve: FadeCurve) => void;
		id?: string;
		/** Sized for the selection bar. */
		compact?: boolean;
	}

	let { value, onChange, id, compact = false }: Props = $props();

	let hint = $derived(FADE_CURVE_OPTIONS.find((o) => o.value === value)?.hint);
</script>

<select
	{id}
	class:compact
	aria-label="Fade curve"
	title={hint}
	value={value ?? ""}
	onchange={(e) => {
		const v = e.currentTarget.value;
		if (v) onChange(v as FadeCurve);
	}}
>
	{#if value === undefined}
		<option value="" disabled>—</option>
	{/if}
	{#each FADE_CURVE_OPTIONS as option (option.value)}
		<option value={option.value} title={option.hint}>{option.label}</option>
	{/each}
</select>

<style>
	/* Fixed, like the bar's fade lengths beside it. */
	.compact {
		width: calc(6ch + 1.75rem);
		padding-block: 0.15rem;
		padding-left: 0.25rem;
		border-radius: 4px;
		background-color: var(--surface);
		color: var(--text-2);
		font-size: 0.65rem;
		font-family: inherit;
	}
</style>

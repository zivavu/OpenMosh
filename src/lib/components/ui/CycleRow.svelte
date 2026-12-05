<script lang="ts">
	import { ArrowUpDown, ChevronDown, X } from "lucide-svelte";
	import DualRangeSlider from "./DualRangeSlider.svelte";
	import {
		CYCLE_OFFSETS,
		CYCLE_SHAPES,
		cyclePeriodBeats,
		cycleRateChoices,
		shapeLevel,
		type CycleLink,
		type CycleShape,
	} from "../../effects/cycle";
	import { cycleClock } from "../../effects/cycle-clock.svelte";
	import type { RangeParam } from "../../effects/types";
	import { formatStepped } from "../../value-field";

	interface Props {
		link: CycleLink;
		param: RangeParam;
		/** `drag` for a range slider's ticks, which share one undo step. */
		onChange: (link: CycleLink | null, drag?: boolean) => void;
	}

	let { link, param, onChange }: Props = $props();

	const SHAPE_HINTS: Record<CycleShape, string> = {
		sine: "Glides up and back down",
		triangle: "Climbs and falls in straight lines",
		ramp: "Climbs, then drops straight back",
		square: "Flips between the top and the bottom",
		random: "Jumps to a new value each wave and holds it",
		hit: "Jumps up at the start of each wave and falls away like a drum hit. Upside down, it ducks and swells back, like sidechain pumping",
		build: "Rises slowly, speeds up, and drops on the next downbeat",
		drift: "Wanders smoothly from one random value to the next",
		glitch: "Sits at the bottom, with short random bursts",
	};

	const OFFSET_LABELS = ["0", "1/4", "1/2", "3/4"];

	/** Waves each icon shows: enough to read the shape. */
	const ICON_WAVES: Record<CycleShape, number> = {
		sine: 2,
		triangle: 2,
		ramp: 2,
		square: 2,
		random: 4,
		hit: 2,
		build: 2,
		drift: 3,
		glitch: 2,
	};
	/** A seed whose random icons show a fair spread, bursts included. */
	const ICON_SEED = 16;
	const ICON_W = 22;
	const ICON_H = 12;
	const ICON_SAMPLES = 64;

	function iconPath(shape: CycleShape): string {
		const waves = ICON_WAVES[shape];
		const points: string[] = [];
		for (let i = 0; i <= ICON_SAMPLES; i++) {
			const k = i / ICON_SAMPLES;
			const x = Math.min(k * waves, waves - 1e-6);
			const y = 1 + (1 - shapeLevel(shape, x, ICON_SEED)) * (ICON_H - 2);
			points.push(`${(k * ICON_W).toFixed(2)},${y.toFixed(2)}`);
		}
		return `M${points.join("L")}`;
	}

	const ICONS = Object.fromEntries(
		CYCLE_SHAPES.map((s) => [s, iconPath(s)]),
	) as Record<CycleShape, string>;

	function periodLabel(rate: number, bars: number): string {
		const beats = cyclePeriodBeats(rate, bars);
		if (beats >= 4 && beats % 4 === 0) {
			const n = beats / 4;
			return `${n} ${n === 1 ? "bar" : "bars"}`;
		}
		if (beats < 1) return `1/${Math.round(1 / beats)} beat`;
		return `${beats} ${beats === 1 ? "beat" : "beats"}`;
	}

	const bars = $derived(cycleClock().bars);
	const set = (patch: Partial<CycleLink>, drag = false) =>
		onChange({ ...link, ...patch }, drag);

	let picking = $state(false);
	let picker = $state<HTMLElement>();

	function pick(shape: CycleShape) {
		picking = false;
		if (shape !== link.shape) set({ shape });
	}

	function closeOutside(e: PointerEvent) {
		if (picking && !picker?.contains(e.target as Node)) picking = false;
	}
</script>

{#snippet icon(shape: CycleShape)}
	<svg
		width={ICON_W}
		height={ICON_H}
		viewBox="0 0 {ICON_W} {ICON_H}"
		aria-hidden="true"
	>
		<path d={ICONS[shape]} />
	</svg>
{/snippet}

<svelte:window
	onpointerdown={closeOutside}
	onkeydown={(e) => {
		if (picking && e.key === "Escape") picking = false;
	}}
/>

<div class="cycle-row">
	<span class="cycle-label">Cycle →</span>
	<div class="cycle-slider">
		<DualRangeSlider
			min={param.min}
			max={param.max}
			step={param.step}
			valueLow={link.min}
			valueHigh={link.max}
			onChangeLow={(v) => set({ min: v }, true)}
			onChangeHigh={(v) => set({ max: v }, true)}
			formatValue={(v) => formatStepped(v, param.step)}
		/>
	</div>
	<button
		type="button"
		class="cycle-round-btn"
		class:active={link.inverted}
		title={link.inverted
			? "Upside down: the wave's peaks land on the low end"
			: "The wave's peaks land on the high end"}
		aria-pressed={!!link.inverted}
		onclick={() => set({ inverted: !link.inverted })}
	>
		<ArrowUpDown size={12} />
	</button>
	<button
		type="button"
		class="cycle-round-btn"
		title="Stop cycling"
		onclick={() => onChange(null)}
	>
		<X size={12} />
	</button>
</div>
<div class="cycle-options">
	<div class="shape-picker" bind:this={picker}>
		<button
			type="button"
			class="cycle-control shape-btn"
			title="{link.shape}: {SHAPE_HINTS[link.shape]}"
			aria-label="Wave shape: {link.shape}"
			aria-haspopup="true"
			aria-expanded={picking}
			onclick={() => (picking = !picking)}
		>
			{@render icon(link.shape)}
			{#if link.offset > 0}<span class="shape-start"
					>+{OFFSET_LABELS[
						CYCLE_OFFSETS.indexOf(link.offset as (typeof CYCLE_OFFSETS)[number])
					]}</span
				>{/if}
			<ChevronDown size={10} />
		</button>
		{#if picking}
			<div class="shape-menu" role="group" aria-label="Wave shape">
				{#each CYCLE_SHAPES as shape (shape)}
					<button
						type="button"
						class="shape-tile"
						class:active={link.shape === shape}
						title={SHAPE_HINTS[shape]}
						aria-pressed={link.shape === shape}
						onclick={() => pick(shape)}
					>
						{@render icon(shape)}
						<span class="shape-name">{shape}</span>
					</button>
				{/each}
				<div class="start-row" role="group" aria-label="Start">
					<span class="start-label" title="How far into its wave it starts"
						>Start</span
					>
					{#each CYCLE_OFFSETS as offset, i (offset)}
						<button
							type="button"
							class="start-option"
							class:active={link.offset === offset}
							aria-pressed={link.offset === offset}
							onclick={() => set({ offset })}>{OFFSET_LABELS[i]}</button
						>
					{/each}
				</div>
			</div>
		{/if}
	</div>
	<select
		class="cycle-control"
		aria-label="Wave length"
		title="How long one wave lasts"
		value={link.rate}
		onchange={(e) => set({ rate: Number(e.currentTarget.value) })}
	>
		{#each cycleRateChoices(bars, link.rate) as rate (rate)}
			<option value={rate}>{periodLabel(rate, bars)}</option>
		{/each}
	</select>
</div>

<style>
	.cycle-row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		width: 100%;
		margin-top: 0.25rem;
	}

	.cycle-label {
		font-family: var(--font-mono);
		font-size: 0.6rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--live-dim);
		flex-shrink: 0;
	}

	.cycle-slider {
		flex: 1;
		min-width: 0;
	}

	.cycle-round-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.25rem;
		background: none;
		border: 1px solid var(--line-strong);
		border-radius: 50%;
		color: var(--text-3);
		cursor: pointer;
		transition:
			color var(--t-fast),
			border-color var(--t-fast),
			background var(--t-fast);
	}

	.cycle-round-btn:hover {
		color: var(--text);
		border-color: var(--line-hover);
	}

	.cycle-round-btn.active {
		color: var(--live);
		border-color: var(--live-dim);
		background: rgba(110, 231, 192, 0.12);
	}

	.cycle-options {
		display: flex;
		align-items: stretch;
		gap: 0.3rem;
		width: 100%;
		margin-top: 0.3rem;
	}

	.cycle-control {
		min-width: 0;
		background-color: var(--sunken);
		color: var(--text-2);
		border: none;
		border-radius: var(--r-2);
		padding: 0.25rem 0.4rem;
		font-family: var(--font-mono);
		font-size: 0.64rem;
		line-height: 1.2;
		cursor: pointer;
	}

	select.cycle-control {
		flex: 1;
		white-space: nowrap;
		/* JetBrains Mono keeps room for descenders, so even padding sits its text high. */
		padding: calc(0.25rem + 1px) 1.3rem calc(0.25rem - 1px) 0.4rem;
	}

	.shape-picker {
		position: relative;
		flex-shrink: 0;
	}

	.shape-btn {
		white-space: nowrap;
		display: flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--live);
	}

	.shape-btn:hover,
	.shape-btn[aria-expanded="true"] {
		color: var(--text);
	}

	.shape-name {
		color: var(--text-2);
	}

	.shape-menu {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		z-index: 20;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 2px;
		padding: 4px;
		background: var(--raised);
		border: 1px solid var(--line-strong);
		border-radius: var(--r-2);
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
	}

	.shape-tile {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 3px;
		padding: 0.35rem 0.5rem 0.3rem;
		background: none;
		border: none;
		border-radius: var(--r-1);
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: 0.56rem;
		cursor: pointer;
		transition:
			color var(--t-fast),
			background var(--t-fast);
	}

	.shape-tile:hover {
		color: var(--text);
		background: rgba(255, 255, 255, 0.05);
	}

	.shape-tile.active {
		color: var(--live);
		background: rgba(110, 231, 192, 0.1);
	}

	.shape-start {
		color: var(--text-3);
	}

	.shape-tile .shape-name {
		color: inherit;
	}

	.start-row {
		grid-column: 1 / -1;
		display: flex;
		align-items: center;
		gap: 2px;
		margin-top: 2px;
		padding-top: 4px;
		border-top: 1px solid var(--line);
	}

	.start-label {
		flex: 1;
		padding-left: 0.3rem;
		font-family: var(--font-mono);
		font-size: 0.56rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-3);
	}

	.start-option {
		padding: 0.15rem 0.35rem;
		background: none;
		border: none;
		border-radius: var(--r-1);
		color: var(--text-3);
		font-family: var(--font-mono);
		font-size: 0.6rem;
		cursor: pointer;
	}

	.start-option:hover {
		color: var(--text);
		background: rgba(255, 255, 255, 0.05);
	}

	.start-option.active {
		color: var(--live);
		background: rgba(110, 231, 192, 0.1);
	}

	svg path {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.25;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
</style>

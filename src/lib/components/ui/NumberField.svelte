<script lang="ts">
	import { ChevronDown, ChevronUp } from "lucide-svelte";

	interface Props {
		id?: string;
		/** The current number. When `allowEmpty` is true, <= 0 reads as empty. */
		value: number;
		min: number;
		max: number;
		step?: number;
		/** What shift+click moves instead, when the field wants a finer grid. */
		fineStep?: number;
		placeholder?: string;
		emptyValue?: number;
		/** False when the host has no meaning for "unset" and needs a number. */
		allowEmpty?: boolean;
		/** Names the thing in the steppers' aria labels, e.g. `BPM`. */
		unit?: string;
		upTitle?: string;
		downTitle?: string;
		/** Typing applies on Enter or blur, not per keystroke: for values where a
		 * half-typed number would do damage on its way. */
		commitOnBlur?: boolean;
		onChange: (value: number) => void;
		/** Overrides the steppers and arrow keys, e.g. for a value that wraps around. */
		onStep?: (direction: 1 | -1, fine: boolean) => void;
	}

	let {
		id,
		value,
		min,
		max,
		step = 1,
		fineStep,
		placeholder = "—",
		emptyValue,
		allowEmpty = true,
		unit = "value",
		upTitle,
		downTitle,
		commitOnBlur = false,
		onChange,
		onStep,
	}: Props = $props();

	let inputEl: HTMLInputElement | null = $state(null);
	let empty = $derived(allowEmpty && value <= 0);

	/** Snaps to the finest grid the field allows, so a click can't leave a number
	    the field itself would reject. */
	function quantize(n: number): number {
		const grid = fineStep ?? step;
		// Rounded again: a grid of 0.1 lands on 0.30000000000000004 otherwise.
		return Math.round(Math.round(n / grid) * grid * 1e4) / 1e4;
	}

	function nudge(direction: 1 | -1, fine: boolean) {
		if (onStep) {
			onStep(direction, fine);
			return;
		}
		if (empty) {
			onChange(emptyValue ?? min);
			return;
		}
		const next = value + direction * (fine && fineStep ? fineStep : step);
		onChange(Math.min(max, Math.max(min, quantize(next))));
	}
</script>

<div class="number-field">
	<input
		bind:this={inputEl}
		{id}
		{placeholder}
		type="number"
		{min}
		{max}
		step={fineStep ?? step}
		value={empty ? "" : value}
		oninput={(e) => {
			if (commitOnBlur) return;
			const raw = (e.currentTarget as HTMLInputElement).value;
			if (raw === "") {
				if (allowEmpty) onChange(0);
				return;
			}
			const parsed = +raw;
			if (!Number.isFinite(parsed)) return;
			// Only the ceiling is enforced while typing: clamping up to a positive `min`
			// would fight the first digit of a bigger number.
			const floor = min <= 0 ? min : -Infinity;
			onChange(Math.min(max, Math.max(floor, parsed)));
		}}
		onkeydown={(e) => {
			if (onStep && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
				e.preventDefault();
				onStep(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
				return;
			}
			if (commitOnBlur && e.key === "Enter") inputEl?.blur();
		}}
		onblur={() => {
			const raw = inputEl?.value ?? "";
			if (commitOnBlur) {
				const typed = raw === "" ? NaN : +raw;
				const next = Number.isFinite(typed)
					? Math.min(max, Math.max(min, typed))
					: value;
				if (next !== value) onChange(next);
				if (inputEl)
					inputEl.value = allowEmpty && next <= 0 ? "" : String(next);
				return;
			}
			// Whatever half-typed text is in the field, leaving it shows the number
			// the rest of the app is actually using.
			const next = allowEmpty
				? value > 0
					? Math.max(min, value)
					: 0
				: Math.min(max, Math.max(min, value));
			if (next !== value) onChange(next);
			if (inputEl) inputEl.value = allowEmpty && next <= 0 ? "" : String(next);
		}}
	/>
	<div class="stepper">
		<button
			class="step-btn"
			type="button"
			disabled={!onStep && value >= max}
			onclick={(e) => nudge(1, e.shiftKey)}
			title={upTitle}
			aria-label="Increase {unit}"
		>
			<ChevronUp size={11} />
		</button>
		<button
			class="step-btn"
			type="button"
			disabled={!onStep && !empty && value <= min}
			onclick={(e) => nudge(-1, e.shiftKey)}
			title={downTitle}
			aria-label="Decrease {unit}"
		>
			<ChevronDown size={11} />
		</button>
	</div>
</div>

<style>
	.number-field {
		display: flex;
		align-items: stretch;
		gap: 0.2rem;
	}

	/* Reads as an instrument display: a number you check at a glance, so it sits
	   in a sunken well in tabular mono. */
	.number-field input[type="number"] {
		width: var(--number-field-w, 62px);
		padding: 0.25rem var(--number-field-px, 0.45rem);
		border: 1px solid var(--line-strong);
		border-radius: var(--r-2);
		background: var(--sunken);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: 0.82rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
		text-align: center;
		outline: none;
		/* The custom stepper replaces the native spinners, which differ per browser
		   and never match the panel. */
		appearance: textfield;
		-moz-appearance: textfield;
		transition:
			border-color var(--t-fast),
			box-shadow var(--t-fast);
	}

	.number-field input[type="number"]:hover {
		border-color: var(--line-hover);
	}

	.number-field input[type="number"]:focus {
		border-color: var(--live-dim);
		box-shadow: 0 0 0 2px rgba(110, 231, 192, 0.12);
	}

	.number-field input[type="number"]::-webkit-inner-spin-button,
	.number-field input[type="number"]::-webkit-outer-spin-button {
		appearance: none;
		-webkit-appearance: none;
		margin: 0;
	}

	/* Stacked, so the pair costs one control's width, same as the effect rows. */
	.stepper {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.step-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		flex: 1;
		padding: 0;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-1);
		background: var(--sunken);
		color: var(--text-3);
		cursor: pointer;
		transition:
			color var(--t-fast),
			border-color var(--t-fast),
			background var(--t-fast);
	}

	.step-btn:hover:not(:disabled) {
		color: var(--live);
		border-color: var(--live-dim);
		background: rgba(110, 231, 192, 0.1);
	}

	.step-btn:disabled {
		opacity: 0.35;
		cursor: default;
	}
</style>

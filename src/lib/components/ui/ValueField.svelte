<script lang="ts">
	import { CLICK_PX, FinePointer } from "../../fine-drag";
	import {
		formatField,
		parseField,
		scrubField,
		stepField,
		type FieldDisplay,
	} from "../../value-field";

	/** A slider's value as a typed number. It commits on Enter or blur, so a half-typed
	 * number never reaches the picture and one entry is one undo step. Dragging it
	 * sideways scrubs the value like a slider; a click without a drag opens it for typing. */
	interface Props {
		id?: string;
		value: number;
		min: number;
		max: number;
		step: number;
		display?: FieldDisplay;
		disabled?: boolean;
		label?: string;
		onCommit: (value: number) => void;
	}

	let { id, value, min, max, step, display, disabled, label, onCommit }: Props =
		$props();

	const range = $derived({ min, max, step, display });
	let draft = $state<string | null>(null);
	let scrubbing = $state(false);
	let pressed = false;

	function commit() {
		if (draft === null) return;
		const next = parseField(draft, range);
		draft = null;
		if (next !== null && next !== value) onCommit(next);
	}

	function onpointerdown(
		e: PointerEvent & { currentTarget: HTMLInputElement },
	) {
		const input = e.currentTarget;
		if (e.button !== 0 || e.pointerType === "touch") return;
		if (document.activeElement === input) return;
		pressed = true;
		const pointer = new FinePointer(e);
		const x0 = pointer.x;
		const downX = e.clientX;
		const start = value;
		const from = range;
		let moved = false;
		input.setPointerCapture(e.pointerId);

		const move = (ev: PointerEvent) => {
			pointer.move(ev);
			if (!moved && Math.abs(ev.clientX - downX) < CLICK_PX) return;
			moved = scrubbing = true;
			const next = scrubField(start, pointer.x - x0, from);
			if (next !== value) onCommit(next);
		};
		const up = (ev: PointerEvent) => {
			input.removeEventListener("pointermove", move);
			input.removeEventListener("pointerup", up);
			input.removeEventListener("pointercancel", up);
			pressed = scrubbing = false;
			if (!moved && ev.type === "pointerup") {
				input.focus();
				input.select();
			}
		};
		input.addEventListener("pointermove", move);
		input.addEventListener("pointerup", up);
		input.addEventListener("pointercancel", up);
	}

	function onkeydown(e: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (e.key === "Enter") {
			commit();
			e.currentTarget.blur();
		} else if (e.key === "Escape") {
			e.stopPropagation();
			draft = null;
			e.currentTarget.blur();
		} else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
			e.preventDefault();
			const from = draft === null ? value : (parseField(draft, range) ?? value);
			draft = null;
			const direction = e.key === "ArrowUp" ? 1 : -1;
			const next = stepField(from, direction, e.shiftKey, range);
			if (next !== value) onCommit(next);
		}
	}
</script>

<span class="value-field" class:disabled class:scrubbing>
	<input
		{id}
		type="number"
		step="any"
		{disabled}
		aria-label={label}
		value={draft ?? formatField(value, display)}
		oninput={(e) => (draft = e.currentTarget.value)}
		onblur={commit}
		{onpointerdown}
		onmousedown={(e) => {
			// Focus waits for the release, so a drag scrubs instead of selecting text.
			if (pressed) e.preventDefault();
		}}
		oncontextmenu={(e) => {
			// Ctrl-press on a Mac; the drag keeps it for fine scrubbing.
			if (pressed) e.preventDefault();
		}}
		{onkeydown}
		ondblclick={(e) => e.stopPropagation()}
	/>
	{#if display?.unit}<span class="unit">{display.unit}</span>{/if}
</span>

<style>
	.value-field {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
		margin-left: auto;
		padding: 0 0.35rem;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-1);
		background: var(--sunken);
		font-family: var(--font-mono);
		font-size: 0.7rem;
		font-variant-numeric: tabular-nums;
		transition: border-color var(--t-fast);
	}

	.value-field:hover:not(.disabled) {
		border-color: var(--line-hover);
	}

	.value-field:focus-within,
	.value-field.scrubbing {
		border-color: var(--live);
	}

	.value-field.disabled {
		opacity: 0.45;
	}

	input {
		flex: 1 1 6ch;
		width: 6ch;
		min-width: 0;
		padding: 0.1rem 0;
		border: none;
		outline: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: right;
		appearance: textfield;
		-moz-appearance: textfield;
		touch-action: pan-y;
	}

	input:not(:focus):not(:disabled) {
		cursor: ew-resize;
	}

	input::-webkit-inner-spin-button,
	input::-webkit-outer-spin-button {
		appearance: none;
		-webkit-appearance: none;
		margin: 0;
	}

	.unit {
		color: var(--text-2);
	}
</style>

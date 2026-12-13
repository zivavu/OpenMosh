<script lang="ts">
	import { isInteractiveTarget } from "../../editor/shortcut-target";
	import { RefreshCw, Palette } from "lucide-svelte";
	import { onDestroy, untrack } from "svelte";
	import {
		GENERATED_SHORT_SIDE,
		PALETTES,
		RATIOS,
		planBatch,
		randomSeed,
		ratioSize,
		renderSpec,
		specsToFiles,
		type GeneratedSpec,
		type OneKind,
		type RatioLabel,
		type Variety,
	} from "../../generators";
	import ButtonGroup from "../ui/ButtonGroup.svelte";
	import NumberField from "../ui/NumberField.svelte";
	import PanelModal from "../ui/PanelModal.svelte";

	interface Props {
		/** Single mode makes one image; the multi modes make a set. */
		single: boolean;
		/** Opened from inside an editor: render straight at its output size and skip
		 * the ratio choice. */
		size?: { width: number; height: number } | null;
		onUse: (files: File[]) => void;
		onClose: () => void;
	}

	let { single, size = null, onUse, onClose }: Props = $props();

	const COUNTS = ["8", "16", "32", "64"].map((n) => ({ label: n, value: n }));
	const MAX_COUNT = 256;
	// Mix deals kinds from both groups across a batch, so it sits apart from
	// them; with one image it would just hide a random pick, so single mode drops it.
	const MIX: { label: string; value: "mix" }[] = [
		{ label: "Mix", value: "mix" },
	];
	const FIELDS: { label: string; value: OneKind }[] = [
		{ label: "Gradient", value: "gradient" },
		{ label: "Plasma", value: "plasma" },
		{ label: "Rings", value: "rings" },
	];
	// Drawn rather than fields, so they get a group of their own.
	const DRAWN: { label: string; value: OneKind }[] = [
		{ label: "Cutout", value: "cutout" },
		{ label: "Attractor", value: "attractor" },
		{ label: "Ink", value: "ink" },
	];
	const BACKGROUNDS = [
		{ label: "Solid", value: "solid" },
		{ label: "Transparent", value: "transparent" },
	] as const;
	const VARIETIES: { label: string; value: Variety }[] = [
		{ label: "Wild", value: "wild" },
		{ label: "Cohesive", value: "cohesive" },
	];
	const PREVIEW_MAX = 6;
	const PREVIEW_SHORT = 150;

	let seed = $state(randomSeed());
	let count = $state(16);
	let ratio = $state<RatioLabel>("16:9");
	let palette = $state<string>("");
	let variety = $state<Variety>("wild");
	let background = $state<"solid" | "transparent">("solid");
	/** Empty means Mix, so there's always something to generate. */
	let picked = $state<OneKind[]>(untrack(() => (single ? ["gradient"] : [])));

	function toggleKind(kind: OneKind) {
		if (single) picked = [kind];
		else if (picked.includes(kind)) picked = picked.filter((k) => k !== kind);
		else picked = [...picked, kind];
	}

	let total = $derived(single ? 1 : count);
	// Only the drawn kinds have a ground to leave out. A mix then deals only those;
	// picked fields stay in the batch, solid.
	let canClear = $derived(
		picked.length === 0 || picked.some((k) => DRAWN.some((d) => d.value === k)),
	);
	let transparent = $derived(canClear && background === "transparent");
	// Planned as the biggest batch and cut down, so changing the count keeps the
	// images it already had, the previewed ones included.
	let plan = $derived((count: number) =>
		planBatch(seed, {
			count,
			variety,
			kind: picked.length > 0 ? [...picked] : "mix",
			palette: palette || null,
			transparent,
			nest: single ? undefined : MAX_COUNT,
		}),
	);
	let specs = $derived(plan(total));
	let shown = $derived(plan(Math.min(total, PREVIEW_MAX)));
	let target = $derived(size ?? ratioSize(ratio, GENERATED_SHORT_SIDE));
	let aspect = $derived(target.width / target.height);

	/** Object URLs by slot; null where a render failed, undefined while pending. */
	let previews = $state<(string | null | undefined)[]>([]);
	let previewing = $state(false);
	/** Rendered previews by spec and size, so a re-plan only draws what's new. */
	const rendered = new Map<string, string | null>();

	$effect(() => {
		const batch = shown;
		const w = aspect >= 1 ? Math.round(PREVIEW_SHORT * aspect) : PREVIEW_SHORT;
		const h = aspect >= 1 ? PREVIEW_SHORT : Math.round(PREVIEW_SHORT / aspect);
		const type = transparent ? "image/png" : "image/jpeg";
		const keys = batch.map(
			(spec) => `${w}x${h} ${type} ${JSON.stringify(spec)}`,
		);
		let cancelled = false;
		previewing = true;
		previews = keys.map((k) => rendered.get(k));
		(async () => {
			for (const [i, spec] of batch.entries()) {
				if (rendered.has(keys[i])) continue;
				// renderSpec throws synchronously when a render fails; one bad
				// image mustn't stop the rest.
				const blob = await Promise.resolve()
					.then(() => renderSpec(spec, w, h, type))
					.catch(() => null);
				// Kept even when cancelled: the next run may want it.
				rendered.set(keys[i], blob && URL.createObjectURL(blob));
				if (cancelled) return;
				// Show what's ready as it lands rather than all at the end.
				previews = keys.map((k) => rendered.get(k));
			}
			previewing = false;
			// Drop what this batch no longer shows.
			for (const [k, url] of rendered)
				if (!keys.includes(k)) {
					if (url) URL.revokeObjectURL(url);
					rendered.delete(k);
				}
		})();
		return () => {
			cancelled = true;
		};
	});

	let busy = $state(false);
	let done = $state(0);
	let rendering: AbortController | null = null;

	onDestroy(() => {
		rendering?.abort();
		rendered.forEach((u) => u && URL.revokeObjectURL(u));
	});

	async function use() {
		if (busy) return;
		busy = true;
		done = 0;
		const run = (rendering = new AbortController());
		try {
			const files = await specsToFiles(
				specs as GeneratedSpec[],
				target.width,
				target.height,
				(n) => (done = n),
				run.signal,
			);
			onUse(files);
		} catch (err) {
			if (!run.signal.aborted) throw err;
		} finally {
			if (rendering === run) rendering = null;
			busy = false;
		}
	}

	/** Drops the whole batch: nothing reaches the pool. */
	function stop() {
		rendering?.abort();
	}

	function close() {
		stop();
		onClose();
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === "Escape") {
			e.preventDefault();
			close();
		} else if (
			e.key === " " &&
			!busy &&
			// A button, a dropdown or a field takes its own Space.
			!(e.target instanceof HTMLButtonElement) &&
			!isInteractiveTarget(e.target)
		) {
			e.preventDefault();
			seed = randomSeed();
		}
	}
</script>

<svelte:window onkeydown={onKeydown} />

<PanelModal
	title="Generate"
	label="Generate images"
	sub="{target.width} × {target.height}"
	onClose={close}
>
	{#snippet icon()}<Palette size={12} />{/snippet}
	<div class="controls">
		{#if !single}
			<div class="ctrl">
				<span class="label">All</span>
				<ButtonGroup
					buttons={MIX}
					value={picked.length > 0 ? [] : "mix"}
					onchange={() => (picked = [])}
				/>
			</div>
		{/if}
		<div class="ctrl">
			<span class="label">Generator</span>
			<ButtonGroup buttons={FIELDS} value={picked} onchange={toggleKind} />
		</div>
		<div class="ctrl">
			<span class="label">Drawn</span>
			<ButtonGroup buttons={DRAWN} value={picked} onchange={toggleKind} />
		</div>
		{#if !single}
			<div class="ctrl">
				<label class="label" for="generate-count">Count</label>
				<div class="count">
					<ButtonGroup
						buttons={COUNTS}
						value={String(count)}
						onchange={(v) => (count = Number(v))}
					/>
					<NumberField
						id="generate-count"
						value={count}
						min={1}
						max={MAX_COUNT}
						allowEmpty={false}
						commitOnBlur
						unit="count"
						onChange={(n) => (count = Math.round(n))}
					/>
				</div>
			</div>
		{/if}
		{#if !size}
			<div class="ctrl">
				<span class="label">Ratio</span>
				<ButtonGroup
					buttons={RATIOS.map((r) => ({ label: r.label, value: r.label }))}
					value={ratio}
					onchange={(v) => (ratio = v)}
				/>
			</div>
		{/if}
		<div class="ctrl">
			<span class="label">Palette</span>
			<select bind:value={palette} aria-label="Palette">
				<option value="">Random</option>
				{#each Object.keys(PALETTES) as name}
					<option value={name}>{name}</option>
				{/each}
			</select>
		</div>
		{#if canClear}
			<div class="ctrl">
				<span class="label">Background</span>
				<ButtonGroup
					buttons={[...BACKGROUNDS]}
					value={background}
					onchange={(v) => (background = v)}
				/>
			</div>
		{/if}
		{#if !single}
			<div class="ctrl">
				<span class="label">Variety</span>
				<ButtonGroup
					buttons={VARIETIES}
					value={variety}
					onchange={(v) => (variety = v)}
				/>
			</div>
		{/if}
	</div>

	<div class="strip" class:single style:--aspect={aspect}>
		{#each shown as _, i (i)}
			<div class="cell">
				<div
					class="thumb"
					class:pending={previews[i] === undefined}
					class:clear={transparent}
				>
					{#if previews[i]}
						<img src={previews[i]} alt="" />
					{/if}
				</div>
			</div>
		{/each}
	</div>
	{#if !single && total > PREVIEW_MAX}
		<p class="hint">
			Showing {PREVIEW_MAX} of {total}.
		</p>
	{/if}

	<div class="actions">
		<button
			class="btn"
			onclick={() => (seed = randomSeed())}
			disabled={busy}
			title="Reroll (Space)"
		>
			<RefreshCw size={12} class={previewing ? "spin" : ""} />
			Reroll
		</button>
		<span class="spacer"></span>
		{#if busy}
			<button class="btn" onclick={stop}>Stop</button>
		{:else}
			<button class="btn" onclick={close}>Cancel</button>
		{/if}
		<button class="btn use" onclick={use} disabled={busy}>
			{#if busy}
				Rendering {done}/{total}…
			{:else}
				Use {single ? "image" : `${total} images`}
			{/if}
		</button>
	</div>
</PanelModal>

<style>
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem 1.2rem;
	}

	.ctrl {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}

	.count {
		display: flex;
		gap: 0.4rem;
	}

	/* Wide enough for "Random", the longest option, with room for the chevron. */
	select {
		min-width: calc(8ch + 1.8rem);
		background-color: var(--sunken);
		color: var(--text-2);
		border-radius: var(--r-2);
		padding-block: 0.3rem;
		padding-left: 0.5rem;
		font-family: var(--font-mono);
		font-size: 0.62rem;
		letter-spacing: 0.08em;
	}

	/* Cells are fixed boxes so a ratio change never resizes the panel. */
	.strip {
		display: grid;
		--cell-h: 150px;
		grid-template-columns: repeat(3, 1fr);
		grid-auto-rows: var(--cell-h);
		gap: 0.4rem;
	}
	.strip.single {
		--cell-h: 260px;
		grid-template-columns: minmax(0, 420px);
		justify-content: center;
	}

	.cell {
		display: grid;
		place-items: center;
		min-width: 0;
		min-height: 0;
	}

	.thumb {
		aspect-ratio: var(--aspect);
		width: min(100%, calc(var(--cell-h) * var(--aspect)));
		border-radius: var(--r-2);
		overflow: hidden;
		background: var(--sunken);
		border: 1px solid var(--line);
	}
	.thumb.clear {
		background: repeating-conic-gradient(
				var(--raised) 0 25%,
				var(--sunken) 0 50%
			)
			0 0 / 12px 12px;
	}
	.thumb.pending {
		animation: pulse 1.2s ease-in-out infinite;
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	@keyframes pulse {
		50% {
			background: var(--raised);
		}
	}

	.hint {
		margin: -0.3rem 0 0;
		font-family: var(--font-mono);
		font-size: 0.58rem;
		color: var(--text-3);
		letter-spacing: 0.06em;
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.spacer {
		flex: 1;
	}

	:global(.spin) {
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>

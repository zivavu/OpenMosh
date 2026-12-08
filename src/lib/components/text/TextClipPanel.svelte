<script lang="ts">
	import Checkbox from "../ui/Checkbox.svelte";
	import { OPAQUE_OUTPUT_EFFECTS } from "../../gl/effect-shaders";
	import { ensureFontLoaded } from "../../text-overlay";
	import {
		DEFAULT_TEXT_STYLE,
		TEXT_SIZE_MAX,
		TEXT_SIZE_MIN,
		textClipPosition,
		type TextAlign,
		type TextClip,
		type TextLane,
		type TextStyle,
	} from "../../text";
	import type { SpectrumData } from "../../types";
	import type { FreqBand } from "../../effects";
	import type { AudioResponse } from "../../audio/auto-range";
	import ColorPicker from "../ui/ColorPicker.svelte";
	import { Plus } from "lucide-svelte";
	import AddFontDialog from "../ui/AddFontDialog.svelte";
	import FontSelect from "../ui/FontSelect.svelte";
	import FontCycleRows from "./FontCycleRows.svelte";
	import RangeSlider from "../ui/RangeSlider.svelte";
	import { hundredths, percent } from "../../value-field";
	import ClipChainSection from "../timeline/ClipChainSection.svelte";
	import ClipPanel from "../timeline/ClipPanel.svelte";
	import FadeRows from "../timeline/FadeRows.svelte";
	import type { FadeCurve } from "../../timeline/fade-curve";
	import LayerCompositeRows from "../timeline/LayerCompositeRows.svelte";
	import { withTextMotion } from "../../text/motion";
	import {
		DEFAULT_TEXT_REVEAL,
		REVEAL_BEAT_OPTIONS,
		REVEAL_SPAN_MIN,
		type TextReveal,
	} from "../../text/reveal";

	interface Props {
		lane: TextLane | null;
		clip: TextClip | null;
		onLaneChange: (lane: TextLane) => void;
		onClipChange: (clip: TextClip) => void;
		onBeforeEdit?: (coalesceKey?: string) => void;
		/** Deselects the clip, which puts the image effects back in the sidebar. */
		onClose?: () => void;
		hasTrack?: boolean;
		beatSync?: boolean;
		spectrumData?: SpectrumData | null;
		response?: AudioResponse;
		/** Which half to show: the clip's controls, or the lane's effect chain. */
		section?: "clip" | "chain";
		/** Whether chain edits also reach the rest of a multi-selection. */
		chainNote?: string | null;
		/** Whether style and clip edits also reach the rest of a multi-selection. */
		selectionNote?: string | null;
		/** "All links" in the chain, for the rest of a multi-selection to follow. */
		onAllBands?: (band: FreqBand) => void;
		/** For the font-on-beat rows to say when there's no tempo to follow. */
		bpm?: number;
		/** The playhead, which keys land at. */
		time?: number | null;
		onSeek?: (time: number) => void;
		/** The song is playing: a keyed value held now records a pass. */
		playing?: boolean;
	}

	let {
		lane,
		clip,
		onLaneChange,
		onClipChange,
		onBeforeEdit,
		onClose,
		hasTrack = false,
		beatSync = false,
		spectrumData = null,
		response = undefined,
		section = "clip",
		chainNote = null,
		selectionNote = null,
		onAllBands,
		bpm,
		time = null,
		onSeek,
		playing = false,
	}: Props = $props();

	function setStyle<K extends keyof TextStyle>(
		key: K,
		value: TextStyle[K],
		coalesceKey?: string,
	) {
		if (!lane) return;
		onBeforeEdit?.(coalesceKey);
		onLaneChange({ ...lane, style: { ...lane.style, [key]: value } });
	}

	/**
	 * Double-clicking a row puts that style back to the default. Bound on the row
	 * rather than the control so it also reaches a native select, whose popup
	 * swallows the second click. Text fields and the open colour picker are left
	 * alone.
	 */
	function resetStyle(e: MouseEvent, key: keyof TextStyle) {
		const t = e.target as HTMLElement | null;
		if (t?.closest('input[type="text"], textarea, .picker')) return;
		setStyle(key, DEFAULT_TEXT_STYLE[key]);
	}

	function setText(text: string) {
		if (!clip) return;
		onBeforeEdit?.(`text-body-${clip.id}`);
		onClipChange({ ...clip, text });
	}

	let addFontOpen = $state(false);

	/** A new face joins the beat's fonts while they're on, else becomes the lane's. */
	function fontAdded(family: string) {
		if (!lane) return;
		void ensureFontLoaded(family);
		const cycle = lane.style.fontCycle;
		if (!cycle.enabled) {
			setStyle("fontFamily", family);
		} else if (!cycle.fonts.includes(family)) {
			setStyle("fontCycle", { ...cycle, fonts: [...cycle.fonts, family] });
		}
	}

	/** A removed face would otherwise stay picked and draw as a fallback. */
	function fontRemoved(family: string) {
		if (!lane) return;
		const cycle = lane.style.fontCycle;
		onBeforeEdit?.();
		onLaneChange({
			...lane,
			style: {
				...lane.style,
				fontFamily:
					lane.style.fontFamily === family
						? DEFAULT_TEXT_STYLE.fontFamily
						: lane.style.fontFamily,
				fontCycle: {
					...cycle,
					fonts: cycle.fonts.filter((f) => f !== family),
				},
			},
		});
	}

	let position = $derived(
		clip && lane ? textClipPosition(clip, lane.style) : { x: 0.5, y: 0.5 },
	);

	function setPosition(axis: "x" | "y", v: number, coalesceKey?: string) {
		if (!clip) return;
		onBeforeEdit?.(coalesceKey);
		onClipChange({ ...clip, [axis]: v });
	}

	let reveal = $derived(lane?.style.reveal ?? DEFAULT_TEXT_REVEAL);

	function setReveal(patch: Partial<TextReveal>, coalesceKey?: string) {
		setStyle("reveal", { ...reveal, ...patch }, coalesceKey);
	}

	function beatsLabel(beats: number): string {
		if (beats < 1) return `1/${1 / beats} beat`;
		return beats === 1 ? "1 beat" : `${beats} beats`;
	}

	/** Zero means no ramp at all, which the clip carries as an absent field. */
	function setFade(edge: "fadeInSec" | "fadeOutSec", sec: number) {
		if (!clip) return;
		onBeforeEdit?.(`tc-${edge}-${clip.id}`);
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

	/** The clip as its chain shows: its motion up front. */
	let chainClip = $derived.by(() => {
		if (!clip) return null;
		const effects = withTextMotion(clip.effects, clip.id);
		return effects === clip.effects ? clip : { ...clip, effects };
	});

	let opaqueNames = $derived(
		(clip?.effects ?? [])
			.filter((e) => e.enabled && OPAQUE_OUTPUT_EFFECTS.has(e.defId))
			.map((e) => e.defId),
	);
</script>

<ClipPanel
	open={!!clip && !!lane}
	emptyText="Select a text clip to edit it."
	{section}
	title={lane?.name ?? ""}
	{onClose}
	closeLabel="Close text clip"
>
	{#snippet controls()}
		{#if clip && lane}
			{#if selectionNote}
				<p class="hint">{selectionNote}</p>
			{/if}
			<textarea
				class="text-input"
				placeholder="Type the text for this clip"
				value={clip.text}
				oninput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)}
			></textarea>

			<FadeRows
				{clip}
				noun="this text"
				idPrefix="tc"
				onFade={setFade}
				onCurve={setFadeCurve}
			/>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Brings the text in a piece at a time. Every clip on this lane follows it, so one setting covers a whole lyrics lane. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "reveal")}
			>
				<label for="tc-reveal">Reveal</label>
				<select
					id="tc-reveal"
					value={reveal.unit}
					onchange={(e) =>
						setReveal({
							unit: (e.currentTarget as HTMLSelectElement)
								.value as TextReveal["unit"],
						})}
				>
					<option value="off">All at once</option>
					<option value="words">Word by word</option>
					<option value="letters">Letter by letter</option>
					<option value="lines">Line by line</option>
				</select>
			</div>

			{#if reveal.unit !== "off"}
				<div
					class="row"
					title="Spread the reveal over the start of each clip, or bring in one piece on each beat"
				>
					<label for="tc-reveal-pace">Pace</label>
					<select
						id="tc-reveal-pace"
						value={reveal.pace}
						onchange={(e) =>
							setReveal({
								pace: (e.currentTarget as HTMLSelectElement)
									.value as TextReveal["pace"],
							})}
					>
						<option value="clip">Across the clip</option>
						<option value="beat">On the beat</option>
					</select>
				</div>

				{#if reveal.pace === "beat"}
					<div class="row" title="Beats between one piece and the next">
						<label for="tc-reveal-every">Every</label>
						<select
							id="tc-reveal-every"
							value={reveal.everyBeats}
							onchange={(e) =>
								setReveal({
									everyBeats: Number(
										(e.currentTarget as HTMLSelectElement).value,
									),
								})}
						>
							{#each REVEAL_BEAT_OPTIONS as beats (beats)}
								<option value={beats}>{beatsLabel(beats)}</option>
							{/each}
						</select>
					</div>
					{#if !bpm}
						<p class="hint">
							With no tempo set, it spreads across the clip instead.
						</p>
					{/if}
				{:else}
					<div
						class="row"
						title="How much of each clip the reveal takes. After that, the whole text shows."
					>
						<label for="tc-reveal-span">Over</label>
						<RangeSlider
							id="tc-reveal-span"
							value={reveal.span}
							min={REVEAL_SPAN_MIN}
							max={1}
							step={0.01}
							defaultValue={DEFAULT_TEXT_REVEAL.span}
							oninput={(v) =>
								setReveal({ span: v }, `tc-reveal-span-${lane.id}`)}
							display={percent}
						/>
						<span class="val">{Math.round(reveal.span * 100)}%</span>
					</div>
				{/if}

				<div
					class="row"
					title="Fades each piece in over its step. Off, each one appears at once."
				>
					<label for="tc-reveal-fade">Fade each in</label>
					<Checkbox
						id="tc-reveal-fade"
						checked={reveal.fade}
						onchange={(e) =>
							setReveal({
								fade: (e.currentTarget as HTMLInputElement).checked,
							})}
					/>
				</div>

				<div
					class="row"
					title="How much of the text still to come shows. At 0 it's hidden; above that it waits dimmed, like karaoke."
				>
					<label for="tc-reveal-ghost">Still to come</label>
					<RangeSlider
						id="tc-reveal-ghost"
						value={reveal.ghost}
						min={0}
						max={1}
						step={0.01}
						defaultValue={0}
						oninput={(v) =>
							setReveal({ ghost: v }, `tc-reveal-ghost-${lane.id}`)}
						display={percent}
					/>
					<span class="val">{Math.round(reveal.ghost * 100)}%</span>
				</div>
			{/if}

			<!-- The beat picks the font while it's on. -->
			{#if !lane.style.fontCycle.enabled}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="Typeface this clip is drawn in. Double-click to reset."
					ondblclick={(e) => {
						void ensureFontLoaded(DEFAULT_TEXT_STYLE.fontFamily);
						resetStyle(e, "fontFamily");
					}}
				>
					<label for="tc-font">Font</label>
					<FontSelect
						id="tc-font"
						value={lane.style.fontFamily}
						onChange={(family) => setStyle("fontFamily", family)}
						showAdd={false}
					/>
				</div>
			{/if}

			<FontCycleRows
				cycle={lane.style.fontCycle}
				fontFamily={lane.style.fontFamily}
				{bpm}
				text={clip.text}
				onChange={(cycle) => setStyle("fontCycle", cycle)}
			/>

			<button
				type="button"
				class="add-font-btn"
				title="Add a font from Google Fonts, a link or a file of your own"
				onclick={() => (addFontOpen = true)}
			>
				<Plus size={12} /> Add your own font
			</button>
			{#if addFontOpen}
				<AddFontDialog
					onClose={() => (addFontOpen = false)}
					onAdded={fontAdded}
					onRemoved={fontRemoved}
				/>
			{/if}

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Height of the text as a share of the frame, so it holds at any export size. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "size")}
			>
				<label for="tc-size">Size</label>
				<RangeSlider
					id="tc-size"
					value={lane.style.size}
					min={TEXT_SIZE_MIN}
					max={TEXT_SIZE_MAX}
					step={0.005}
					oninput={(v) => setStyle("size", v, `tc-size-${clip.id}`)}
					display={percent}
				/>
				<span class="val">{Math.round(lane.style.size * 100)}%</span>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Which side of the position the text runs from. It also sets the edge several lines line up on. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "align")}
			>
				<label for="tc-align">Align</label>
				<select
					id="tc-align"
					value={lane.style.align}
					onchange={(e) =>
						setStyle(
							"align",
							(e.currentTarget as HTMLSelectElement).value as TextAlign,
						)}
				>
					<option value="left">Left</option>
					<option value="center">Center</option>
					<option value="right">Right</option>
				</select>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Where this clip's text is anchored across the frame — 0 at the left edge, 100 at the right. Double-click to reset."
				ondblclick={() => setPosition("x", DEFAULT_TEXT_STYLE.x)}
			>
				<label for="tc-x">Position X</label>
				<RangeSlider
					id="tc-x"
					value={position.x}
					min={0}
					max={1}
					step={0.01}
					oninput={(v) => setPosition("x", v, `tc-x-${clip.id}`)}
					display={hundredths}
				/>
				<span class="val">{Math.round(position.x * 100)}</span>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Where this clip's text is anchored down the frame — 0 at the top edge, 100 at the bottom. Double-click to reset."
				ondblclick={() => setPosition("y", DEFAULT_TEXT_STYLE.y)}
			>
				<label for="tc-y">Position Y</label>
				<RangeSlider
					id="tc-y"
					value={position.y}
					min={0}
					max={1}
					step={0.01}
					oninput={(v) => setPosition("y", v, `tc-y-${clip.id}`)}
					display={hundredths}
				/>
				<span class="val">{Math.round(position.y * 100)}</span>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Fill colour of the text. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "color")}
			>
				<label for="tc-color">Color</label>
				<ColorPicker
					id="tc-color"
					value={lane.style.color}
					defaultValue="#ffffff"
					onChange={(hex) => setStyle("color", hex, `tc-color-${clip.id}`)}
				/>
			</div>

			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="row"
				title="Draw a stroke around each letter, which is what keeps text readable over a busy shot. Double-click to reset."
				ondblclick={(e) => resetStyle(e, "outline")}
			>
				<label for="tc-outline">Outline</label>
				<Checkbox
					id="tc-outline"
					checked={lane.style.outline}
					onchange={(e) =>
						setStyle("outline", (e.currentTarget as HTMLInputElement).checked)}
				/>
			</div>

			{#if lane.style.outline}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="Colour of the stroke. The most contrast with the fill gives the most readable text. Double-click to reset."
					ondblclick={(e) => resetStyle(e, "outlineColor")}
				>
					<label for="tc-outline-color">Outline color</label>
					<ColorPicker
						id="tc-outline-color"
						value={lane.style.outlineColor}
						defaultValue="#000000"
						onChange={(hex) =>
							setStyle("outlineColor", hex, `tc-outline-color-${clip.id}`)}
					/>
				</div>
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="row"
					title="Thickness of the stroke, in pixels at 720p and scaled from there. Double-click to reset."
					ondblclick={(e) => resetStyle(e, "outlineWidth")}
				>
					<label for="tc-outline-w">Outline width</label>
					<RangeSlider
						id="tc-outline-w"
						value={lane.style.outlineWidth}
						min={0}
						max={20}
						step={0.5}
						oninput={(v) => setStyle("outlineWidth", v, `tc-ow-${clip.id}`)}
					/>
					<span class="val">{lane.style.outlineWidth}</span>
				</div>
			{/if}

			<LayerCompositeRows
				style={lane.style}
				noun="the text"
				idPrefix="tc"
				onStyle={(key, value, coalesceKey) =>
					setStyle(key, value as never, coalesceKey)}
				onReset={resetStyle}
			/>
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
				hint="this clip's text"
				note={chainNote}
				{onAllBands}
				{time}
				{onSeek}
				{playing}
			>
				{#if opaqueNames.length > 0}
					<p class="warn">
						{opaqueNames.join(", ")} paints its own background, so it fills the frame
						instead of following the letters.
					</p>
				{/if}
			</ClipChainSection>
		{/if}
	{/snippet}
</ClipPanel>

<style>
	.text-input {
		min-height: 60px;
		/* A textarea carries an intrinsic `cols` width that ignores the flex
		   column it sits in. */
		width: 100%;
		box-sizing: border-box;
		padding: 0.35rem;
		border: 1px solid var(--line-strong);
		border-radius: 4px;
		background: var(--surface);
		color: var(--text);
		font-size: 0.78rem;
		font-family: inherit;
		resize: vertical;
	}

	.add-font-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		width: 100%;
		padding: 0.35rem;
		background: none;
		border: 1px dashed var(--line-strong);
		border-radius: 4px;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 0.66rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		cursor: pointer;
	}

	.add-font-btn:hover {
		border-color: var(--live-dim);
		color: var(--live);
	}

	.row :global(.font-select) {
		flex: 1;
		min-width: 0;
	}

	/* The font picker is its own component, so the row's select styling has to
	   reach across the boundary. */
	.row :global(.font-select select) {
		padding-block: 0.2rem;
		padding-left: 0.3rem;
		border-radius: 4px;
		background-color: var(--surface);
		color: var(--text);
		font-family: inherit;
		font-size: 0.75rem;
	}
</style>

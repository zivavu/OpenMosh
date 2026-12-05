<script lang="ts">
	import { DEFAULT_SETTINGS } from "../../editor/settings";
	import Checkbox from "../ui/Checkbox.svelte";
	import type { FreqBand } from "../../effects";
	import type { MoshStyle } from "../../editor/mosh";
	import { RotateCcw } from "lucide-svelte";
	import BpmControl from "../ui/BpmControl.svelte";
	import RangeSlider from "../ui/RangeSlider.svelte";
	import { percent } from "../../value-field";
	import { CYCLE_BARS } from "../../effects/cycle";

	const CYCLE_BARS_HINT =
		"How long one cycle lasts. Every cycled slider's waves fit into it and start over together on its first beat.";

	/** Mirrors the per-param Freq row on a linked effect. */
	const BANDS = [
		{ id: "full", label: "Full", title: "Full spectrum (20–16k Hz)" },
		{ id: "low", label: "Low", title: "Low (20–500 Hz)" },
		{ id: "mid", label: "Mid", title: "Mid (500–4000 Hz)" },
		{ id: "high", label: "High", title: "High (4k–16k Hz)" },
	] as const satisfies { id: FreqBand; label: string; title: string }[];

	const STYLES = [
		{
			id: "curated",
			label: "Curated",
			title:
				"Effects that work together, in a signal-chain order, one leading and the rest supporting; dead frames are rolled again.",
		},
		{
			id: "random",
			label: "Random",
			title: "Any effects, any order, any strength.",
		},
	] as const satisfies { id: MoshStyle; label: string; title: string }[];

	interface Props {
		moshMin: number;
		moshMax: number;
		moshStyle: MoshStyle;
		randomizeOrder: boolean;
		moshAudioLink: boolean;
		moshAudioLinkStrength: number;
		moshLinkBand: FreqBand;
		audioSmoothing: number;
		audioPunch: number;
		hasAudio: boolean;
		/** Name of the lane these settings belong to, when one is selected. Null = the editor's own. */
		targetLabel?: string | null;
		/** Whether that lane carries its own settings or follows the editor's. */
		targetOwnsSettings?: boolean;
		/** How many lanes an edit here reaches. */
		targetCount?: number;
		/** Drop the lane's own settings so it follows the editor's again. */
		onFollowEditor?: () => void;
		/** With no lane targeted, say the settings are the editor's own. */
		labelEditorScope?: boolean;
		/** The project's tempo: what auto clips re-roll against, and what beat-synced
		 * effects and cycled sliders follow. */
		bpm?: number;
		bpmDetecting?: boolean;
		hasTrack?: boolean;
		onDetectBpm?: () => void;
		onBpmChange?: (bpm: number) => void;
		/** Bars in one cycle, which cycled sliders run their waves in. */
		cycleBars?: number;
	}

	let {
		moshMin = $bindable(),
		moshMax = $bindable(),
		moshStyle = $bindable(),
		randomizeOrder = $bindable(),
		moshAudioLink = $bindable(),
		moshAudioLinkStrength = $bindable(),
		moshLinkBand = $bindable(),
		audioSmoothing = $bindable(),
		audioPunch = $bindable(),
		hasAudio,
		targetLabel = null,
		targetOwnsSettings = false,
		targetCount = 1,
		onFollowEditor,
		labelEditorScope = false,
		bpm = 0,
		bpmDetecting = false,
		hasTrack = false,
		onDetectBpm,
		onBpmChange,
		cycleBars = $bindable(1),
	}: Props = $props();

	/** Double-clicking a row puts that setting back to its default. */
	function resetRow(e: MouseEvent, reset: () => void) {
		const t = e.target as HTMLElement | null;
		if (
			t?.closest("button, input[type='number'], input[type='text'], textarea")
		)
			return;
		reset();
	}
</script>

<!-- Whose settings these are: a lane's, or the editor's own. -->
{#snippet head(title: string)}
	<div class="section-head">
		<span class="rack-label">{title}</span>
		{#if title === "Mosh" && targetLabel}
			<span class="scope-name">{targetLabel}</span>
			{#if targetOwnsSettings}
				<button
					class="scope-mode own"
					title={targetCount > 1
						? "Some of these lanes have their own settings. Click to drop them and follow the editor's again."
						: "This lane has its own settings. Click to drop them and follow the editor's again."}
					onclick={onFollowEditor}
				>
					own
				</button>
			{:else}
				<span
					class="scope-mode"
					title={targetCount > 1
						? "These lanes follow the editor's settings. Changing anything here gives them their own."
						: "This lane follows the editor's settings. Changing anything here gives it its own."}
				>
					follows editor
				</span>
			{/if}
		{:else if title === "Mosh" && labelEditorScope}
			<span class="scope-name">Editor</span>
			<span
				class="scope-mode"
				title="The editor's own settings. Text clips, and every lane without settings of its own, follow them."
			>
				global
			</span>
		{/if}
	</div>
{/snippet}

<!-- A setting: label, control, and a reset that shows once the value moves. -->
{#snippet row(
	id: string,
	label: string,
	hint: string,
	off: boolean,
	reset: () => void,
	control: import("svelte").Snippet,
)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="config-row"
		class:off
		title="{hint} Double-click to reset."
		ondblclick={(e) => resetRow(e, reset)}
	>
		<label for={id}>{label}</label>
		{@render control()}
		<button
			class="reset"
			type="button"
			tabindex={off ? 0 : -1}
			title="Reset to default"
			aria-label="Reset {label}"
			onclick={reset}
		>
			<RotateCcw size={10} />
		</button>
	</div>
{/snippet}

<div class="config-panel">
	{@render head("Timing")}
	<BpmControl
		id="seq-bpm"
		{bpm}
		onBpmChange={(v) => onBpmChange?.(v)}
		{bpmDetecting}
		{hasTrack}
		{onDetectBpm}
	/>
	{#snippet cycleCtl()}
		<div class="band-presets" role="group" aria-label="Cycle length">
			{#each CYCLE_BARS as bars (bars)}
				<button
					type="button"
					class="pill"
					class:active={cycleBars === bars}
					onclick={() => (cycleBars = bars)}
					>{bars} {bars === 1 ? "bar" : "bars"}</button
				>
			{/each}
		</div>
	{/snippet}
	{@render row(
		"cycle-bars",
		"Cycle",
		CYCLE_BARS_HINT,
		cycleBars !== 1,
		() => (cycleBars = 1),
		cycleCtl,
	)}

	{@render head("Mosh")}
	{#snippet minCtl()}
		<RangeSlider
			id="mosh-min"
			bind:value={moshMin}
			min={1}
			max={20}
			step={1}
			oninput={(v) => {
				if (moshMax < v) moshMax = v;
			}}
		/>
		<span class="val">{moshMin}</span>
	{/snippet}
	{@render row(
		"mosh-min",
		"Min effects",
		"The fewest effects a mosh may switch on at once.",
		moshMin !== DEFAULT_SETTINGS.moshMin,
		() => {
			moshMin = DEFAULT_SETTINGS.moshMin;
			if (moshMax < moshMin) moshMax = moshMin;
		},
		minCtl,
	)}
	{#snippet maxCtl()}
		<RangeSlider
			id="mosh-max"
			bind:value={moshMax}
			min={1}
			max={20}
			step={1}
			oninput={(v) => {
				if (moshMin > v) moshMin = v;
			}}
		/>
		<span class="val">{moshMax}</span>
	{/snippet}
	{@render row(
		"mosh-max",
		"Max effects",
		"The most effects a mosh may switch on at once. Each roll picks a count between this and the minimum.",
		moshMax !== DEFAULT_SETTINGS.moshMax,
		() => {
			moshMax = DEFAULT_SETTINGS.moshMax;
			if (moshMin > moshMax) moshMin = moshMax;
		},
		maxCtl,
	)}
	{#snippet styleCtl()}
		<div class="band-presets" role="group" aria-label="Mosh style">
			{#each STYLES as style (style.id)}
				<button
					type="button"
					class="pill"
					class:active={moshStyle === style.id}
					title={style.title}
					onclick={() => (moshStyle = style.id)}>{style.label}</button
				>
			{/each}
		</div>
	{/snippet}
	{@render row(
		"mosh-style",
		"Style",
		"Random picks any effects in any order at any strength. Curated picks effects that don't fight, runs them in signal-chain order, lets one lead while the rest support it, and rolls again when the frame comes out dead.",
		moshStyle !== DEFAULT_SETTINGS.moshStyle,
		() => (moshStyle = DEFAULT_SETTINGS.moshStyle),
		styleCtl,
	)}
	<!-- Curated sets its own order. -->
	{#if moshStyle !== "curated"}
		{#snippet shuffleCtl()}
			<Checkbox id="mosh-shuffle" bind:checked={randomizeOrder} />
		{/snippet}
		{@render row(
			"mosh-shuffle",
			"Shuffle order",
			"Let a mosh reorder the chain as well as re-roll it. Order changes the look: a blur before a glitch is not the same as a glitch before a blur.",
			randomizeOrder !== DEFAULT_SETTINGS.randomizeOrder,
			() => (randomizeOrder = DEFAULT_SETTINGS.randomizeOrder),
			shuffleCtl,
		)}
	{/if}

	{#if hasAudio}
		{@render head("Audio links")}
		{#snippet linkCtl()}
			<Checkbox id="mosh-audio-link" bind:checked={moshAudioLink} />
		{/snippet}
		{@render row(
			"mosh-audio-link",
			"Link on mosh",
			"Wire some of the moshed parameters to the track's volume on every roll, so they move with the music.",
			moshAudioLink !== DEFAULT_SETTINGS.moshAudioLink,
			() => (moshAudioLink = DEFAULT_SETTINGS.moshAudioLink),
			linkCtl,
		)}
		{#if moshAudioLink}
			{#snippet strengthCtl()}
				<RangeSlider
					id="mosh-audio-link-strength"
					bind:value={moshAudioLinkStrength}
					min={0}
					max={1}
					step={0.05}
					display={percent}
				/>
				<span class="val">{Math.round(moshAudioLinkStrength * 100)}%</span>
			{/snippet}
			{@render row(
				"mosh-audio-link-strength",
				"Strength",
				"How much of the mosh follows the audio. Low links a parameter here and there over a narrow range; high links most of them and swings them across their full range.",
				moshAudioLinkStrength !== DEFAULT_SETTINGS.moshAudioLinkStrength,
				() => (moshAudioLinkStrength = DEFAULT_SETTINGS.moshAudioLinkStrength),
				strengthCtl,
			)}
			{#snippet bandCtl()}
				<div class="band-presets" role="group" aria-label="Link frequency band">
					{#each BANDS as band (band.id)}
						<button
							type="button"
							class="pill"
							class:active={moshLinkBand === band.id}
							title={band.title}
							onclick={() => (moshLinkBand = band.id)}>{band.label}</button
						>
					{/each}
				</div>
			{/snippet}
			{@render row(
				"mosh-link-band",
				"Band",
				"Which part of the mix the new links listen to. Low follows the kick and bass, high the hats and air, full the level of everything at once.",
				moshLinkBand !== DEFAULT_SETTINGS.moshLinkBand,
				() => (moshLinkBand = DEFAULT_SETTINGS.moshLinkBand),
				bandCtl,
			)}
		{/if}

		<!-- Not gated on moshAudioLink: these shape every link, hand-made ones too. -->
		{@render head("Audio response")}
		{#snippet smoothCtl()}
			<RangeSlider
				id="audio-smoothing"
				bind:value={audioSmoothing}
				min={0}
				max={1}
				step={0.05}
				display={percent}
			/>
			<span class="val">{Math.round(audioSmoothing * 100)}%</span>
		{/snippet}
		{@render row(
			"audio-smoothing",
			"Smoothing",
			"How the effect moves with the music. Low snaps up on every hit and drops straight back, like a strobe. High rises and falls slowly, so it swells with the song instead of hitting.",
			audioSmoothing !== DEFAULT_SETTINGS.audioSmoothing,
			() => (audioSmoothing = DEFAULT_SETTINGS.audioSmoothing),
			smoothCtl,
		)}
		{#snippet punchCtl()}
			<RangeSlider
				id="audio-punch"
				bind:value={audioPunch}
				min={0}
				max={1}
				step={0.05}
				display={percent}
			/>
			<span class="val">{Math.round(audioPunch * 100)}%</span>
		{/snippet}
		{@render row(
			"audio-punch",
			"Punch",
			"What the effect follows. Low rides how loud the band is, so it stays up through a drop. High follows only the hits, like kicks and snares, and drops back between them.",
			audioPunch !== DEFAULT_SETTINGS.audioPunch,
			() => (audioPunch = DEFAULT_SETTINGS.audioPunch),
			punchCtl,
		)}
	{/if}
</div>

<style>
	.config-panel {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		padding: 0.5rem 0.75rem 1rem;
		max-width: 100%;
	}

	/* A rack label with a hairline running off it. */
	.section-head {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin: 0.85rem 0 0.35rem;
	}

	.section-head:first-child {
		margin-top: 0.35rem;
	}

	.section-head::after {
		content: "";
		flex: 1;
		height: 1px;
		background: var(--line);
	}

	.scope-name {
		font-family: var(--font-mono);
		font-size: 0.62rem;
		color: var(--live);
	}

	.scope-mode {
		font-family: var(--font-mono);
		font-size: 0.58rem;
		line-height: 1;
		padding: 2px 4px;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-1);
		color: var(--text-2);
		background: none;
		white-space: nowrap;
	}

	.scope-mode.own {
		color: var(--live);
		border-color: var(--live);
		cursor: pointer;
	}

	.scope-mode.own:hover {
		color: var(--text);
		border-color: var(--text);
	}

	.config-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 26px;
		margin: 0 -0.4rem;
		padding: 0 0.4rem;
		border-radius: var(--r-2);
		font-size: 0.78rem;
		transition: background var(--t-fast);
	}

	.config-row:hover {
		background: rgba(255, 255, 255, 0.03);
	}

	.config-row label {
		min-width: 92px;
		color: var(--text-2);
		font-size: 0.76rem;
		/* The row's double-click resets the setting; without this it also selects the label. */
		user-select: none;
	}

	.val {
		min-width: 2.4em;
		text-align: right;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 0.66rem;
		font-variant-numeric: tabular-nums;
	}

	/* Only there once the value has moved, and only under the pointer. */
	.reset {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		height: 18px;
		margin-left: auto;
		padding: 0;
		background: none;
		border: none;
		border-radius: var(--r-1);
		color: var(--text-4);
		cursor: pointer;
		opacity: 0;
		pointer-events: none;
		transition:
			opacity var(--t-fast),
			color var(--t-fast);
	}

	.config-row.off:hover .reset,
	.config-row.off .reset:focus-visible {
		opacity: 1;
		pointer-events: auto;
	}

	.reset:hover {
		color: var(--text);
	}

	.band-presets {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem;
	}
</style>

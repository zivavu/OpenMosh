<script lang="ts">
	import type { Snippet } from "svelte";
	import { CircleDashed, CirclePause, TriangleAlert } from "lucide-svelte";
	import { fade } from "svelte/transition";
	import type { SaveState } from "../../editor/save-status.svelte";
	import SaveGlyph from "./SaveGlyph.svelte";

	/** The top bar's word on autosave. Muted unless something needs looking at. */
	interface Props {
		state: SaveState;
		lastSavedAt: number | null;
		/** Why this edit isn't being kept, when it isn't; `warn` when it never will be. */
		notSaved?: { reason: string; warn: boolean } | null;
		/** A control that belongs with saving, ahead of the word: the word keeps room
		 * for "Saving…", and that room reads as padding at the end, not as a gap. */
		action?: Snippet;
	}

	let { state, lastSavedAt, notSaved = null, action }: Props = $props();

	let savedAt = $derived(
		lastSavedAt
			? new Date(lastSavedAt).toLocaleTimeString([], {
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit",
				})
			: null,
	);

	let view = $derived.by(() => {
		if (state === "failed") {
			return {
				kind: "failed",
				label: "Save failed",
				title:
					"The last change couldn't be written to this browser's storage, so it may not survive a reload. It retries on your next edit.",
			};
		}
		if (notSaved) {
			return {
				kind: notSaved.warn ? "warn" : "quiet",
				label: "Not saved",
				title: notSaved.reason,
			};
		}
		if (state === "saving") {
			return {
				kind: "quiet",
				label: "Saving…",
				title: "Saving to this browser",
			};
		}
		if (state === "held") {
			return {
				kind: "held",
				label: "Saves on pause",
				title:
					"Your latest change saves to this browser when you pause playback.",
			};
		}
		if (state === "saved") {
			return {
				kind: "quiet",
				label: "Saved",
				title: `Saved automatically in this browser${savedAt ? ` at ${savedAt}` : ""}. Nothing is uploaded anywhere.`,
			};
		}
		return null;
	});
</script>

{@render action?.()}
{#if view}
	<span
		class="save-indicator readout"
		class:warn={view.kind === "warn"}
		class:failed={view.kind === "failed"}
		title={view.title}
		role="status"
	>
		{#if view.kind === "failed" || view.kind === "warn"}
			<TriangleAlert size={12} />
		{:else if view.kind === "held"}
			<CirclePause size={12} />
		{:else if notSaved}
			<CircleDashed size={12} />
		{:else}
			<!-- One glyph for both, so saving can morph into saved. -->
			<SaveGlyph saving={state === "saving"} />
		{/if}
		{#key view.label}
			<span class="label" in:fade={{ duration: 180 }}>{view.label}</span>
		{/key}
	</span>
{:else if action}
	<!-- The word's room, so the first save doesn't push the rest of the bar along. -->
	<span class="save-indicator readout reserved" aria-hidden="true">
		<SaveGlyph saving={false} />
		<span class="label"></span>
	</span>
{/if}
{#if view || action}
	<div class="bar-sep"></div>
{/if}

<style>
	.save-indicator {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		flex-shrink: 0;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 0.62rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		white-space: nowrap;
		cursor: default;
	}

	/* Wide enough for "Saving…", so the bar doesn't shift on every save. */
	.label {
		min-width: 9ch;
	}

	.save-indicator.reserved {
		visibility: hidden;
	}

	.save-indicator.warn {
		color: #d9a441;
	}

	.save-indicator.failed {
		color: var(--rec);
	}

	/* Narrow bars keep the icon; the tooltip carries the word. */
	@container topbar (max-width: 720px) {
		.save-indicator {
			font-size: 0;
			gap: 0;
		}
	}
</style>

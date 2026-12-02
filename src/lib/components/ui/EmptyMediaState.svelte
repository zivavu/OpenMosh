<script lang="ts">
	import { Camera, FolderOpen, Palette, Plus } from "lucide-svelte";

	/** Empty pool placeholder shared by the editor and slideshow, in both their
	 * media grids and (as a dashed card) over an empty preview canvas. */
	interface Props {
		text: string;
		hint?: string;
		/** Dashed surface card for preview overlays; omit for full-pane grid states. */
		card?: boolean;
		/** Label on the webcam button: the editor records, the slideshow snaps. */
		recordLabel?: string;
		onAdd: () => void;
		onGenerate: () => void;
		onRecord: () => void;
		/** Bring in a saved slideshow or single edit; the editor's pool only. */
		onProjects?: () => void;
	}

	let {
		text,
		hint,
		card = false,
		recordLabel = "Record",
		onAdd,
		onGenerate,
		onRecord,
		onProjects,
	}: Props = $props();
</script>

<div class="empty-media" class:card>
	<span class="empty-label">NO MEDIA</span>
	<p class="empty-text">{text}</p>
	<div class="empty-actions">
		<button type="button" class="action-btn" onclick={onAdd}>
			<Plus size={14} /> ADD MEDIA
		</button>
		<button type="button" class="action-btn" onclick={onGenerate}>
			<Palette size={14} /> GENERATE
		</button>
		<button type="button" class="action-btn" onclick={onRecord}>
			<Camera size={14} />
			{recordLabel}
		</button>
		{#if onProjects}
			<button type="button" class="action-btn" onclick={onProjects}>
				<FolderOpen size={14} /> PROJECTS
			</button>
		{/if}
	</div>
	{#if hint}
		<span class="empty-hint">{hint}</span>
	{/if}
</div>

<style>
	.empty-media {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		flex: 1;
		gap: 0.7rem;
		text-align: center;
	}

	.empty-media.card {
		flex: none;
		max-width: 26rem;
		padding: 2rem;
		border: 1px dashed var(--line-strong);
		border-radius: var(--r-3);
		background: var(--surface);
	}

	.empty-label {
		color: var(--mosh);
		font-family: var(--font-mono);
		font-size: 0.62rem;
		letter-spacing: 0.16em;
	}

	.empty-text {
		margin: 0;
		color: var(--text-3);
		font-size: 0.82rem;
		line-height: 1.5;
	}

	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.5rem;
	}

	.action-btn {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.5rem 0.9rem;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-2);
		background: var(--raised);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: 0.68rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		cursor: pointer;
		transition:
			border-color var(--t-fast),
			color var(--t-fast);
	}

	.action-btn:hover {
		border-color: var(--mosh);
		color: var(--mosh);
	}

	.empty-hint {
		color: var(--text-4);
		font-family: var(--font-mono);
		font-size: 0.6rem;
		letter-spacing: 0.1em;
	}
</style>

<script lang="ts">
	import { uiPrefs } from "../../ui-prefs.svelte";
	import Checkbox from "./Checkbox.svelte";
	import PanelModal from "./PanelModal.svelte";
	import { closeSettings } from "./settings-modal.svelte";
</script>

<PanelModal title="Settings" width="360px" onClose={closeSettings}>
	<label class="setting">
		<Checkbox
			checked={uiPrefs.numberInputs}
			onchange={(e) => (uiPrefs.numberInputs = e.currentTarget.checked)}
		/>
		<span class="text">
			<span class="name">Number inputs</span>
			<span class="hint"
				>Type exact values, or drag a field sideways to change it.</span
			>
		</span>
	</label>
	<label class="setting">
		<Checkbox
			checked={uiPrefs.highContrast}
			onchange={(e) => (uiPrefs.highContrast = e.currentTarget.checked)}
		/>
		<span class="text">
			<span class="name">High contrast</span>
			<span class="hint"
				>Brighter text, lines and controls on a darker background.</span
			>
		</span>
	</label>
	<label class="setting">
		<Checkbox
			checked={uiPrefs.previewProxies}
			onchange={(e) => (uiPrefs.previewProxies = e.currentTarget.checked)}
		/>
		<span class="text">
			<span class="name">Optimize large videos</span>
			<span class="hint"
				>Videos over 1080p preview from a smaller copy made in the background.
				Export always uses the original. Clicking a video's badge overrides this
				for that one file.</span
			>
		</span>
	</label>
	<label class="setting">
		<Checkbox
			checked={uiPrefs.optimizeGenerators}
			onchange={(e) => (uiPrefs.optimizeGenerators = e.currentTarget.checked)}
		/>
		<span class="text">
			<span class="name">Optimize live generators</span>
			<span class="hint"
				>Live gradients and plasma preview at half resolution, so they look
				softer while you edit. Recorded videos and saved frames always render at
				full quality.</span
			>
		</span>
	</label>
	<label class="setting">
		<Checkbox
			checked={uiPrefs.showSpectrum}
			onchange={(e) => (uiPrefs.showSpectrum = e.currentTarget.checked)}
		/>
		<span class="text">
			<span class="name">Show spectrum</span>
			<span class="hint">Draw the live spectrum under each audio link.</span>
		</span>
	</label>
	<label class="setting">
		<Checkbox
			checked={uiPrefs.showFps}
			onchange={(e) => (uiPrefs.showFps = e.currentTarget.checked)}
		/>
		<span class="text">
			<span class="name">Show FPS</span>
			<span class="hint">Show the preview's frame rate in its corner.</span>
		</span>
	</label>
	<label class="setting">
		<Checkbox
			checked={uiPrefs.layerHighlight}
			onchange={(e) => (uiPrefs.layerHighlight = e.currentTarget.checked)}
		/>
		<span class="text">
			<span class="name">Highlight selected layer</span>
			<span class="hint"
				>In the editor, outline a layer on the preview when you select it, until
				the next mosh.</span
			>
		</span>
	</label>
</PanelModal>

<style>
	.setting {
		display: flex;
		align-items: flex-start;
		gap: 0.6rem;
		cursor: pointer;
	}

	.text {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}

	.name {
		font-size: 0.8rem;
		color: var(--text);
	}

	.hint {
		font-size: 0.7rem;
		color: var(--text-2);
	}
</style>

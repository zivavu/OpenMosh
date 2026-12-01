<script lang="ts">
	import { Check } from "lucide-svelte";
	import {
		dismissToast,
		getToasts,
		holdToast,
		releaseToast,
		runToastAction,
	} from "./toast.svelte";
</script>

<div
	class="toast-container"
	role="status"
	aria-live="polite"
	aria-atomic="true"
>
	{#each getToasts() as toast (toast.id)}
		<!-- Held while pointed at or focused, so an Undo doesn't vanish under the cursor. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="toast"
			onpointerenter={() => holdToast(toast.id)}
			onpointerleave={() => releaseToast(toast.id)}
			onfocusin={() => holdToast(toast.id)}
			onfocusout={() => releaseToast(toast.id)}
			class:error={toast.type === "error"}
			class:info={toast.type === "info"}
			class:success={toast.type === "success"}
		>
			{#if toast.type === "success"}
				<Check size={14} strokeWidth={2.5} />
			{/if}
			<span class="message">{toast.message}</span>
			{#if toast.actions?.length}
				<div class="actions">
					{#each toast.actions as action, i}
						<button class="action" onclick={() => runToastAction(toast.id, i)}>
							{action.label}
						</button>
					{/each}
				</div>
			{/if}
			<button
				class="close"
				onclick={() => dismissToast(toast.id)}
				aria-label="Dismiss notification"
			>
				&#x2715;
			</button>
		</div>
	{/each}
</div>

<style>
	.toast-container {
		position: fixed;
		top: 1rem;
		right: 1rem;
		z-index: 9999;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		pointer-events: none;
	}

	.toast {
		pointer-events: auto;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 1rem;
		border-radius: 6px;
		background: rgba(30, 30, 30, 0.95);
		border: 1px solid var(--line);
		color: var(--text);
		font-size: 0.85rem;
		max-width: min(380px, calc(100vw - 2rem));
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
		animation: slideIn 0.2s ease;
	}

	.toast.error {
		border-color: rgba(192, 80, 80, 0.5);
		color: var(--rec);
	}

	.toast.success {
		border-color: var(--live-dim);
	}

	.toast :global(svg) {
		flex-shrink: 0;
		color: var(--live);
	}

	.message {
		flex: 1;
		min-width: 0;
		line-height: 1.4;
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-shrink: 0;
	}

	.action {
		flex-shrink: 0;
		padding: 0.25rem 0.6rem;
		border: 1px solid var(--text-4);
		border-radius: 4px;
		background: none;
		color: var(--text);
		font-size: 0.75rem;
		font-weight: 600;
		font-family: inherit;
		letter-spacing: 0.03em;
		cursor: pointer;
		transition:
			color 0.15s,
			border-color 0.15s,
			background 0.15s;
	}

	.action:hover {
		color: var(--text);
		border-color: var(--line-hover);
		background: rgba(255, 255, 255, 0.06);
	}

	.close {
		flex-shrink: 0;
		background: none;
		border: none;
		color: var(--text-3);
		cursor: pointer;
		font-size: 0.75rem;
		padding: 0.2rem;
		line-height: 1;
	}

	.close:hover {
		color: var(--text);
	}

	@keyframes slideIn {
		from {
			transform: translateX(100%);
			opacity: 0;
		}
		to {
			transform: translateX(0);
			opacity: 1;
		}
	}
</style>

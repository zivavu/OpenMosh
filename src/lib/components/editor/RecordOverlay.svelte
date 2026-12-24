<script lang="ts">
	import { modalDialog } from "../../actions/modal-dialog";
	import { ExportClock, formatClock } from "../../export-eta";

	interface Props {
		recording: boolean;
		recordProgress: number;
		recordFinalizing: boolean;
		onCancel: () => void;
	}

	let { recording, recordProgress, recordFinalizing, onCancel }: Props =
		$props();

	let clock: ExportClock | null = null;
	let elapsed = $state(0);
	let remaining = $state<number | null>(null);
	const pct = $derived(Math.round(recordProgress * 100));

	$effect(() => {
		if (!recording) return;
		const current = new ExportClock(performance.now());
		clock = current;
		elapsed = 0;
		remaining = null;
		const tick = setInterval(() => {
			const now = performance.now();
			elapsed = current.elapsed(now);
			remaining = recordFinalizing ? null : current.remaining(now);
		}, 500);
		return () => clearInterval(tick);
	});

	$effect(() => {
		if (recording) clock?.report(recordProgress, performance.now());
	});

	// The tab says how far along it is, so a long export can be watched from another tab.
	let pageTitle = "";
	$effect(() => {
		if (!recording) return;
		pageTitle = document.title;
		return () => {
			const finished = recordProgress >= 1;
			document.title = pageTitle;
			if (finished && document.hidden) markDoneUntilSeen(pageTitle);
		};
	});

	$effect(() => {
		if (!recording) return;
		document.title = recordFinalizing
			? `Writing file · ${pageTitle}`
			: `${pct}% · ${pageTitle}`;
	});

	function markDoneUntilSeen(title: string) {
		document.title = `Export done · ${title}`;
		const seen = () => {
			if (document.hidden) return;
			document.title = title;
			document.removeEventListener("visibilitychange", seen);
		};
		document.addEventListener("visibilitychange", seen);
	}
</script>

{#if recording}
	<div class="record-overlay">
		<!-- Modal, so Space or an arrow can't change what's being recorded. -->
		<div
			class="record-modal"
			role="dialog"
			aria-modal="true"
			aria-label="Recording"
			{@attach modalDialog()}
		>
			<p class="record-title">
				<span class="tally" class:steady={recordFinalizing}></span>
				{recordFinalizing ? "Writing file" : "Recording"}
			</p>
			<div class="progress-track" class:finalizing={recordFinalizing}>
				<div
					class="progress-fill"
					style="width: {recordFinalizing
						? '100%'
						: `${recordProgress * 100}%`}"
				></div>
			</div>
			{#if !recordFinalizing}
				<p class="record-pct">
					{pct}%
					<span class="record-time">
						{formatClock(elapsed)}{#if remaining !== null}
							· about {formatClock(remaining)} left{/if}
					</span>
				</p>
			{/if}
			<button class="rec-cancel-btn" onclick={onCancel}>Cancel</button>
		</div>
	</div>
{/if}

<style>
	.record-overlay {
		position: absolute;
		inset: 0;
		z-index: 100;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgba(0, 0, 0, 0.7);
	}

	.record-modal {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.75rem;
		padding: 2rem 3rem;
		background: var(--surface);
		border: 1px solid var(--line-strong);
		border-radius: var(--r-3);
		box-shadow: 0 16px 48px rgba(0, 0, 0, 0.7);
	}

	.record-title {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font-family: var(--font-mono);
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--text);
		letter-spacing: 0.18em;
		text-transform: uppercase;
	}

	/* Tally light: blinks while frames are being captured, steady while writing. */
	.tally {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--rec);
		box-shadow: 0 0 10px rgba(255, 95, 86, 0.9);
		animation: tally-blink 1s steps(1, end) infinite;
	}

	.tally.steady {
		animation: none;
	}

	@keyframes tally-blink {
		0%,
		50% {
			opacity: 1;
		}
		51%,
		100% {
			opacity: 0.25;
		}
	}

	.progress-track {
		width: 200px;
		height: 4px;
		background: rgba(255, 255, 255, 0.07);
		border-radius: 2px;
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		background: var(--rec);
		border-radius: 2px;
		transition: width 0.15s;
	}

	.progress-track.finalizing .progress-fill {
		animation: record-finalize-pulse 1.2s ease-in-out infinite;
	}

	@keyframes record-finalize-pulse {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.65;
		}
	}

	.record-pct {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.2rem;
		font-family: var(--font-mono);
		font-size: 0.72rem;
		color: var(--text-2);
		font-variant-numeric: tabular-nums;
	}

	.record-time {
		color: var(--text-3);
		font-size: 0.66rem;
	}

	.rec-cancel-btn {
		padding: 0.35rem 1.2rem;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-2);
		background: none;
		color: var(--text-2);
		font-family: var(--font-mono);
		font-size: 0.62rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		cursor: pointer;
		transition:
			color 0.15s,
			border-color 0.15s;
	}

	.rec-cancel-btn:hover {
		color: var(--text);
		border-color: var(--line-hover);
	}
</style>

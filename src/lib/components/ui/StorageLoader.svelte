<script lang="ts">
	/* Usage bars being read: rows tear sideways and fill in steps as sizes add up,
	   a read head sweeps across, and chromatic ghosts pop on the tears. Only
	   transform and opacity move, so it stays on the compositor. */

	type Kind = "media" | "tracks" | "proxies" | "work" | "fonts";
	const ROWS: [Kind, number][][] = [
		[
			["media", 34],
			["tracks", 18],
			["work", 9],
		],
		[
			["media", 58],
			["proxies", 12],
		],
		[
			["tracks", 22],
			["media", 26],
			["fonts", 6],
			["work", 14],
		],
		[
			["media", 72],
			["tracks", 8],
		],
		[
			["proxies", 20],
			["media", 30],
			["work", 6],
		],
		[
			["media", 44],
			["fonts", 10],
			["tracks", 24],
		],
	];

	const HEX = "0123456789ABCDEF";
	const hexLine = () =>
		Array.from(
			{ length: 4 },
			() =>
				HEX[(Math.random() * 16) | 0] +
				HEX[(Math.random() * 16) | 0] +
				HEX[(Math.random() * 16) | 0] +
				HEX[(Math.random() * 16) | 0],
		).join(" ");
	const TICKS = Array.from({ length: 8 }, hexLine);
</script>

{#snippet stack(ghost: "" | "c" | "m")}
	<div class="stack" class:ghost={ghost !== ""} data-ghost={ghost}>
		{#each ROWS as row, i (i)}
			<div class="row" style:--i={i}>
				<div class="fill">
					{#each row as [kind, width], j (j)}
						<span class="seg seg--{kind}" style:width="{width}%"></span>
					{/each}
				</div>
			</div>
		{/each}
	</div>
{/snippet}

<div class="loader" role="status" aria-label="Reading storage">
	<div class="card" aria-hidden="true">
		{@render stack("")}
		{@render stack("c")}
		{@render stack("m")}
		<span class="head"></span>
	</div>
	<div class="caption" aria-hidden="true">
		<span class="note">Reading storage<span class="cursor"></span></span>
		<span class="ticker">
			<span class="ticks">
				{#each TICKS as line, i (i)}<span>{line}</span>{/each}
			</span>
		</span>
	</div>
</div>

<style>
	.loader {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding-block: 0.4rem 0.2rem;
		/* A fast read never flashes it. */
		opacity: 0;
		animation: appear 0.12s ease-out 0.14s forwards;
	}

	.card {
		position: relative;
		overflow: hidden;
		padding: 6px 0;
	}
	/* Scanlines over the bars, never animated. */
	.card::after {
		content: "";
		position: absolute;
		inset: 0;
		pointer-events: none;
		background: repeating-linear-gradient(
			0deg,
			rgba(0, 0, 0, 0.32) 0 1px,
			transparent 1px 3px
		);
	}

	.stack {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.stack.ghost {
		position: absolute;
		inset: 6px 0;
		opacity: 0;
		mix-blend-mode: screen;
	}
	.stack[data-ghost="c"] {
		color: #05d9e8;
		animation: ghost-c 0.66s steps(1, end) infinite;
	}
	.stack[data-ghost="m"] {
		color: #ff2a6d;
		animation: ghost-m 0.82s steps(1, end) infinite;
	}
	.ghost .seg {
		background: currentColor;
	}

	.row {
		height: 7px;
		overflow: hidden;
		border-radius: var(--r-1);
		background: var(--sunken);
		animation: rip calc(0.5s + var(--i) * 0.07s) steps(1, end)
			calc(var(--i) * -0.13s) infinite;
	}
	.row:nth-child(even) {
		animation-name: rip-alt;
	}
	.fill {
		display: flex;
		height: 100%;
		transform-origin: left center;
		animation: count calc(1.3s + var(--i) * 0.17s) steps(1, end)
			calc(var(--i) * -0.29s) infinite;
	}
	.seg {
		display: block;
		height: 100%;
	}
	.seg--media {
		background: var(--live);
	}
	.seg--tracks {
		background: var(--mosh);
	}
	.seg--proxies {
		background: var(--start);
	}
	.seg--work {
		background: var(--text-2);
	}
	.seg--fonts {
		background: var(--text-3);
	}

	/* The read head: a full-width box whose left edge is the line. */
	.head {
		position: absolute;
		inset: 0;
		pointer-events: none;
		animation: sweep 1.15s cubic-bezier(0.45, 0, 0.55, 1) infinite;
	}
	.head::before {
		content: "";
		position: absolute;
		top: 0;
		bottom: 0;
		left: 0;
		width: 1px;
		background: var(--text);
		box-shadow: 0 0 8px 1px rgba(255, 255, 255, 0.35);
	}

	.caption {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		font-family: var(--font-mono);
	}
	.note {
		font-size: 0.7rem;
		color: var(--text-3);
	}
	.cursor {
		display: inline-block;
		width: 0.5em;
		height: 0.9em;
		margin-left: 0.25em;
		vertical-align: -0.1em;
		background: var(--text-3);
		animation: blink 0.9s steps(1, end) infinite;
	}
	.ticker {
		height: 1.2em;
		overflow: hidden;
		font-size: 0.62rem;
		line-height: 1.2em;
		color: var(--text-4);
	}
	.ticks {
		display: flex;
		flex-direction: column;
		animation: tick 1.6s steps(8, end) infinite;
	}

	@keyframes appear {
		to {
			opacity: 1;
		}
	}
	@keyframes sweep {
		from {
			transform: translateX(-2%);
		}
		to {
			transform: translateX(101%);
		}
	}
	@keyframes count {
		0% {
			transform: scaleX(0.08);
		}
		18% {
			transform: scaleX(0.31);
		}
		37% {
			transform: scaleX(0.47);
		}
		52% {
			transform: scaleX(0.74);
		}
		71% {
			transform: scaleX(0.88);
		}
		84% {
			transform: scaleX(1);
		}
	}
	@keyframes rip {
		0%,
		31%,
		79% {
			transform: none;
		}
		22% {
			transform: translateX(9px) scaleX(1.05);
		}
		27% {
			transform: translateX(-5px);
		}
		72% {
			transform: translateX(-13px) scaleX(1.07);
		}
	}
	@keyframes rip-alt {
		0%,
		24%,
		68% {
			transform: none;
		}
		13% {
			transform: translateX(-14px) scaleX(1.09);
		}
		19% {
			transform: translateX(7px) scaleX(0.94);
		}
		61% {
			transform: translateX(11px);
		}
	}
	@keyframes ghost-c {
		0%,
		26%,
		74% {
			opacity: 0;
			transform: none;
		}
		20% {
			opacity: 0.55;
			transform: translate(-7px, -1px);
		}
		68% {
			opacity: 0.4;
			transform: translate(-12px, 1px);
		}
	}
	@keyframes ghost-m {
		0%,
		43%,
		91% {
			opacity: 0;
			transform: none;
		}
		36% {
			opacity: 0.5;
			transform: translate(8px, 1px);
		}
		85% {
			opacity: 0.45;
			transform: translate(13px, -1px);
		}
	}
	@keyframes blink {
		50% {
			opacity: 0;
		}
	}
	@keyframes tick {
		to {
			transform: translateY(-100%);
		}
	}
</style>

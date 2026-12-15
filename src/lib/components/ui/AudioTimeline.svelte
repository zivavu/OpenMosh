<script lang="ts">
	import { onDestroy } from "svelte";
	import {
		Pause,
		Play,
		Repeat,
		Volume1,
		Volume2,
		VolumeX,
	} from "lucide-svelte";
	import { formatTime } from "../../audio/audio-utils";
	import { tryGetTimelineStack } from "../../editor/timeline-stack.svelte";
	import type { MixSegment } from "../../mix/plan";
	import LaneWaveform from "../timeline/LaneWaveform.svelte";
	import SpeedControl from "./SpeedControl.svelte";
	import VolumeSlider from "./VolumeSlider.svelte";

	interface Props {
		label: string;
		trackDuration: number;
		trackCurrentTime: number;
		spanStart: number;
		spanEnd: number;
		isPlaying: boolean;
		onPlay: () => void;
		onPause: () => void;
		onSeek: (t: number) => void;
		onSpanStartChange: (t: number) => void;
		onSpanEndChange: (t: number) => void;
		/** Fired once when a handle drag ends, with the new span already applied, so
		 * the editor records one undo entry per drag rather than one per pointermove. */
		onSpanCommit?: () => void;
		outputVolume?: number;
		onVolumeChange?: (v: number) => void;
		speed?: number;
		onSpeedChange?: (s: number) => void;
		loopEnabled?: boolean;
		onToggleLoop?: () => void;
		ariaLabel?: string;
		/** `lane` puts the track on the enclosing TimelineStack's shared axis: it zooms
		 * with every lane, and the stack draws the playhead and owns the transport. */
		layout?: "bar" | "lane";
		/** Optional peak envelope for lane layout; passing `null` holds the lane height while decoding. */
		waveformPeaks?: Float32Array | null;
	}

	let {
		label,
		trackDuration,
		trackCurrentTime,
		spanStart,
		spanEnd,
		isPlaying,
		onPlay,
		onPause,
		onSeek,
		onSpanStartChange,
		onSpanEndChange,
		onSpanCommit,
		outputVolume = 1,
		onVolumeChange,
		speed = 1,
		onSpeedChange,
		loopEnabled = false,
		onToggleLoop,
		ariaLabel = "Timeline",
		layout = "bar",
		waveformPeaks = undefined,
	}: Props = $props();

	// Present whenever this is mounted inside a stack; used only in lane layout, so
	// a bar keeps its own axis even when it sits next to one.
	const enclosingStack = tryGetTimelineStack();
	let stack = $derived(layout === "lane" ? enclosingStack : undefined);

	let timelineTrackEl = $state<HTMLDivElement | undefined>(undefined);
	let seekDragging = $state(false);

	let VolumeIcon = $derived(
		outputVolume === 0 ? VolumeX : outputVolume < 0.5 ? Volume1 : Volume2,
	);

	function laneTrack(node: HTMLElement) {
		return stack?.lane(node);
	}

	/** Absolute time to percent across the track, through the shared view window when
	 * there is one. Off-screen either side once zoomed in, so anything drawn clamps. */
	function pct(time: number): number {
		if (stack) return stack.toPct(time);
		return trackDuration > 0 ? (time / trackDuration) * 100 : 0;
	}

	/** `pct` held inside the lane, so a span starting before the view window
	 * doesn't draw its bar clean across the panel beside the timeline. */
	function clampPct(time: number): number {
		return Math.max(0, Math.min(100, pct(time)));
	}

	function onScreen(time: number): boolean {
		const p = pct(time);
		return p >= 0 && p <= 100;
	}

	let spanL = $derived(clampPct(spanStart));
	let spanR = $derived(clampPct(spanEnd));

	let waveGen = 0;
	let waveformVersion = $state(0);
	$effect(() => {
		waveformPeaks;
		waveformVersion = ++waveGen;
	});
	const waveformSegments = $derived<MixSegment[]>(
		waveformPeaks && trackDuration > 0
			? [
					{
						laneId: "track",
						clipId: "track",
						sourceId: "track",
						drives: true,
						start: 0,
						end: trackDuration,
						offset: 0,
						rate: 1,
						reversed: false,
						gain: 1,
						fade: { start: 0, end: trackDuration, fadeIn: 0, fadeOut: 0 },
					},
				]
			: [],
	);

	let cleanupDrag: (() => void) | null = null;
	onDestroy(() => cleanupDrag?.());

	function timeFromClientX(clientX: number, rect?: DOMRect): number {
		if (stack) return stack.timeAt(clientX);
		const r = rect ?? timelineTrackEl?.getBoundingClientRect();
		if (!r) return 0;
		const x = clientX - r.left;
		const frac = Math.max(0, Math.min(1, x / r.width));
		return frac * trackDuration;
	}

	// The handles are hit-tested by proximity and drawn with pointer-events off,
	// so :hover can't reach them; which handle is live is tracked here instead.
	let hoverHandle = $state<"start" | "end" | null>(null);
	let dragHandle = $state<"start" | "end" | null>(null);
	/** The handle to light up: the dragged one wins, since the pointer wanders off
	 * the grab zone once a drag is under way. */
	let liveHandle = $derived(dragHandle ?? hoverHandle);

	function handleFromClientX(clientX: number): "start" | "end" | null {
		if (!timelineTrackEl || trackDuration === 0) return null;
		const rect = timelineTrackEl.getBoundingClientRect();
		const x = clientX - rect.left;
		const startX = (pct(spanStart) / 100) * rect.width;
		const endX = (pct(spanEnd) / 100) * rect.width;
		const radius = 14;
		if (Math.abs(x - startX) <= radius) return "start";
		if (Math.abs(x - endX) <= radius) return "end";
		return null;
	}

	/** Double-clicking a handle throws it back to its end of the track, so a span
	 * trimmed too far resets without a drag. Same gesture the panel sliders use. */
	function onTimelineDblClick(e: MouseEvent) {
		const handle = handleFromClientX(e.clientX);
		if (!handle) return;
		e.preventDefault();
		if (handle === "start") onSpanStartChange(0);
		else onSpanEndChange(trackDuration);
		onSpanCommit?.();
	}

	function onTimelinePointerDown(e: PointerEvent) {
		if (e.pointerType === "touch") return;
		e.preventDefault();
		const handle = handleFromClientX(e.clientX);
		if (handle) {
			beginHandleDrag(handle, e.clientX);
		} else {
			beginSeekDrag(e.clientX);
		}
	}

	// Scrub while the button stays down, so the playhead drags rather than jumps.
	function beginSeekDrag(startClientX: number) {
		cleanupDrag?.();
		const rect = timelineTrackEl?.getBoundingClientRect();
		dragTrackTo(startClientX, rect);
		seekDragging = true;
		const onMove = (ev: PointerEvent) => {
			ev.preventDefault();
			dragTrackTo(ev.clientX, rect);
		};
		const stop = () => {
			seekDragging = false;
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", stop);
			window.removeEventListener("pointercancel", stop);
			cleanupDrag = null;
		};
		cleanupDrag = stop;
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", stop);
		window.addEventListener("pointercancel", stop);
	}

	/** One drag over the track: in a lane the track is part of the shared axis, so
	 * the default drag moves the start marker. A standalone bar scrubs its clock. */
	function dragTrackTo(clientX: number, rect?: DOMRect) {
		const t = timeFromClientX(clientX, rect);
		if (stack) stack.seekStatic(t);
		else onSeek(t);
	}

	function beginHandleDrag(
		initialHandle: "start" | "end",
		startClientX: number,
	) {
		cleanupDrag?.();
		const rect = timelineTrackEl?.getBoundingClientRect();
		let handle: "start" | "end" = initialHandle;
		dragHandle = handle;
		function applyPosition(clientX: number) {
			const t = timeFromClientX(clientX, rect);
			if (handle === "start") {
				if (t >= spanEnd) {
					// Swapped: start becomes the new end, and the end it passed the new start.
					handle = "end";
					onSpanStartChange(spanEnd);
					onSpanEndChange(Math.min(trackDuration, t));
				} else {
					onSpanStartChange(Math.max(0, t));
				}
			} else {
				if (t <= spanStart) {
					// Swapped: end becomes the new start, and the start it passed the new end.
					handle = "start";
					onSpanEndChange(spanStart);
					onSpanStartChange(Math.max(0, t));
				} else {
					onSpanEndChange(Math.min(trackDuration, t));
				}
			}
			// Follows a swap, so the lit handle is the one under the pointer.
			dragHandle = handle;
		}

		const onMove = (ev: PointerEvent | TouchEvent) => {
			const clientX =
				"touches" in ev ? (ev.touches[0]?.clientX ?? startClientX) : ev.clientX;
			applyPosition(clientX);
		};
		const detach = () => {
			dragHandle = null;
			window.removeEventListener("pointermove", onMove as EventListener);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("touchmove", onMove as EventListener);
			window.removeEventListener("touchend", onUp);
			cleanupDrag = null;
		};
		const onUp = () => {
			detach();
			// One undo entry for the whole drag, recorded on the span it landed on.
			onSpanCommit?.();
		};
		cleanupDrag = detach;
		window.addEventListener("pointermove", onMove as EventListener);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("touchmove", onMove as EventListener, {
			passive: false,
		});
		window.addEventListener("touchend", onUp);
	}

	// Non-passive touchstart on the timeline track: handles seek and handle drag
	// via proximity
	$effect(() => {
		const trackEl = timelineTrackEl;
		if (!trackEl) return;

		let seeking = false;
		const onSeekMove = (ev: TouchEvent) => {
			if (!seeking) return;
			ev.preventDefault();
			const touch = ev.touches[0];
			if (touch) dragTrackTo(touch.clientX);
		};
		const onSeekUp = () => {
			seeking = false;
			window.removeEventListener("touchmove", onSeekMove);
			window.removeEventListener("touchend", onSeekUp);
		};
		const onTrackTouch = (e: TouchEvent) => {
			e.preventDefault();
			const touch = e.touches[0];
			if (!touch) return;
			const handle = handleFromClientX(touch.clientX);
			if (handle) {
				beginHandleDrag(handle, touch.clientX);
			} else {
				seeking = true;
				dragTrackTo(touch.clientX);
				window.addEventListener("touchmove", onSeekMove, { passive: false });
				window.addEventListener("touchend", onSeekUp);
			}
		};
		trackEl.addEventListener("touchstart", onTrackTouch, { passive: false });
		return () => {
			trackEl.removeEventListener("touchstart", onTrackTouch);
			window.removeEventListener("touchmove", onSeekMove);
			window.removeEventListener("touchend", onSeekUp);
		};
	});
</script>

<!-- The track itself, identical either way: only the chrome around it differs.
     The playhead is the stack's job in lane layout, which draws one line through
     every lane rather than one per row. -->
{#snippet trackBody()}
	<div
		class="timeline-track-wrap"
		class:seeking={seekDragging}
		class:over-handle={!!liveHandle}
		class:tl-lane={layout === "lane"}
		bind:this={timelineTrackEl}
		use:laneTrack
		role="slider"
		aria-label={ariaLabel}
		aria-valuenow={isPlaying
			? undefined
			: Math.round(trackCurrentTime * 10) / 10}
		aria-valuemin={0}
		aria-valuemax={trackDuration}
		tabindex="0"
		onpointerdown={(e) => onTimelinePointerDown(e)}
		onpointermove={(e) => {
			if (e.pointerType === "touch" || dragHandle) return;
			hoverHandle = handleFromClientX(e.clientX);
		}}
		onpointerleave={() => (hoverHandle = null)}
		ondblclick={onTimelineDblClick}
	>
		<div
			class="timeline-track"
			class:has-wave={!!stack && waveformPeaks !== undefined}
		>
			<div
				class="timeline-span"
				style="left: {spanL}%; width: {Math.max(0, spanR - spanL)}%"
			></div>
			{#if stack && waveformPeaks}
				<LaneWaveform
					segments={waveformSegments}
					peaksOf={() => waveformPeaks ?? null}
					version={waveformVersion}
				/>
			{/if}
			{#if onScreen(spanStart)}
				<div
					class="timeline-handle timeline-handle-start"
					class:live={liveHandle === "start"}
					class:dragging={dragHandle === "start"}
					style="left: {spanL}%"
					aria-hidden="true"
				></div>
			{/if}
			{#if onScreen(spanEnd)}
				<div
					class="timeline-handle timeline-handle-end"
					class:live={liveHandle === "end"}
					class:dragging={dragHandle === "end"}
					style="left: {spanR}%"
					aria-hidden="true"
				></div>
			{/if}
			{#if layout === "bar"}
				<div
					class="timeline-playhead"
					style="left: {pct(trackCurrentTime)}%"
					aria-hidden="true"
				></div>
			{/if}
		</div>
	</div>
{/snippet}

{#if layout === "lane"}
	<div class="tl-row">
		<div class="tl-gutter audio-gutter">
			<span class="tl-gutter-label">{label}</span>
			{#if onVolumeChange}
				<span class="volume-icon" title="Volume">
					<VolumeIcon size={13} />
				</span>
				<VolumeSlider
					fill
					value={outputVolume}
					oninput={onVolumeChange}
					title="Volume: {Math.round(outputVolume * 100)}%"
				/>
			{/if}
		</div>
		{@render trackBody()}
	</div>
{:else}
	<div class="timeline-bar">
		<span class="timeline-label">{label}</span>
		<button
			class="timeline-play-btn"
			onclick={isPlaying ? onPause : onPlay}
			title={isPlaying ? "Pause" : "Play"}
		>
			{#if isPlaying}
				<Pause size={14} fill="currentColor" stroke="none" />
			{:else}
				<Play size={14} fill="currentColor" stroke="none" />
			{/if}
		</button>
		{#if onToggleLoop}
			<button
				class="timeline-play-btn timeline-loop-btn"
				class:loop-on={loopEnabled}
				onclick={onToggleLoop}
				title={loopEnabled ? "Loop: on" : "Loop: off"}
				aria-pressed={loopEnabled}
			>
				<Repeat size={13} />
			</button>
		{/if}
		<span class="timeline-time">{formatTime(trackCurrentTime)}</span>
		{@render trackBody()}
		<span class="timeline-time">{formatTime(spanEnd)}</span>
		{#if onSpeedChange}
			<SpeedControl {speed} {onSpeedChange} />
		{/if}
		{#if onVolumeChange}
			<span class="volume-icon" title="Volume">
				<VolumeIcon size={13} />
			</span>
			<VolumeSlider
				value={outputVolume}
				oninput={onVolumeChange}
				title="Volume: {Math.round(outputVolume * 100)}%"
			/>
		{/if}
	</div>
{/if}

<style>
	.timeline-bar {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.75rem;
		background: rgba(18, 18, 18, 0.9);
		border-top: 1px solid var(--line);
		user-select: none;
	}

	.timeline-label {
		font-size: 0.55rem;
		font-weight: 700;
		letter-spacing: 0.07em;
		color: var(--text-4);
		min-width: 1.6rem;
		text-align: center;
		flex-shrink: 0;
	}

	.timeline-play-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: 1px solid var(--line-strong);
		border-radius: 6px;
		background: rgba(30, 30, 30, 0.9);
		color: var(--text-2);
		cursor: pointer;
		transition:
			color 0.15s,
			border-color 0.15s,
			background 0.15s;
		flex-shrink: 0;
	}

	.timeline-play-btn:hover {
		color: var(--text);
		border-color: var(--line-hover);
		background: rgba(255, 255, 255, 0.06);
	}

	.timeline-loop-btn.loop-on {
		color: var(--text);
		border-color: var(--text-4);
		background: rgba(255, 255, 255, 0.12);
	}

	.timeline-time {
		font-size: 0.7rem;
		color: var(--text-3);
		min-width: 2.2rem;
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
	}

	.timeline-track-wrap {
		flex: 1;
		min-width: 0;
		cursor: pointer;
		outline: none;
	}

	/* A lane is a window onto a zoomed axis, so nothing may paint outside it. The
	   standalone bar keeps the visible overflow its handles are drawn with. */
	.timeline-track-wrap.tl-lane {
		overflow: hidden;
		border-radius: 4px;
		/* Below the scrolling lane list: as narrow as its lanes, or the axis stretches. */
		margin-right: var(--tl-vscroll, 0px);
	}

	.timeline-track-wrap.seeking {
		cursor: grabbing;
	}

	.timeline-track-wrap.over-handle {
		cursor: ew-resize;
	}

	.timeline-track-wrap:focus-visible {
		outline: 1px solid var(--text-4);
		outline-offset: 2px;
	}

	.timeline-track {
		position: relative;
		height: 20px;
		background: var(--raised);
		border-radius: 4px;
		overflow: visible;
		user-select: none;
	}

	.timeline-track.has-wave {
		height: 30px;
		--clip-fg: var(--live);
	}

	.timeline-span {
		position: absolute;
		top: 0;
		bottom: 0;
		background: rgba(255, 255, 255, 0.12);
		border-radius: 4px;
		pointer-events: none;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
	}

	.timeline-playhead {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 2px;
		background: #888;
		margin-left: -1px;
		z-index: 2;
		pointer-events: none;
	}

	/* Drawn inside the span rather than straddling its edge: a lane clips to its
	   window, so a centred handle lost its outer half whenever the span reached
	   either end of the track. Inset, the whole grip is always on screen. */
	.timeline-handle {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 9px;
		background: #4a4a56;
		z-index: 2;
		pointer-events: none;
		transition:
			background var(--t-fast),
			box-shadow var(--t-fast);
	}

	.timeline-handle-start {
		border-radius: 4px 0 0 4px;
	}

	.timeline-handle-end {
		margin-left: -9px;
		border-radius: 0 4px 4px 0;
	}

	/* Two grip lines, so it reads as something to drag rather than a boundary. */
	.timeline-handle::after {
		content: "";
		position: absolute;
		inset: 5px 3px;
		border-left: 1px solid var(--text-2);
		border-right: 1px solid var(--text-2);
		transition: border-color var(--t-fast);
	}

	/* Lit by proximity rather than :hover: the handles take no pointer events,
	   since the track hit-tests them by distance. */
	.timeline-handle.live,
	.timeline-handle.dragging {
		background: var(--live);
		box-shadow: 0 0 0 1px var(--live-dim);
	}

	.timeline-handle.live::after,
	.timeline-handle.dragging::after {
		border-color: rgba(10, 10, 12, 0.55);
	}

	.timeline-handle.dragging {
		transition: none;
	}

	.volume-icon {
		display: flex;
		align-items: center;
		color: var(--text-3);
		flex-shrink: 0;
		margin-right: -0.2rem;
	}

	/* The gutter is a fixed column, so anything short of 150px leaves slack. Let
	   the slider take it, with the icon pinned to the far edge. */
	.audio-gutter {
		gap: 0.4rem;
	}

	@media (max-width: 800px) {
		.volume-icon {
			display: none;
		}

		.timeline-bar {
			gap: 0.25rem;
		}
	}
</style>

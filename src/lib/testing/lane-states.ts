/** The editor's media, text and FX lane states, built as the editor builds them, for
 * tests of the classes that take them as a host. */

import { ChainTimelineState } from "../editor/chain-timeline-state.svelte";
import { FxLaneState } from "../editor/fx-lane-state.svelte";
import type { FxLane, FxLaneSettings } from "../editor/fx-lanes";
import type { MoshOptions } from "../editor/mosh";
import type { SequenceMixer } from "../mix/mixer.svelte";
import { mediaTimelineOps, textTimelineOps } from "../editor/timeline-ops";
import {
	EMPTY_MEDIA_TIMELINE,
	type MediaLane,
	type MediaTimeline,
} from "../media/types";
import type { AudioLane } from "../mix/types";
import {
	EMPTY_TEXT_TIMELINE,
	type TextLane,
	type TextTimeline,
} from "../text/types";

export const TEST_MOSH_OPTIONS: MoshOptions = {
	moshMin: 2,
	moshMax: 3,
	randomizeOrder: true,
	moshAudioLink: false,
	moshAudioLinkStrength: 0,
	hasAudio: false,
};

const chainHost = {
	moshOptions: () => TEST_MOSH_OPTIONS,
	rollAlive: (roll: () => void) => roll(),
};

export function laneStates(
	lanes: {
		media?: MediaLane[];
		audio?: AudioLane[];
		text?: TextLane[];
		fx?: FxLane[];
	} = {},
) {
	const media = new ChainTimelineState(
		{
			...EMPTY_MEDIA_TIMELINE,
			lanes: lanes.media ?? [],
			audioLanes: lanes.audio ?? [],
		} as MediaTimeline,
		mediaTimelineOps(() => false),
		chainHost,
	);
	const text = new ChainTimelineState(
		{ ...EMPTY_TEXT_TIMELINE, lanes: lanes.text ?? [] } as TextTimeline,
		textTimelineOps,
		chainHost,
	);
	const fx = new FxLaneState({
		active: () => true,
		moshOptions: () => TEST_MOSH_OPTIONS,
		newLaneSettings: () => undefined as unknown as FxLaneSettings,
		duration: () => 20,
		newLaneZ: () => 0,
		rollAlive: chainHost.rollAlive,
	});
	fx.lanes = lanes.fx ?? [];
	return { media, text, fx };
}

/** The transport's length and span rules, without the audio graph. */
export function fakeMixer(duration: number) {
	return {
		duration,
		spanStart: 0,
		spanEnd: duration,
		currentTime: 0,
		setDuration(d: number) {
			const wasFull = this.spanEnd >= this.duration - 1e-6;
			this.duration = Math.max(0, d);
			if (wasFull) this.spanEnd = this.duration;
			this.spanEnd = Math.min(this.spanEnd, this.duration);
			this.spanStart = Math.min(this.spanStart, this.spanEnd);
			if (this.currentTime > this.duration) this.currentTime = this.duration;
		},
		seek(t: number) {
			this.currentTime = t;
		},
		asMixer() {
			return this as unknown as SequenceMixer;
		},
	};
}

import { chainHasKeys } from "../effects/param-keys";
import type { EffectInstance } from "../effects/types";
import { hasLaneKeys } from "../media/lane-keys";
import type { MediaLane } from "../media/types";

type ChainLane = { clips: { effects: EffectInstance[] }[] };

/** Whether any clip's chain or any media layer's placement holds a key. */
export function timelineHasKeys(
	mediaLanes: (Pick<MediaLane, "keys" | "keyLinks"> & ChainLane)[],
	chainLanes: ChainLane[],
): boolean {
	return (
		mediaLanes.some(hasLaneKeys) ||
		[...mediaLanes, ...chainLanes].some((lane) =>
			lane.clips.some((clip) => chainHasKeys(clip.effects)),
		)
	);
}

/** A chain clip's effects and how they roll, lifted off one clip onto another. */

import { cloneEffectInstance } from "../effects";
import type { ChainClip } from "./chain-clip";

/** The chain and how it rolls: a clip minus its span. */
export type CopiedChain = Omit<ChainClip, "id" | "start" | "end">;

/** The chain and its rolling, cloned so the copy outlives the source. */
export function captureChain(src: ChainClip): CopiedChain {
	return {
		label: src.label,
		mode: src.mode,
		presetName: src.presetName,
		modified: src.modified,
		// Cloned on the way in as well as out, so the copy survives the source being edited.
		effects: src.effects.map(cloneEffectInstance),
		intervalSec: src.intervalSec,
		intervalBeats: src.intervalBeats,
		seed: src.seed,
	};
}

/** Overwrite what a clip does, keeping what it *is*: its id, its span. */
export function applyChainTo<C extends ChainClip>(
	clip: C,
	chain: CopiedChain,
): C {
	return {
		...clip,
		label: chain.label,
		mode: chain.mode ?? "static",
		presetName: chain.presetName,
		modified: chain.modified,
		effects: chain.effects,
		intervalSec: chain.intervalSec,
		intervalBeats: chain.intervalBeats,
		seed: chain.seed,
	};
}

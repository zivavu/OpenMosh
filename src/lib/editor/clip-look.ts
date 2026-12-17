/** A clip's look: what Ctrl+V gives clips already selected, on any lane kind. Each
 * kind takes the parts it has (effects, fades, volume) and keeps what the clip shows:
 * its media, words or sound. */

import type { EffectInstance } from "../effects";
import { isGeneratorEffect } from "../generators/live";
import type { MediaClip } from "../media/types";
import type { AudioClip } from "../mix/types";
import { isTextMotionEffect } from "../text/motion";
import type { TextClip } from "../text/types";
import { pasteOntoClips } from "../timeline/clip-clipboard";
import type { ClipLane, TimelineClip } from "../timeline/clips";
import type { FadeCurve } from "../timeline/fade-curve";
import { cloneChainEffects, type ChainClip } from "./chain-clip";
import {
	applyChainTo,
	captureChain,
	type CopiedChain,
} from "./chain-clipboard";
import { latestCopy, markCopied } from "./copy-stamp";
import type { FxClip } from "./fx-lanes";

export interface ClipLook {
	/** Absent on clips without effects (audio). */
	chain?: CopiedChain;
	fadeInSec?: number;
	fadeOutSec?: number;
	fadeCurve?: FadeCurve;
	/** Only from clips with a volume; absent there means full. */
	sound?: { gain?: number };
}

class LookClipboard {
	looks: ClipLook[] = [];
	stamp = 0;

	/** Fill from a copy, in time order; the stamp is the copy's (see copy-stamp.ts). */
	copy(looks: ClipLook[]): number {
		this.looks = looks;
		this.stamp = markCopied();
		return this.stamp;
	}

	get isLatest(): boolean {
		return this.looks.length > 0 && latestCopy() === this.stamp;
	}
}

export const lookClipboard = new LookClipboard();

/** Put the picked clips' looks on the clipboard, in time order; the copy's stamp,
 * or 0 when none of them were found. */
export function copyLooks<C extends TimelineClip>(
	lanes: readonly ClipLane<C>[],
	clipIds: readonly string[],
	lookOfClip: (clip: C) => ClipLook,
): number {
	const ids = new Set(clipIds);
	const clips = lanes
		.flatMap((l) => l.clips.filter((c) => ids.has(c.id)))
		.sort((a, b) => a.start - b.start);
	return clips.length > 0 ? lookClipboard.copy(clips.map(lookOfClip)) : 0;
}

/** Give the picked clips the copied looks, in time order; a shorter copy repeats. */
export function pasteLooks<
	C extends TimelineClip,
	L extends ClipLane<C> & { id: string; z?: number },
>(lanes: L[], clipIds: string[], apply: (clip: C, look: ClipLook) => C): L[] {
	return pasteOntoClips<C, L, ClipLook>(
		lanes,
		clipIds,
		lookClipboard.looks,
		apply,
	);
}

/** What Ctrl+V does on one lane kind. Picked clips take the copy's look, unless
 * they are the copy itself; with nothing picked anywhere, whole clips land. */
export function pasteAction(
	selected: readonly string[],
	copiedIds: ReadonlySet<string>,
	clipsStamp: number,
	anySelected: boolean,
): "clips" | "look" | null {
	const clipsLatest = clipsStamp > 0 && latestCopy() === clipsStamp;
	if (selected.length > 0) {
		if (clipsLatest && selected.every((id) => copiedIds.has(id)))
			return "clips";
		return lookClipboard.isLatest ? "look" : null;
	}
	return clipsLatest && !anySelected ? "clips" : null;
}

const fadesOf = (c: Omit<ClipLook, "chain" | "sound">): ClipLook => ({
	fadeInSec: c.fadeInSec,
	fadeOutSec: c.fadeOutSec,
	fadeCurve: c.fadeCurve,
});

export const lookOf = {
	media: (c: MediaClip): ClipLook => ({
		chain: captureChain(c),
		...fadesOf(c),
		sound: { gain: c.gain },
	}),
	text: (c: TextClip): ClipLook => ({ chain: captureChain(c), ...fadesOf(c) }),
	fx: (c: FxClip): ClipLook => ({
		chain: captureChain(c),
		fadeInSec: c.fadeSec,
		fadeOutSec: c.fadeSec,
		fadeCurve: c.fadeCurve,
	}),
	audio: (c: AudioClip): ClipLook => ({
		...fadesOf(c),
		sound: { gain: c.gain },
	}),
};

/** The copied effects over a clip's own picture: a live generator's settings stay
 * the clip's, and a text motion only crosses between text clips. */
function lookEffects(
	own: EffectInstance[],
	copied: EffectInstance[],
	takesMotion: boolean,
): EffectInstance[] {
	const motion = takesMotion && copied.some((e) => isTextMotionEffect(e.defId));
	const kept = own.filter(
		(e) =>
			isGeneratorEffect(e.defId) || (isTextMotionEffect(e.defId) && !motion),
	);
	const pasted = copied.filter(
		(e) =>
			!isGeneratorEffect(e.defId) &&
			(takesMotion || !isTextMotionEffect(e.defId)),
	);
	return [...kept, ...cloneChainEffects(pasted)];
}

function withChain<C extends ChainClip>(
	clip: C,
	look: ClipLook,
	takesMotion = false,
): C {
	if (!look.chain) return clip;
	return applyChainTo(clip, {
		...look.chain,
		effects: lookEffects(clip.effects, look.chain.effects, takesMotion),
	});
}

const gainOf = (look: ClipLook) =>
	look.sound ? { gain: look.sound.gain } : {};

export const applyLook = {
	media: (c: MediaClip, look: ClipLook): MediaClip => ({
		...withChain(c, look),
		...fadesOf(look),
		...gainOf(look),
	}),
	text: (c: TextClip, look: ClipLook): TextClip => ({
		...withChain(c, look, true),
		...fadesOf(look),
	}),
	/** An fx clip has one fade for both edges: the longer of the two. */
	fx: (c: FxClip, look: ClipLook): FxClip => {
		const fade = Math.max(look.fadeInSec ?? 0, look.fadeOutSec ?? 0);
		return {
			...withChain(c, look),
			fadeSec: fade > 0 ? fade : undefined,
			fadeCurve: look.fadeCurve,
		};
	},
	audio: (c: AudioClip, look: ClipLook): AudioClip => ({
		...c,
		...fadesOf(look),
		...gainOf(look),
	}),
};

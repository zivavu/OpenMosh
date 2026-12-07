/** What every chain clip shares: mode, spacings, seeded roll and labels. */

import {
	cloneEffectInstance,
	getDefinition,
	loadInitialEffects,
	type EffectInstance,
} from "../effects";
import { generateMosh, type MoshOptions } from "./mosh";
import { isMaskEffect } from "../effects/catalog/mask";
import { isGeneratorEffect } from "../generators/live";
import { mulberry32 } from "../rng";

export type ChainMode = "static" | "interval";

export const DEFAULT_INTERVAL_SEC = 0.25;

/** Re-roll spacings offered once a BPM is known, as divisions of a beat. */
export const BEAT_INTERVALS: { beats: number; label: string }[] = [
	{ beats: 0.03125, label: "1/32 beat" },
	{ beats: 0.0625, label: "1/16 beat" },
	{ beats: 0.125, label: "1/8 beat" },
	{ beats: 0.25, label: "1/4 beat" },
	{ beats: 0.5, label: "1/2 beat" },
	{ beats: 1, label: "every beat" },
];

/** Compact wording for a re-roll spacing, for timeline labels. */
export function intervalLabel(
	intervalSec: number | undefined,
	intervalBeats?: number | null,
): string {
	if (intervalBeats) {
		if (intervalBeats >= 1) {
			return `${intervalBeats} beat${intervalBeats === 1 ? "" : "s"}`;
		}
		return `1/${Math.round(1 / intervalBeats)} beat`;
	}
	const sec = intervalSec ?? DEFAULT_INTERVAL_SEC;
	// Number() drops the padding zeros toFixed adds to whole values.
	return `${Number(sec.toFixed(3))}s`;
}

/** Seconds between re-rolls for a beat spacing at `bpm`. */
export function beatsToSeconds(beats: number, bpm: number): number {
	if (bpm <= 0) return DEFAULT_INTERVAL_SEC;
	return (60 / bpm) * beats;
}

export function randomSeed(): number {
	return Math.floor(Math.random() * 0x7fffffff);
}

/** Run fn with Math.random temporarily replaced by a seeded PRNG. */
export function withSeededRandom<T>(seed: number, fn: () => T): T {
	const original = Math.random;
	Math.random = mulberry32(seed);
	try {
		return fn();
	} finally {
		Math.random = original;
	}
}

/** Fresh all-disabled effect list (respects hidden effects). */
export function cleanEffects(): EffectInstance[] {
	return loadInitialEffects();
}

/** Label for a hand-built chain: what it switches on. */
export function handBuiltLabel(effects: EffectInstance[]): string {
	const on = effects.filter((e) => e.enabled && !isGeneratorEffect(e.defId));
	if (on.length === 0) return "clean";
	const first = (getDefinition(on[0].defId)?.name ?? on[0].defId).toLowerCase();
	return on.length === 1 ? first : `${first} +${on.length - 1}`;
}

/** True when a span's label is auto-derived from its chain, not a preset name or mosh. */
export function isHandBuiltLabel(span: {
	label: string;
	presetName?: string;
}): boolean {
	return !span.presetName && span.label !== "mosh" && span.label !== "auto";
}

/** Kept through a roll or a preset Fill: what the user locked, and Masks in use.
 * A Clear keeps only what's locked. */
export function isHeld(e: EffectInstance): boolean {
	return !!e.locked || (isMaskEffect(e) && e.enabled);
}

export function isLocked(e: EffectInstance): boolean {
	return !!e.locked;
}

/** A fresh chain that keeps `from`'s held effects as they are, where they sat. */
export function keepLocked(
	fresh: EffectInstance[],
	from: EffectInstance[],
	held: (e: EffectInstance) => boolean = isHeld,
): EffectInstance[] {
	if (!from.some(held)) return fresh;
	const byDef = new Map(fresh.map((e) => [e.defId, e]));
	for (const e of from) if (held(e)) byDef.delete(e.defId);
	const out: EffectInstance[] = [];
	for (const e of from) {
		if (held(e)) {
			out.push(cloneEffectInstance(e));
			continue;
		}
		const f = byDef.get(e.defId);
		if (!f) continue;
		out.push(f);
		byDef.delete(e.defId);
	}
	return [...out, ...byDef.values()];
}

/** A mosh from the history under the locks set now: what's locked stays as it is,
 * where it sits, and nothing else comes back locked. */
export function withLocksFrom(
	stored: EffectInstance[],
	current: EffectInstance[],
): EffectInstance[] {
	if (!current.some(isLocked) && !stored.some(isLocked)) return stored;
	// Each locked effect takes the place of its own copy in the stored mosh, or of one of
	// the same kind: a roll clones what's locked under a new id, so a generator stepped back
	// to would otherwise come back twice.
	const replaced = new Set<EffectInstance>();
	for (const lock of current.filter(isLocked)) {
		const own =
			stored.find((e) => e.instanceId === lock.instanceId) ??
			stored.find((e) => e.defId === lock.defId && !replaced.has(e));
		if (own) replaced.add(own);
	}
	const out = stored
		.filter((e) => !replaced.has(e))
		.map((e) => (e.locked ? { ...e, locked: false } : e));
	current.forEach((e, i) => {
		if (!e.locked) return;
		const kept = { ...cloneEffectInstance(e), instanceId: e.instanceId };
		out.splice(Math.min(i, out.length), 0, kept);
	});
	return out;
}

/** A preset's chain, in its own order, with `from`'s held effects back where they sat. */
export function keepLockedInPreset(
	fresh: EffectInstance[],
	from: EffectInstance[],
): EffectInstance[] {
	if (!from.some(isHeld)) return fresh;
	const heldDefs = new Set(from.filter(isHeld).map((e) => e.defId));
	const out = fresh.filter((e) => !heldDefs.has(e.defId));
	from.forEach((e, i) => {
		if (isHeld(e))
			out.splice(Math.min(i, out.length), 0, cloneEffectInstance(e));
	});
	return out;
}

/** `next` under the instance ids `prev` gave the same effects, so a chain's panel
 * updates its rows in place rather than rebuilding every one. */
export function withInstanceIdsFrom(
	next: EffectInstance[],
	prev: EffectInstance[],
): EffectInstance[] {
	const ids = new Map<string, string[]>();
	for (const e of prev) {
		const free = ids.get(e.defId);
		if (free) free.push(e.instanceId);
		else ids.set(e.defId, [e.instanceId]);
	}
	return next.map((e) => {
		const id = ids.get(e.defId)?.shift();
		return id ? { ...e, instanceId: id } : e;
	});
}

/** Deterministic mosh roll: same seed + options → same effects. Effects locked in
 * `keep` ride through it untouched. */
export function rollEffects(
	seed: number,
	options: MoshOptions,
	keep: EffectInstance[] = [],
): EffectInstance[] {
	const effects = keepLocked(loadInitialEffects(), keep);
	withSeededRandom(seed, () => generateMosh(effects, options));
	return effects;
}

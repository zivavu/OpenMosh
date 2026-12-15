/** Cycled sliders on an effect chain: setting, reading back and sampling them. */

import { getRangeParam } from "./hydrate";
import {
	cycleValueAt,
	normalizeCycleLink,
	type CycleClock,
	type CycleLink,
} from "./cycle";
import type { EffectInstance } from "./types";

export function hasCycleLinks(effect: EffectInstance): boolean {
	const links = effect.cycleLinks;
	if (!links) return false;
	for (const _ in links) return true;
	return false;
}

export function chainHasCycles(effects: EffectInstance[]): boolean {
	return effects.some(hasCycleLinks);
}

/** The effect with `link` on the param, or without one for null. */
export function setCycleLink(
	effect: EffectInstance,
	paramKey: string,
	link: CycleLink | null,
): EffectInstance {
	const next = { ...effect.cycleLinks };
	if (link) next[paramKey] = link;
	else delete next[paramKey];
	const { cycleLinks: _, ...rest } = effect;
	return Object.keys(next).length > 0 ? { ...rest, cycleLinks: next } : rest;
}

/** Writes each cycled slider's value at `at` into `values`. */
export function writeCycleValues(
	effect: EffectInstance,
	values: EffectInstance["values"],
	at: number,
	clock: CycleClock,
): void {
	const links = effect.cycleLinks;
	if (!links) return;
	for (const key in links) {
		const param = getRangeParam(effect.defId, key);
		if (param) values[key] = cycleValueAt(links[key], param, at, clock);
	}
}

/** The chain at `at` seconds on the timeline: as is without cycles, otherwise copies
 * holding the cycled values, instance ids kept for the renderer's per-effect state. */
export function chainAtCycleTime(
	effects: EffectInstance[],
	at: number,
	clock: CycleClock,
): EffectInstance[] {
	let out: EffectInstance[] | null = null;
	for (let i = 0; i < effects.length; i++) {
		const e = effects[i];
		if (!hasCycleLinks(e)) {
			if (out) out[i] = e;
			continue;
		}
		if (!out) out = effects.slice();
		const values = { ...e.values };
		writeCycleValues(e, values, at, clock);
		out[i] = { ...e, values };
	}
	return out ?? effects;
}

/** Cycles survive only on params that are still sliders. */
export function hydrateCycleLinks(
	defId: string,
	raw: unknown,
): Record<string, CycleLink> | undefined {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const kept: Record<string, CycleLink> = {};
	for (const [key, link] of Object.entries(raw as Record<string, unknown>)) {
		const param = getRangeParam(defId, key);
		const read = param && normalizeCycleLink(link, param);
		if (read) kept[key] = read;
	}
	return Object.keys(kept).length > 0 ? kept : undefined;
}

export function copyCycleLinks(
	links: Record<string, CycleLink>,
): Record<string, CycleLink> {
	return Object.fromEntries(
		Object.entries(links).map(([k, l]) => [k, { ...l }]),
	);
}

export * from "./types";
export { getDefinition } from "./hydrate";
export { isParamVisible } from "./visibility";
export { EFFECT_DEFINITIONS } from "./definitions";
export {
	loadPresets,
	savePreset,
	updatePreset,
	deletePreset,
	restorePreset,
	isPresetsChange,
	applyPreset,
	presetChainKey,
	normalizePresetName,
	PRESET_NAME_MAX_LENGTH,
	presetsToFile,
	presetFileName,
	parsePresetFile,
	importPresets,
} from "./presets";

import type { EffectDefinition, EffectInstance, VolumeLink } from "./types";
import { generateId } from "./types";
import { EFFECT_DEFINITIONS } from "./definitions";
import { hydrateEffects } from "./hydrate";
import { readJson } from "../storage";
import { copyKeyLinks, copyParamKeys } from "./param-keys";
import { copyCycleLinks } from "./cycle-links";

export function createEffectInstance(def: EffectDefinition): EffectInstance {
	return {
		instanceId: generateId(),
		defId: def.id,
		enabled: false,
		locked: false,
		expanded: false,
		values: Object.fromEntries(def.params.map((p) => [p.key, p.defaultValue])),
		volumeLinks: undefined,
	};
}

export function cloneEffectInstance(e: EffectInstance): EffectInstance {
	return {
		...e,
		instanceId: generateId(),
		values: { ...e.values },
		volumeLinks: e.volumeLinks ? { ...e.volumeLinks } : undefined,
		...(e.keys && { keys: copyParamKeys(e.keys) }),
		...(e.keyLinks && { keyLinks: copyKeyLinks(e.keyLinks) }),
		...(e.cycleLinks && { cycleLinks: copyCycleLinks(e.cycleLinks) }),
	};
}

export const HIDDEN_EFFECTS_KEY = "openmosh-hidden-effects";
/** Whether the effects panel lists live effects first. */
export const LIVE_FIRST_KEY = "openmosh-live-first";

/** Read defensively: a backup writes this key as it found it. */
export function hiddenEffectIds(): Set<string> {
	const stored = readJson<unknown>(HIDDEN_EFFECTS_KEY, null);
	return new Set(
		Array.isArray(stored)
			? stored.filter((id): id is string => typeof id === "string")
			: [],
	);
}

/** The chain without effects the user hid, so an undo can't bring one back. */
export function withoutHiddenEffects(
	effects: EffectInstance[],
	hidden = hiddenEffectIds(),
): EffectInstance[] {
	return effects.some((e) => hidden.has(e.defId))
		? effects.filter((e) => !hidden.has(e.defId))
		: effects;
}

/** `withoutHiddenEffects` over every clip's chain on these lanes. */
export function lanesWithoutHiddenEffects<
	L extends { clips: { effects: EffectInstance[] }[] },
>(lanes: L[]): L[] {
	const hidden = hiddenEffectIds();
	if (hidden.size === 0) return lanes;
	return lanes.map((l) => ({
		...l,
		clips: l.clips.map((c) => ({
			...c,
			effects: withoutHiddenEffects(c.effects, hidden),
		})),
	}));
}

export function loadInitialEffects(): EffectInstance[] {
	const hidden = readJson<string[] | null>(HIDDEN_EFFECTS_KEY, null);
	if (!Array.isArray(hidden))
		return EFFECT_DEFINITIONS.map(createEffectInstance);
	const hiddenIds = new Set(hidden);
	return EFFECT_DEFINITIONS.filter((def) => !hiddenIds.has(def.id)).map(
		createEffectInstance,
	);
}

/** Append a disabled instance for every effect the chain lacks, unless the user
 * hid it. Without this, effects added after a chain was saved surface as hidden. */
function addNewEffects(effects: EffectInstance[]): EffectInstance[] {
	const hidden = hiddenEffectIds();
	const present = new Set(effects.map((e) => e.defId));
	const added = EFFECT_DEFINITIONS.filter(
		(def) => !present.has(def.id) && !hidden.has(def.id),
	).map(createEffectInstance);
	return added.length > 0 ? [...effects, ...added] : effects;
}

/** hydrateEffects, then the effects the chain predates. */
export function restoreEffects(saved: unknown): EffectInstance[] {
	return addNewEffects(hydrateEffects(saved));
}

export function setVolumeLink(
	effects: EffectInstance[],
	index: number,
	paramKey: string,
	link: VolumeLink | null,
): EffectInstance[] {
	const e = effects[index];
	const nextLinks = e.volumeLinks ? { ...e.volumeLinks } : {};
	if (link === null) {
		delete nextLinks[paramKey];
	} else {
		nextLinks[paramKey] = link;
	}
	return effects.map((eff, i) =>
		i === index ? { ...eff, volumeLinks: nextLinks } : eff,
	);
}

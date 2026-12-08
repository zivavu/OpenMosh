import type { EffectInstance, ParamKeys, Preset, VolumeLink } from "./types";
import {
	copyKeyLinks,
	copyParamKeys,
	hydrateKeyLinks,
	hydrateParamKeys,
} from "./param-keys";
import type { KeyLink } from "../key-groups";
import type { CycleLink } from "./cycle";
import { copyCycleLinks, hydrateCycleLinks } from "./cycle-links";
import { generateId } from "./types";
import { getDefinition, hydrateLinks, hydrateValues } from "./hydrate";
import { reportRemovedEffect } from "./load-report";
import { STARTER_PRESETS } from "./starter-presets";
import { isCarrierEffect } from "./carriers";
import { unlinkedValues } from "./visibility";
import { readJson, readRaw, writeJson, writeRaw } from "../storage";
import { records } from "../records";

const PRESETS_KEY = "openmosh-presets";
/** Set once the starter presets have been written, so deleting them sticks. */
const SEEDED_KEY = "openmosh-presets-seeded";

export function loadPresets(): Preset[] {
	const stored = readJson<unknown>(PRESETS_KEY, null);
	if (stored !== null) return withoutRemovedEffects(stored);
	// First run: seed the starters as ordinary, editable user presets. Guarded by
	// its own key so a user who deletes them all doesn't get them back.
	if (readRaw(SEEDED_KEY) === null) {
		writeRaw(SEEDED_KEY, "1");
		writeJson(PRESETS_KEY, STARTER_PRESETS);
		return structuredClone(STARTER_PRESETS) as Preset[];
	}
	return [];
}

/** Drops effects OpenMosh no longer has, and a preset left with none, for good. A
 * damaged entry goes the same way rather than taking the whole list down with it. */
function withoutRemovedEffects(stored: unknown): Preset[] {
	let changed = !Array.isArray(stored);
	const kept: Preset[] = [];
	for (const preset of records<Preset>(stored)) {
		if (typeof preset.name !== "string" || !Array.isArray(preset.effects)) {
			changed = true;
			continue;
		}
		const all = records<Preset["effects"][number]>(preset.effects);
		if (all.length !== preset.effects.length) changed = true;
		const effects = all.filter((e): e is Preset["effects"][number] => {
			if (typeof e.defId === "string" && getDefinition(e.defId)) return true;
			if (e.enabled && typeof e.defId === "string")
				reportRemovedEffect(e.defId);
			changed = true;
			return false;
		});
		if (effects.length > 0 || preset.effects.length === 0)
			kept.push({ ...(preset as Preset), effects });
	}
	if (changed) writeJson(PRESETS_KEY, kept);
	return kept;
}

/** Names only ever render in narrow one-line rows. */
export const PRESET_NAME_MAX_LENGTH = 40;

export function normalizePresetName(name: string): string {
	return name.trim().slice(0, PRESET_NAME_MAX_LENGTH).trim();
}

/** A spread alone leaves every link object shared with the chain it came from. */
function copyLinks(
	links: Record<string, VolumeLink>,
): Record<string, VolumeLink> {
	return Object.fromEntries(
		Object.entries(links).map(([key, link]) => [key, { ...link }]),
	);
}

/** Thrown when the browser's storage has no room for the preset list. */
export class PresetStorageFull extends Error {
	constructor() {
		super(PRESET_STORAGE_FULL);
	}
}

const PRESET_STORAGE_FULL =
	"The browser's storage is full, so this preset wasn't saved. A smaller mask image might fit.";

function writePresets(presets: Preset[]): void {
	if (!writeJson(PRESETS_KEY, presets)) throw new PresetStorageFull();
}

/** Equal while a chain still runs what a preset set. Skips what the audio tick
 * writes to linked params, which would change it on every frame of playback. */
export function presetChainKey(effects: EffectInstance[]): string {
	return JSON.stringify(
		effects
			.filter((e) => e.enabled)
			.map((e) => {
				const values = unlinkedValues(e);
				for (const key of Object.keys(e.keys ?? {})) delete values[key];
				for (const key of Object.keys(e.keyLinks ?? {})) delete values[key];
				for (const key of Object.keys(e.cycleLinks ?? {})) delete values[key];
				return [
					e.defId,
					values,
					e.volumeLinks,
					e.keys,
					e.keyLinks,
					...(e.cycleLinks ? [e.cycleLinks] : []),
				];
			}),
	);
}

/** What a preset keeps of a live chain: no instance ids, no UI state. */
/** A live generator's settings and a text clip's motion belong to the clip, not to
 * the look. */
function serializeEffects(effects: EffectInstance[]): Preset["effects"] {
	return effects
		.filter((e) => !isCarrierEffect(e.defId))
		.map((e) => ({
			defId: e.defId,
			enabled: e.enabled,
			values: { ...e.values },
			...(e.volumeLinks &&
				Object.keys(e.volumeLinks).length > 0 && {
					volumeLinks: copyLinks(e.volumeLinks),
				}),
			...(e.keys && { keys: copyParamKeys(e.keys) }),
			...(e.keyLinks && { keyLinks: copyKeyLinks(e.keyLinks) }),
			...(e.cycleLinks && { cycleLinks: copyCycleLinks(e.cycleLinks) }),
		}));
}

export function savePreset(name: string, effects: EffectInstance[]): Preset[] {
	const presets = loadPresets();
	presets.push({
		name: freeName(
			normalizePresetName(name),
			new Set(presets.map((p) => p.name)),
		),
		effects: serializeEffects(effects),
	});
	writePresets(presets);
	return presets;
}

/** Where `seen` sits in the stored list now: another tab may have added, moved or
 * deleted presets since this one listed them, so the index alone can name another. */
function storedIndex(presets: Preset[], index: number, seen?: Preset): number {
	if (!seen) return presets[index] ? index : -1;
	const same = (p: Preset | undefined) =>
		!!p &&
		p.name === seen.name &&
		JSON.stringify(p.effects) === JSON.stringify(seen.effects);
	return same(presets[index]) ? index : presets.findIndex(same);
}

/** `seen` is the preset as the caller listed it; without it the index is trusted. */
export function updatePreset(
	index: number,
	effects: EffectInstance[],
	seen?: Preset,
): Preset[] {
	const presets = loadPresets();
	const at = storedIndex(presets, index, seen);
	if (at === -1) return presets;
	presets[at].effects = serializeEffects(effects);
	writePresets(presets);
	return presets;
}

export function deletePreset(index: number, seen?: Preset): Preset[] {
	const presets = loadPresets();
	const at = storedIndex(presets, index, seen);
	if (at === -1) return presets;
	presets.splice(at, 1);
	writeJson(PRESETS_KEY, presets);
	return presets;
}

/** Puts a deleted preset back at `index`, renumbered if its name was taken since. */
export function restorePreset(preset: Preset, index: number): Preset[] {
	const presets = loadPresets();
	const name = freeName(preset.name, new Set(presets.map((p) => p.name)));
	presets.splice(Math.min(index, presets.length), 0, { ...preset, name });
	writePresets(presets);
	return presets;
}

/** True for a storage event that changed the preset list. */
export function isPresetsChange(key: string | null): boolean {
	return key === null || key === PRESETS_KEY;
}

export function applyPreset(preset: Preset): EffectInstance[] {
	return preset.effects
		.filter((pe) => getDefinition(pe.defId) && !isCarrierEffect(pe.defId))
		.map((pe) => {
			const links = pe.volumeLinks && hydrateLinks(pe.defId, pe.volumeLinks);
			const keys = hydrateParamKeys(pe.defId, pe.keys);
			const keyLinks = hydrateKeyLinks(pe.defId, pe.keyLinks);
			const cycleLinks = hydrateCycleLinks(pe.defId, pe.cycleLinks);
			return {
				instanceId: generateId(),
				defId: pe.defId,
				enabled: pe.enabled,
				locked: false,
				expanded: false,
				// Definition defaults underneath, so a preset saved before a param existed
				// still gets a sane value for it.
				values: hydrateValues(pe.defId, pe.values),
				...(links && { volumeLinks: links }),
				...(keys && { keys }),
				...(keyLinks && { keyLinks }),
				...(cycleLinks && { cycleLinks }),
			};
		});
}

const FILE_FORMAT = "openmosh-presets";
const FILE_VERSION = 1;

/** A preset file: versioned so a later shape can still read this one. */
export function presetsToFile(presets: Preset[]): Blob {
	const file = { format: FILE_FORMAT, version: FILE_VERSION, presets };
	return new Blob([JSON.stringify(file, null, "	")], {
		type: "application/json",
	});
}

export function presetFileName(presets: Preset[]): string {
	const base =
		presets.length === 1
			? presets[0].name.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") ||
				"preset"
			: "presets";
	return `openmosh-${base}.json`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Reads a preset file, keeping what this build understands: effects it doesn't
 * know are dropped, and so is a preset left with none. Throws on anything else. */
export function parsePresetFile(text: string): Preset[] {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error("That file isn't valid JSON");
	}
	// Every file this app has written carries a numeric version.
	if (
		!isRecord(data) ||
		data.format !== FILE_FORMAT ||
		typeof data.version !== "number" ||
		!Array.isArray(data.presets)
	)
		throw new Error("That isn't an OpenMosh preset file");
	if (data.version > FILE_VERSION)
		throw new Error(
			"That preset file is from a newer OpenMosh. Reload the page and try again",
		);
	const presets: Preset[] = [];
	for (const p of data.presets) {
		if (!isRecord(p) || typeof p.name !== "string" || !Array.isArray(p.effects))
			continue;
		const effects: Preset["effects"] = [];
		for (const e of p.effects) {
			if (!isRecord(e) || typeof e.defId !== "string") continue;
			if (!getDefinition(e.defId)) {
				if (e.enabled !== false) reportRemovedEffect(e.defId);
				continue;
			}
			effects.push({
				defId: e.defId,
				enabled: e.enabled !== false,
				values: isRecord(e.values)
					? (e.values as Preset["effects"][number]["values"])
					: {},
				...(isRecord(e.volumeLinks) && {
					volumeLinks: e.volumeLinks as Record<string, VolumeLink>,
				}),
				...(isRecord(e.keys) && { keys: e.keys as ParamKeys }),
				...(isRecord(e.keyLinks) && {
					keyLinks: e.keyLinks as Record<string, KeyLink>,
				}),
				...(isRecord(e.cycleLinks) && {
					cycleLinks: e.cycleLinks as Record<string, CycleLink>,
				}),
			});
		}
		const name = normalizePresetName(p.name);
		if (name && effects.length > 0) presets.push({ name, effects });
	}
	if (presets.length === 0)
		throw new Error("No presets in that file work here");
	return presets;
}

/** `name`, numbered if it's taken: clips find their preset by name. */
function freeName(name: string, taken: Set<string>): string {
	let free = name;
	for (let n = 2; taken.has(free); n++) {
		const suffix = ` (${n})`;
		free = name.slice(0, PRESET_NAME_MAX_LENGTH - suffix.length) + suffix;
	}
	return free;
}

/** Appends imported presets, numbering a name that's already taken. */
export function importPresets(incoming: Preset[]): Preset[] {
	const presets = loadPresets();
	const taken = new Set(presets.map((p) => p.name));
	for (const p of incoming) {
		const name = freeName(p.name, taken);
		taken.add(name);
		presets.push({ ...p, name });
	}
	writePresets(presets);
	return presets;
}

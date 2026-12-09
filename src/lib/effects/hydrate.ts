import { EFFECT_DEFINITIONS } from "./definitions";
import { GENERATOR_DEFINITIONS } from "../generators/live";
import { TEXT_MOTION_DEFINITION } from "../text/motion";
import { hydrateKeyLinks, hydrateParamKeys } from "./param-keys";
import { hydrateCycleLinks } from "./cycle-links";
import { hueToHex } from "../color";
import { parseKeys, serializeKeys } from "./mask-keys";
import { reportRemovedEffect, reportResetSetting } from "./load-report";
import {
	generateId,
	type EffectDefinition,
	type EffectInstance,
	type EffectParam,
	type RangeParam,
	type VolumeLink,
} from "./types";

/** Lookup table, not a scan: hydration runs over every restored instance. A live
 * generator's settings and a text clip's motion are effects too, though no panel
 * lists them. */
const DEFINITIONS_BY_ID = new Map<string, EffectDefinition>(
	[...EFFECT_DEFINITIONS, ...GENERATOR_DEFINITIONS, TEXT_MOTION_DEFINITION].map(
		(d) => [d.id, d],
	),
);

const RANGE_PARAMS_BY_DEF = new Map<string, Map<string, RangeParam>>();
for (const def of DEFINITIONS_BY_ID.values()) {
	const ranges = new Map<string, RangeParam>();
	for (const p of def.params) {
		if (p.type === "range") ranges.set(p.key, p);
	}
	RANGE_PARAMS_BY_DEF.set(def.id, ranges);
}

export function getDefinition(defId: string): EffectDefinition | undefined {
	return DEFINITIONS_BY_ID.get(defId);
}

export function getRangeParam(defId: string, key: string): RangeParam | null {
	return RANGE_PARAMS_BY_DEF.get(defId)?.get(key) ?? null;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function migrateValues(
	defId: string,
	values: Record<string, number | string>,
): Record<string, number | string> {
	if (defId === "duotone") return migrateDuotone(values);
	if (defId === "edges") return migrateEdges(values);
	if (defId === "slices") return migrateSlices(values);
	if (defId === "tracking") return migrateTracking(values);
	return values;
}

/** Tracking's White/Black select became a hex color picker. */
function migrateTracking(
	values: Record<string, number | string>,
): Record<string, number | string> {
	if (values.color === "white") return { ...values, color: "#ffffff" };
	if (values.color === "black") return { ...values, color: "#000000" };
	return values;
}

/** Edges' Mix (1 = lines only) became Passthru (1 = the original behind the lines). */
function migrateEdges(
	values: Record<string, number | string>,
): Record<string, number | string> {
	if (typeof values.mix !== "number" || values.passthru != null) return values;
	return { ...values, passthru: 1 - values.mix };
}

/** Slices' Horizontal/Vertical select became an Angle slider. */
function migrateSlices(
	values: Record<string, number | string>,
): Record<string, number | string> {
	if (values.direction == null || values.angle != null) return values;
	return { ...values, angle: values.direction === "vertical" ? 90 : 0 };
}

/** Duotone's two hue sliders became color pickers; rebuild old hue-only values. */
function migrateDuotone(
	values: Record<string, number | string>,
): Record<string, number | string> {
	const migrated = { ...values };
	if (typeof values.shadowHue === "number" && values.shadowColor == null) {
		migrated.shadowColor = hueToHex(values.shadowHue, 0.3);
	}
	if (
		typeof values.highlightHue === "number" &&
		values.highlightColor == null
	) {
		migrated.highlightColor = hueToHex(values.highlightHue);
	}
	return migrated;
}

/** Reconcile one stored value with the param as it's defined today: a narrowed range
 * or dropped select option would otherwise leave the panel and output disagreeing. */
function reconcile(
	param: EffectParam,
	value: number | string,
): number | string {
	switch (param.type) {
		case "range": {
			// Not Number() alone: it reads "" and "   " as 0, which pins the slider
			// to its min instead of falling back to the value the effect shipped with.
			const blank = typeof value === "string" && value.trim() === "";
			const n = blank ? NaN : Number(value);
			if (!Number.isFinite(n)) return param.defaultValue;
			return Math.min(param.max, Math.max(param.min, n));
		}
		case "checkbox":
			return typeof value === "number" ? value : param.defaultValue;
		case "select":
			return param.options.some((o) => o.value === value)
				? value
				: param.defaultValue;
		case "text":
			return typeof value === "string" ? value : param.defaultValue;
		case "color":
			return typeof value === "string" && HEX_COLOR.test(value)
				? value
				: param.defaultValue;
		case "keys":
			return serializeKeys(parseKeys(value));
		case "image":
		case "paint":
			return typeof value === "string" && value.startsWith("data:image/")
				? value
				: param.defaultValue;
	}
}

/** A value the param has since stopped taking, as opposed to one only stored loosely. */
function noLongerFits(param: EffectParam, value: number | string): boolean {
	if (param.type === "range")
		return (
			typeof value === "number" && (value < param.min || value > param.max)
		);
	if (param.type === "select")
		return !param.options.some((o) => o.value === value);
	return false;
}

/** Fill in every param a stored instance is missing, using its definition's defaults,
 * and bring the ones it has back in line. `report` names the ones that had to move. */
export function hydrateValues(
	defId: string,
	values: Record<string, number | string> | undefined,
	report = false,
): Record<string, number | string> {
	const def = getDefinition(defId);
	if (!def) return { ...values };
	// A damaged save can hold anything here; only an object carries values.
	const stored = migrateValues(
		defId,
		values && typeof values === "object" ? values : {},
	);
	// Unknown keys ride along: a param that comes back under its old name should
	// find its value still there.
	const hydrated = { ...stored };
	for (const param of def.params) {
		if (!(param.key in stored)) {
			hydrated[param.key] = param.defaultValue;
			continue;
		}
		hydrated[param.key] = reconcile(param, stored[param.key]);
		if (report && noLongerFits(param, stored[param.key]))
			reportResetSetting(def.name, param.label);
	}
	return hydrated;
}

/** Links survive only on params that still take one, inside the range they have now. */
export function hydrateLinks(
	defId: string,
	links: Record<string, VolumeLink> | undefined,
): Record<string, VolumeLink> | undefined {
	const def = getDefinition(defId);
	if (!def || !links || typeof links !== "object") return undefined;
	const kept: Record<string, VolumeLink> = {};
	for (const param of def.params) {
		const link = links[param.key];
		if (param.type !== "range" || !link) continue;
		const clamp = (n: unknown) =>
			typeof n === "number" && Number.isFinite(n)
				? Math.min(param.max, Math.max(param.min, n))
				: param.defaultValue;
		const hz = (n: unknown) =>
			typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
		const freqMin = hz(link.freqMin);
		const freqMax = hz(link.freqMax);
		// A band only with both ends sane: a broken one would make the level NaN. Ends
		// that meet still read one bin, and the Freq slider lets them meet.
		const band =
			freqMin !== undefined && freqMax !== undefined && freqMin <= freqMax
				? { freqMin, freqMax }
				: {};
		kept[param.key] = {
			min: clamp(link.min),
			max: clamp(link.max),
			...band,
			...(link.inverted === true && { inverted: true }),
		};
	}
	return Object.keys(kept).length > 0 ? kept : undefined;
}

/** Bring a stored chain back to something the editor can render. Only switched-on
 * effects are reported: every saved chain lists the whole library. */
export function hydrateEffects(saved: unknown): EffectInstance[] {
	if (!Array.isArray(saved)) return [];
	const hydrated: EffectInstance[] = [];
	for (const e of saved as (EffectInstance | null | undefined)[]) {
		if (!e || typeof e !== "object") continue;
		if (!getDefinition(e.defId)) {
			if (e.enabled && typeof e.defId === "string")
				reportRemovedEffect(e.defId);
			continue;
		}
		hydrated.push({
			...e,
			instanceId: e.instanceId ?? generateId(),
			values: hydrateValues(e.defId, e.values, e.enabled),
			...("volumeLinks" in e && {
				volumeLinks: hydrateLinks(e.defId, e.volumeLinks),
			}),
		});
		const keys = hydrateParamKeys(e.defId, e.keys);
		if (keys) hydrated[hydrated.length - 1].keys = keys;
		else delete hydrated[hydrated.length - 1].keys;
		const links = hydrateKeyLinks(e.defId, e.keyLinks);
		if (links) hydrated[hydrated.length - 1].keyLinks = links;
		else delete hydrated[hydrated.length - 1].keyLinks;
		const cycles = hydrateCycleLinks(e.defId, e.cycleLinks);
		if (cycles) hydrated[hydrated.length - 1].cycleLinks = cycles;
		else delete hydrated[hydrated.length - 1].cycleLinks;
	}
	return hydrated;
}

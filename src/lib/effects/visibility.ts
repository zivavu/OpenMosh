import type { EffectInstance, EffectParam } from "./types";

/** A param linked to music or cycled is judged at both ends of its range rather
 * than its live value, so rows that depend on it don't flicker with the beat. */
export function isParamVisible(
	param: EffectParam,
	effect: Pick<EffectInstance, "values" | "volumeLinks" | "cycleLinks">,
): boolean {
	if (!param.visibleWhen) return true;
	const links = [
		...Object.entries(effect.volumeLinks ?? {}),
		...Object.entries(effect.cycleLinks ?? {}),
	];
	if (links.length === 0) return param.visibleWhen(effect.values);
	const values = unlinkedValues(effect);
	return (["min", "max"] as const).some((end) =>
		param.visibleWhen!({
			...values,
			...Object.fromEntries(links.map(([key, link]) => [key, link[end]])),
		}),
	);
}

/** The values a linked param doesn't ride. Reading a linked one inside a reactive
 * scope reruns it every frame the music plays. */
export function unlinkedValues(
	effect: Pick<EffectInstance, "values" | "volumeLinks">,
): EffectInstance["values"] {
	const links = effect.volumeLinks;
	if (!links) return { ...effect.values };
	const values: EffectInstance["values"] = {};
	for (const key of Object.keys(effect.values))
		if (!links[key]) values[key] = effect.values[key];
	return values;
}

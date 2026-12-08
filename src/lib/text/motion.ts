/** A text clip's motion: a move, scale, turn and fade of its drawn text, around the
 * text's own anchor. It rides at the top of the clip's chain as a locked effect that
 * never runs as a pass, so keys, cycles, audio links and groups drive it like any
 * slider, and a split or trim keeps its keys in place. */

import type { EffectDefinition, EffectInstance } from "../effects/types";

export const TEXT_MOTION_ID = "text-motion";

export function isTextMotionEffect(defId: string): boolean {
	return defId === TEXT_MOTION_ID;
}

export const TEXT_MOTION_DEFINITION: EffectDefinition = {
	id: TEXT_MOTION_ID,
	name: "Motion",
	hint: "Moves, scales and turns this clip's text from where it sits. Key a slider to animate it.",
	moshable: false,
	neverRolled: true,
	params: [
		{
			key: "moveX",
			label: "Move X",
			type: "range",
			min: -1,
			max: 1,
			step: 0.005,
			defaultValue: 0,
		},
		{
			key: "moveY",
			label: "Move Y",
			type: "range",
			min: -1,
			max: 1,
			step: 0.005,
			defaultValue: 0,
		},
		{
			key: "scale",
			label: "Scale",
			type: "range",
			min: 0,
			max: 4,
			step: 0.01,
			defaultValue: 1,
		},
		{
			key: "rotate",
			label: "Rotate",
			type: "range",
			min: -180,
			max: 180,
			step: 1,
			defaultValue: 0,
		},
		{
			key: "opacity",
			label: "Opacity",
			type: "range",
			min: 0,
			max: 1,
			step: 0.01,
			defaultValue: 1,
		},
	],
};

/** Where drawn text goes, applied after its lines are laid out so animating it never
 * re-wraps them. Moves are in frame widths and heights, the turn in degrees. */
export interface TextMotion {
	dx: number;
	dy: number;
	scale: number;
	rotation: number;
	opacity: number;
}

export const STILL_MOTION: TextMotion = {
	dx: 0,
	dy: 0,
	scale: 1,
	rotation: 0,
	opacity: 1,
};

export function textMotionEffect(instanceId: string): EffectInstance {
	return {
		instanceId,
		defId: TEXT_MOTION_ID,
		enabled: true,
		locked: true,
		expanded: false,
		values: Object.fromEntries(
			TEXT_MOTION_DEFINITION.params.map((p) => [p.key, p.defaultValue]),
		),
	};
}

/** A text clip's chain as its panel shows it: its motion up front, made fresh until
 * the first edit stores it, and only one. */
export function withTextMotion(
	effects: EffectInstance[],
	clipId: string,
): EffectInstance[] {
	const first = effects.find((e) => isTextMotionEffect(e.defId));
	const kept = effects.filter(
		(e) => !isTextMotionEffect(e.defId) || e === first,
	);
	if (!first) return [textMotionEffect(`motion-${clipId}`), ...kept];
	return kept.length === effects.length ? effects : kept;
}

function num(v: unknown, fallback: number): number {
	return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** The motion a chain, already sampled at its moment, puts on its text. */
export function textMotionOf(effects: readonly EffectInstance[]): TextMotion {
	const own = effects.find((e) => e.enabled && isTextMotionEffect(e.defId));
	if (!own) return STILL_MOTION;
	const v = own.values;
	return {
		dx: num(v.moveX, 0),
		dy: num(v.moveY, 0),
		scale: Math.max(0, num(v.scale, 1)),
		rotation: num(v.rotate, 0),
		opacity: Math.min(1, Math.max(0, num(v.opacity, 1))),
	};
}

export function isStillMotion(m: TextMotion): boolean {
	return m.dx === 0 && m.dy === 0 && m.scale === 1 && m.rotation === 0;
}

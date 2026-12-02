/** The shape a clip's fades ramp along. A fade out runs its curve backwards. */
export type FadeCurve = "linear" | "smooth" | "fast" | "slow";

export const FADE_CURVE_OPTIONS: readonly {
	value: FadeCurve;
	label: string;
	hint: string;
}[] = [
	{ value: "linear", label: "Linear", hint: "Changes at an even rate." },
	{
		value: "smooth",
		label: "Smooth",
		hint: "Starts and ends gently, fastest in the middle.",
	},
	{
		value: "fast",
		label: "Fast",
		hint: "Reaches full strength early and lets go late. A crossfade between two sounds won't dip in the middle.",
	},
	{
		value: "slow",
		label: "Slow",
		hint: "Stays faint longer, then comes in late and leaves early.",
	},
];

/** Weight along a ramp, `p` running 0..1 from the clip's edge inward. */
export function fadeCurveAt(curve: FadeCurve | undefined, p: number): number {
	const x = Math.max(0, Math.min(1, p));
	switch (curve) {
		case "smooth":
			return x * x * (3 - 2 * x);
		case "fast":
			return Math.sin((x * Math.PI) / 2);
		case "slow":
			return x * x * x;
		default:
			return x;
	}
}

/** A saved curve, or undefined for linear and anything unknown. */
export function normalizeFadeCurve(raw: unknown): FadeCurve | undefined {
	return FADE_CURVE_OPTIONS.some((o) => o.value === raw && raw !== "linear")
		? (raw as FadeCurve)
		: undefined;
}

/** How a slider's value reads in a typed field, matching its read-out beside the track. */
export interface FieldDisplay {
	toField(value: number): number;
	fromField(typed: number): number;
	unit?: string;
}

const scaled = (factor: number, unit?: string): FieldDisplay => ({
	toField: (v) => v * factor,
	fromField: (n) => n / factor,
	unit,
});

export const percent = scaled(100, "%");
export const percentOf = (max: number) => scaled(100 / max, "%");
/** Positions stored as 0..1 that read as 0..100. */
export const hundredths = scaled(100);
export const seconds = scaled(1, "s");
export const degrees = scaled(1, "°");
/** Speed sliders run on log₂ of the factor. */
export const speedFactor: FieldDisplay = {
	toField: (v) => 2 ** v,
	fromField: (n) => Math.log2(n),
	unit: "×",
};

export interface FieldRange {
	min: number;
	max: number;
	step: number;
	display?: FieldDisplay;
}

/** Drops float noise: 0.07500000000000001 is 0.075. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6;

const clamp = (n: number, { min, max }: FieldRange) =>
	Math.min(max, Math.max(min, n));

export function formatField(value: number, display?: FieldDisplay): string {
	const shown = display ? display.toField(value) : value;
	return String(+shown.toFixed(3));
}

/** The value a typed string means, or null when it means none. Finer than the slider's
 * step is the point of typing, except on whole-number sliders. */
export function parseField(raw: string, range: FieldRange): number | null {
	if (raw.trim() === "") return null;
	const typed = Number(raw);
	if (Number.isNaN(typed)) return null;
	const { step, display } = range;
	const value = display ? display.fromField(typed) : typed;
	if (Number.isNaN(value)) return null;
	const snapped =
		!display && step >= 1 ? Math.round(value / step) * step : value;
	return clean(clamp(snapped, range));
}

/** One arrow-key press, in the slider's own steps. */
export function stepField(
	value: number,
	direction: 1 | -1,
	coarse: boolean,
	range: FieldRange,
): number {
	const by = range.step * (coarse ? 10 : 1);
	return clean(clamp(value + direction * by, range));
}

/** A drag across a field sweeps its whole range in this many pixels... */
const SCRUB_SPAN_PX = 200;
/** ...but never takes more than this many for one step. */
const SCRUB_STEP_PX = 8;

/** The value after dragging a field `dx` pixels sideways, on the slider's step grid. */
export function scrubField(
	start: number,
	dx: number,
	range: FieldRange,
): number {
	const { min, max, step } = range;
	const perPx = Math.max((max - min) / SCRUB_SPAN_PX, step / SCRUB_STEP_PX);
	const raw = start + dx * perPx;
	const snapped = min + Math.round((raw - min) / step) * step;
	return clean(clamp(snapped, range));
}

/** A slider's read-out at its step's precision: `4` on a whole-number slider, `0.25`
 * on one that steps in hundredths. */
export function formatStepped(value: number, step: number): string {
	const decimals =
		step >= 1
			? 0
			: Math.min(3, Math.max(1, Math.ceil(-Math.log10(step) - 1e-9)));
	return (+value).toFixed(decimals);
}

import type { Keyframe } from "../keyframes";
import type { KeyLink } from "../key-groups";
import type { CycleLink } from "./cycle";

export function generateId(): string {
	if (typeof crypto !== "undefined" && crypto.randomUUID) {
		return crypto.randomUUID();
	}
	return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0;
		return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
	});
}

export interface RangeParam {
	key: string;
	label: string;
	type: "range";
	min: number;
	max: number;
	step: number;
	defaultValue: number;
	moshMin?: number;
	moshMax?: number;
	/** Optional exponent (>1) for a non-linear slider: low end of [min, max] spans more of the slider's width. */
	curve?: number;
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

export interface SelectParam {
	key: string;
	label: string;
	type: "select";
	defaultValue: string;
	options: { label: string; value: string }[];
	/** Values a mosh may roll; unset rolls the whole list. */
	moshOptions?: string[];
	/** Render with the font picker instead of a plain select. */
	fontPicker?: boolean;
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

export interface CheckboxParam {
	key: string;
	label: string;
	type: "checkbox";
	defaultValue: number;
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

export interface TextParam {
	key: string;
	label: string;
	type: "text";
	defaultValue: string;
	maxLength?: number;
	placeholder?: string;
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

/** A hex color (#rrggbb), edited with a swatch + text field. */
export interface ColorParam {
	key: string;
	label: string;
	type: "color";
	defaultValue: string;
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

/** A painted grayscale image as a PNG data URL; "" is nothing painted. */
export interface PaintParam {
	key: string;
	label: string;
	type: "paint";
	defaultValue: "";
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

/** A loaded image as a PNG data URL; "" is none. */
export interface ImageParam {
	key: string;
	label: string;
	type: "image";
	defaultValue: "";
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

/** Colours picked off the picture, as JSON (see effects/mask-keys); "" is none. */
export interface KeysParam {
	key: string;
	label: string;
	type: "keys";
	defaultValue: "";
	visibleWhen?: (values: Record<string, number | string>) => boolean;
}

export type EffectParam =
	| RangeParam
	| SelectParam
	| CheckboxParam
	| TextParam
	| ColorParam
	| PaintParam
	| ImageParam
	| KeysParam;

export interface EffectDefinition {
	id: string;
	name: string;
	params: EffectParam[];
	/** Shown above the params, for an effect whose behaviour the name doesn't explain. */
	hint?: string;
	/** Never picked by a curated roll; random rolls and the lock treat it like any other. */
	moshable?: false;
	/** Never picked by any roll, random included; a roll still turns it off unless locked. */
	neverRolled?: true;
	/** Draws nothing useful without music, so the panel hides it until there is a track. */
	needsAudio?: true;
	/** Builds up across frames, so a single still frame shows nothing of it. A roll
	 * for a PNG/JPG save never picks it. */
	needsPlayback?: true;
	/** The param the renderer integrates into `u_time`, so changing it changes the rate
	 * rather than the position. Defaults to "speed", where there is one. */
	rateParam?: string;
	/** Phase runs at the rate param to this power. 2 keeps the feel of effects whose
	 * shader once multiplied the speed in a second time. Defaults to 1. */
	rateExponent?: number;
	/** A rate of 0 means no motion at all, not a pause: the phase goes back to 0, so a
	 * spin set to 0 rests at the param's own angle. */
	restsAtZeroRate?: boolean;
}

/** When set, this range param is driven by music volume in [min, max]. */
export interface VolumeLink {
	min: number;
	max: number;
	/** Optional frequency range in Hz; when set, level is from this band only. */
	freqMin?: number;
	freqMax?: number;
	/** When true, lower volume produces higher effect value. */
	inverted?: boolean;
}

/** Frequency presets (Hz) for volume links. Capped at 16 kHz rather than 20 kHz:
 * MP3 and AAC lowpass around there, so bins above are dead air. */
export const FREQ_PRESETS = {
	full: { min: 20, max: 16000 },
	low: { min: 20, max: 500 },
	mid: { min: 500, max: 4000 },
	high: { min: 4000, max: 16000 },
} as const;

export type FreqBand = keyof typeof FREQ_PRESETS;

export interface EffectInstance {
	instanceId: string;
	defId: string;
	enabled: boolean;
	locked: boolean;
	expanded: boolean;
	values: Record<string, number | string>;
	/** For range params: key = param key, value = range (min/max) volume maps to. */
	volumeLinks?: Record<string, VolumeLink>;
	/** Keyframed sliders, by param key; seconds from the start of the clip. */
	keys?: ParamKeys;
	/** Sliders that follow a group's curve, by param key. */
	keyLinks?: Record<string, KeyLink>;
	/** Sliders running a wave on the project's beat grid, by param key. */
	cycleLinks?: Record<string, CycleLink>;
}

/** A param animated over its clip, keys sorted by time. */
export type ParamKeys = Record<string, Keyframe<number>[]>;

export interface Preset {
	name: string;
	effects: {
		defId: string;
		enabled: boolean;
		values: Record<string, number | string>;
		volumeLinks?: Record<string, VolumeLink>;
		keys?: ParamKeys;
		keyLinks?: Record<string, KeyLink>;
		cycleLinks?: Record<string, CycleLink>;
	}[];
}

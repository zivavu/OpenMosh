import type { CatalogEffect } from "../effects/catalog";
import {
	CURATION,
	FAMILIES,
	STAGES,
	type Curation,
	type FamilyRule,
} from "../effects/curation";
import type { EffectParam } from "../effects/types";
import { VERTEX_SHADER } from "../gl/effect-shaders";
import { EFFECT_FRAME_SHORT_SIDE } from "../gl/shader-lib";
import { bindEffect, type Binding } from "../index-fx/bindings";

/** Bumped when the pack's shape changes in a way the Android reader must follow. */
export const ANDROID_FX_FORMAT = 1;

const NOT_WANTED = "Kept off the phone on purpose.";

/** Effects the Android app goes without, and why. */
export const ANDROID_FX_LEFT_OUT: Record<string, string> = {
	mask: "Paints over a layer's box in the editor.",
	wobble: NOT_WANTED,
	mirror: NOT_WANTED,
	bulge: NOT_WANTED,
};

const PARAM_TYPES = new Set(["range", "select", "checkbox", "color"]);

export type AndroidParam =
	| {
			key: string;
			label: string;
			type: "range";
			min: number;
			max: number;
			step: number;
			default: number;
			moshMin?: number;
			moshMax?: number;
			curve?: number;
			conditional?: true;
	  }
	| {
			key: string;
			label: string;
			type: "select";
			default: string;
			options: { label: string; value: string }[];
			moshOptions?: string[];
			conditional?: true;
	  }
	| {
			key: string;
			label: string;
			type: "checkbox";
			default: number;
			conditional?: true;
	  }
	| {
			key: string;
			label: string;
			type: "color";
			default: string;
			conditional?: true;
	  };

export interface AndroidPass {
	fragment: string;
	linearFilter?: true;
	/** Keeps a private full-res history, read back as u_feedback. */
	feedback?: true;
	/** Run once per level of a mip pyramid (see PrePassDef.pyramid). */
	pyramid?: true;
	/** Skipped for some values; the rule is in the web source, ported by hand. */
	conditional?: true;
}

export interface AndroidEffect {
	id: string;
	name: string;
	hint?: string;
	animated: boolean;
	moshable: boolean;
	neverRolled: boolean;
	needsAudio: boolean;
	needsPlayback: boolean;
	rate?: { param: string; exponent: number; restsAtZero: boolean };
	curation?: Curation;
	params: AndroidParam[];
	prePasses: AndroidPass[];
	main: AndroidPass & {
		hdrFeedback?: true;
		opaqueOutput?: true;
	};
	/** How each param reaches its uniform; null when setUniforms computes something
	 * and has to be ported by hand. */
	uniforms: Binding[] | null;
	/** What the Android side has to port by hand to match the web. */
	handPort: string[];
}

export interface AndroidFxPack {
	format: number;
	vertex: string;
	effectFrameShortSide: number;
	stages: readonly string[];
	families: Record<string, FamilyRule>;
	effects: AndroidEffect[];
}

function toParam(p: EffectParam): AndroidParam | null {
	if (!PARAM_TYPES.has(p.type)) return null;
	const conditional = p.visibleWhen ? { conditional: true as const } : {};
	switch (p.type) {
		case "range":
			return {
				key: p.key,
				label: p.label,
				type: "range",
				min: p.min,
				max: p.max,
				step: p.step,
				default: p.defaultValue,
				...(p.moshMin !== undefined ? { moshMin: p.moshMin } : {}),
				...(p.moshMax !== undefined ? { moshMax: p.moshMax } : {}),
				...(p.curve !== undefined ? { curve: p.curve } : {}),
				...conditional,
			};
		case "select":
			return {
				key: p.key,
				label: p.label,
				type: "select",
				default: p.defaultValue,
				options: p.options.map((o) => ({ label: o.label, value: o.value })),
				...(p.moshOptions ? { moshOptions: [...p.moshOptions] } : {}),
				...conditional,
			};
		case "checkbox":
			return {
				key: p.key,
				label: p.label,
				type: "checkbox",
				default: p.defaultValue,
				...conditional,
			};
		case "color":
			return {
				key: p.key,
				label: p.label,
				type: "color",
				default: p.defaultValue,
				...conditional,
			};
		default:
			return null;
	}
}

/** Why an effect can't go to Android, or null when it can. */
export function leftOutReason(entry: CatalogEffect): string | null {
	const { definition, shader } = entry;
	if (ANDROID_FX_LEFT_OUT[definition.id])
		return ANDROID_FX_LEFT_OUT[definition.id];
	if (!shader) return "Drawn outside the shader chain.";
	const odd = definition.params.filter((p) => !PARAM_TYPES.has(p.type));
	if (odd.length)
		return `Has ${odd.map((p) => `${p.type} param "${p.key}"`).join(", ")}.`;
	return null;
}

export function toAndroidEffect(entry: CatalogEffect): AndroidEffect {
	const { definition, shader } = entry;
	if (!shader) throw new Error(`${definition.id} has no shader`);
	const handPort: string[] = [];

	let uniforms: Binding[] | null = null;
	let rate: AndroidEffect["rate"];
	try {
		const bound = bindEffect(definition, shader);
		uniforms = bound.bindings;
		if (bound.rate)
			rate = {
				...bound.rate,
				restsAtZero: definition.restsAtZeroRate ?? false,
			};
	} catch (err) {
		handPort.push(`setUniforms: ${(err as Error).message}`);
	}
	if (!rate) {
		const ratePar = definition.rateParam ?? "speed";
		if (definition.params.some((p) => p.key === ratePar && p.type === "range"))
			rate = {
				param: ratePar,
				exponent: definition.rateExponent ?? 1,
				restsAtZero: definition.restsAtZeroRate ?? false,
			};
	}
	if (shader.isNoop) handPort.push("isNoop rule");
	if (shader.prePasses?.some((pp) => pp.skip))
		handPort.push("pre-pass skip rules");
	if (definition.params.some((p) => p.visibleWhen))
		handPort.push("param visibility rules");

	const pass = (pp: {
		fragment: string;
		linearFilter?: boolean;
		feedback?: boolean;
		pyramid?: boolean;
		skip?: unknown;
	}): AndroidPass => ({
		fragment: pp.fragment,
		...(pp.linearFilter ? { linearFilter: true as const } : {}),
		...(pp.feedback ? { feedback: true as const } : {}),
		...(pp.pyramid ? { pyramid: true as const } : {}),
		...(pp.skip ? { conditional: true as const } : {}),
	});

	const curation = CURATION[definition.id];
	return {
		id: definition.id,
		name: definition.name,
		...(definition.hint ? { hint: definition.hint } : {}),
		animated: shader.animated ?? false,
		moshable: definition.moshable !== false,
		neverRolled: definition.neverRolled ?? false,
		needsAudio: definition.needsAudio ?? false,
		needsPlayback: definition.needsPlayback ?? false,
		...(rate ? { rate } : {}),
		...(curation ? { curation } : {}),
		params: definition.params.map(toParam).filter((p) => p !== null),
		prePasses: (shader.prePasses ?? []).map(pass),
		main: {
			...pass(shader),
			...(shader.fragment.includes("u_feedback")
				? { feedback: true as const }
				: {}),
			...(shader.hdrFeedback ? { hdrFeedback: true as const } : {}),
			...(shader.opaqueOutput ? { opaqueOutput: true as const } : {}),
		},
		uniforms,
		handPort,
	};
}

/** Every effect the Android app can run, in the effects panel's order. */
export function buildAndroidPack(catalog: CatalogEffect[]): AndroidFxPack {
	return {
		format: ANDROID_FX_FORMAT,
		vertex: VERTEX_SHADER,
		effectFrameShortSide: EFFECT_FRAME_SHORT_SIDE,
		stages: STAGES,
		families: FAMILIES,
		effects: catalog
			.filter((entry) => leftOutReason(entry) === null)
			.map(toAndroidEffect),
	};
}

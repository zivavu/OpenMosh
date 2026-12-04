import { rememberGenerated } from "./png-meta";
import { renderPng } from "./render";
import { poolSize, renderInPool, spawnRenderWorker } from "./render-pool";
import type { GeneratedSpec } from "./types";

export { PALETTES } from "./palette";
export { DRAWN_KINDS, isTransparentSpec, planBatch } from "./plan";
export { type FieldKind } from "./field/spec";
export { readGenerated, type GeneratedInfo } from "./png-meta";
export { renderSpec } from "./render";
export { GeneratedSizeSync, specRender } from "./size-sync";
export { randomSeed } from "../rng";
export type {
	BatchOptions,
	GeneratedSpec,
	GeneratorKind,
	OneKind,
	Variety,
} from "./types";

/** Output shapes offered by the panel; `base` is the short side in pixels. */
export const RATIOS = [
	{ label: "16:9", w: 16, h: 9 },
	{ label: "9:16", w: 9, h: 16 },
	{ label: "1:1", w: 1, h: 1 },
	{ label: "4:3", w: 4, h: 3 },
	{ label: "3:2", w: 3, h: 2 },
	{ label: "4:5", w: 4, h: 5 },
] as const;

export type RatioLabel = (typeof RATIOS)[number]["label"];

export function ratioSize(
	label: RatioLabel,
	shortSide: number,
): { width: number; height: number } {
	const r = RATIOS.find((x) => x.label === label) ?? RATIOS[0];
	return r.w >= r.h
		? { width: Math.round((shortSide * r.w) / r.h), height: shortSide }
		: { width: shortSide, height: Math.round((shortSide * r.h) / r.w) };
}

export const GENERATED_SHORT_SIDE = 1080;

/** Render a batch to self-describing PNGs the rest of the app treats as uploads.
 * More than one spreads across workers, so the PNG encodes run side by side. */
export async function specsToFiles(
	specs: GeneratedSpec[],
	width: number,
	height: number,
	onProgress?: (done: number, total: number) => void,
	signal?: AbortSignal,
): Promise<File[]> {
	const jobs = specs.map((spec) => ({ spec, width, height }));
	// One image renders here, where the previews already warmed the shaders.
	const blobs = await renderInPool(jobs, {
		workers: jobs.length > 1 ? poolSize(jobs.length) : 0,
		spawn: spawnRenderWorker,
		fallback: (job) => renderPng(job.spec, job.width, job.height),
		onDone: onProgress,
		signal,
	});
	const stamp = Date.now().toString(36);
	return blobs.map((blob, i) => {
		const spec = specs[i];
		const n = String(i + 1).padStart(2, "0");
		const file = new File([blob], `${spec.gen}-${stamp}-${n}.png`, {
			type: "image/png",
			lastModified: Date.now(),
		});
		rememberGenerated(file, { spec, width, height });
		return file;
	});
}

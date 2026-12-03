import { expect, test } from "@playwright/test";

/** The generator shaders on a real GPU context: stills through the generator's own
 * context, and live sources through the renderer. A shader that stops compiling throws
 * in one and is swallowed in the other, so both are checked here. */

interface KindReport {
	kind: string;
	stillBlank: boolean;
	liveBlank: boolean;
	/** Mean per-channel distance, 0..255, between the live source at rest and its still. */
	restDistance: number;
	/** Distinct frames among the live source's samples with its Speed up. */
	movingFrames: number;
	errors: string[];
}

const W = 128;
/** The live layers' supersampling, so the still compares like for like. */
const LIVE_AA = 2;
const H = 72;

test("generators draw as stills and as live sources", async ({ page }) => {
	await page.goto("/");
	const reports: KindReport[] = await page.evaluate(
		async ([w, h, LIVE_AA]) => {
			const load = (path: string) => import(/* @vite-ignore */ path);
			const { GlRenderer } = await load("/src/lib/gl/renderer.ts");
			const { planBatch, renderSpec } = await load(
				"/src/lib/generators/index.ts",
			);
			const { generatorEffect } = await load("/src/lib/generators/live.ts");

			const errors: string[] = [];
			const realError = console.error;
			const realWarn = console.warn;
			console.error = (...args: unknown[]) => {
				errors.push(args.map(String).join(" "));
				realError(...args);
			};
			console.warn = (...args: unknown[]) => {
				errors.push(args.map(String).join(" "));
				realWarn(...args);
			};

			const pixelsOf = async (blob: Blob) => {
				const bitmap = await createImageBitmap(blob);
				const c = new OffscreenCanvas(w, h);
				const ctx = c.getContext("2d")!;
				ctx.drawImage(bitmap, 0, 0, w, h);
				return { bitmap, data: ctx.getImageData(0, 0, w, h).data };
			};
			const blank = (px: Uint8Array | Uint8ClampedArray) => {
				let lo = 255;
				let hi = 0;
				for (let i = 0; i < px.length; i += 4) {
					const v = px[i] + px[i + 1] + px[i + 2];
					lo = Math.min(lo, v);
					hi = Math.max(hi, v);
				}
				return hi - lo < 6;
			};
			const hashOf = (px: Uint8Array) => {
				let hash = 0x811c9dc5;
				for (let i = 0; i < px.length; i++) {
					hash ^= px[i];
					hash = Math.imul(hash, 0x01000193) >>> 0;
				}
				return hash.toString(16);
			};

			const out: KindReport[] = [];
			for (const kind of ["gradient", "plasma", "rings"]) {
				errors.length = 0;
				const [spec] = planBatch(11, {
					count: 1,
					variety: "wild",
					kind: [kind],
					palette: null,
				});
				// Grain is noise at fixed pixels, which this comparison would only measure.
				spec.grain = 0;
				const still = await pixelsOf(
					await renderSpec(spec, w, h, "image/png", LIVE_AA),
				);

				const canvas = document.createElement("canvas");
				canvas.width = w;
				canvas.height = h;
				const renderer = new GlRenderer(canvas);
				renderer.loadImage(still.bitmap);
				renderer.setLiveSource(spec);
				const gl = canvas.getContext("webgl2") as WebGL2RenderingContext;
				const px = new Uint8Array(w * h * 4);
				const read = () => {
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
					return px;
				};

				const own = generatorEffect(spec, "live");
				renderer.render([own], 0);
				const rest = read();
				// The canvas reads bottom-up.
				let distance = 0;
				for (let y = 0; y < h; y++)
					for (let x = 0; x < w; x++)
						for (let c = 0; c < 3; c++)
							distance += Math.abs(
								rest[((h - 1 - y) * w + x) * 4 + c] -
									still.data[(y * w + x) * 4 + c],
							);
				const liveBlank = blank(rest);

				const moving = {
					...own,
					values: { ...own.values, speed: 2, drift: 1 },
				};
				const frames = new Set<string>();
				// Steps under half a second: a longer one reads as a seek and moves nothing.
				for (const t of [0.1, 0.2, 0.3, 0.4]) {
					renderer.render([moving], t);
					frames.add(hashOf(read()));
				}
				renderer.destroy();
				out.push({
					kind,
					stillBlank: blank(still.data),
					liveBlank,
					restDistance: distance / (w * h * 3),
					movingFrames: frames.size,
					errors: [...errors],
				});
			}
			console.error = realError;
			console.warn = realWarn;
			return out;
		},
		[W, H, LIVE_AA] as const,
	);

	for (const r of reports) {
		expect(r.errors, r.kind).toEqual([]);
		expect(r.stillBlank, r.kind).toBe(false);
		expect(r.liveBlank, r.kind).toBe(false);
		expect(r.restDistance, r.kind).toBeLessThan(2);
		expect(r.movingFrames, r.kind).toBe(4);
	}
});

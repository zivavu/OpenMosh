import { expect, test } from "@playwright/test";
import { openEditor, poolCount } from "./app";
import { RED } from "./fixtures";
import { expectWorkersMatchPage } from "./generator-pool";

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
	/** The lighter preview: drawn at all, and how far from a full one of the same moment. */
	lightBlank: boolean;
	lightDistance: number;
	/** With the preview's cap, frames closer than a 60th of a second apart hold. */
	cappedHolds: boolean;
	cappedMoves: boolean;
	errors: string[];
}

const W = 128;
/** The live layers' supersampling, so the still compares like for like. */
const LIVE_AA = 2;
const BIG_W = 960;
const BIG_H = 540;
const H = 72;

test("generators draw as stills and as live sources", async ({ page }) => {
	await page.goto("/");
	const reports: KindReport[] = await page.evaluate(
		async ([w, h, LIVE_AA, BIG_W, BIG_H]) => {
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
			for (const kind of ["flow", "scatter", "plasma", "rings"]) {
				errors.length = 0;
				const gradient = kind === "flow" || kind === "scatter";
				const [spec] = planBatch(11, {
					count: 1,
					variety: "wild",
					kind: [gradient ? "gradient" : kind],
					palette: null,
				});
				// Each of the gradient's modes, at a look it plans for that mode.
				if (kind === "flow")
					Object.assign(spec, { mode: 0, scale: 1.5, warp: 4 });
				if (kind === "scatter")
					Object.assign(spec, { mode: 1, scale: 4.5, warp: 5 });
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
				const fromStill = (frame: Uint8Array) => {
					let sum = 0;
					for (let y = 0; y < h; y++)
						for (let x = 0; x < w; x++)
							for (let c = 0; c < 3; c++)
								sum += Math.abs(
									frame[((h - 1 - y) * w + x) * 4 + c] -
										still.data[(y * w + x) * 4 + c],
								);
					return sum / (w * h * 3);
				};
				const distance = fromStill(rest);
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

				// At a real preview's size: a tiny frame puts the relief at pixel scale,
				// where any drop in resolution shows.
				const big = document.createElement("canvas");
				big.width = BIG_W;
				big.height = BIG_H;
				const bigRenderer = new GlRenderer(big);
				bigRenderer.loadImage(
					await createImageBitmap(new ImageData(BIG_W, BIG_H)),
				);
				bigRenderer.setLiveSource(spec);
				const bigGl = big.getContext("webgl2") as WebGL2RenderingContext;
				const readBig = () => {
					const out = new Uint8Array(BIG_W * BIG_H * 4);
					bigGl.bindFramebuffer(bigGl.FRAMEBUFFER, null);
					bigGl.readPixels(
						0,
						0,
						BIG_W,
						BIG_H,
						bigGl.RGBA,
						bigGl.UNSIGNED_BYTE,
						out,
					);
					return out;
				};
				bigRenderer.render([own], 0);
				const full = readBig();
				bigRenderer.generatorQuality = "light";
				bigRenderer.render([own], 0);
				const light = readBig();
				bigRenderer.destroy();
				const lightBlank = blank(light);
				let lightDistance = 0;
				for (let i = 0; i < light.length; i++)
					if (i % 4 !== 3) lightDistance += Math.abs(light[i] - full[i]);
				lightDistance /= BIG_W * BIG_H * 3;

				renderer.capGeneratorRate = true;
				renderer.render([moving], 0.45);
				const capped = hashOf(read());
				renderer.render([moving], 0.455);
				const cappedHolds = hashOf(read()) === capped;
				renderer.render([moving], 0.48);
				const cappedMoves = hashOf(read()) !== capped;
				renderer.destroy();
				out.push({
					kind,
					stillBlank: blank(still.data),
					liveBlank,
					restDistance: distance,
					movingFrames: frames.size,
					lightBlank,
					lightDistance,
					cappedHolds,
					cappedMoves,
					errors: [...errors],
				});
			}
			console.error = realError;
			console.warn = realWarn;
			return out;
		},
		[W, H, LIVE_AA, BIG_W, BIG_H] as const,
	);

	console.log(
		JSON.stringify(
			reports.map((r) => [r.kind, r.restDistance, r.lightDistance]),
		),
	);
	for (const r of reports) {
		expect(r.errors, r.kind).toEqual([]);
		expect(r.stillBlank, r.kind).toBe(false);
		expect(r.liveBlank, r.kind).toBe(false);
		expect(r.restDistance, r.kind).toBeLessThan(2);
		expect(r.movingFrames, r.kind).toBe(4);
		expect(r.lightBlank, r.kind).toBe(false);
		// Coarser, not a different picture.
		expect(r.lightDistance, r.kind).toBeLessThan(8);
		expect(r.cappedHolds, r.kind).toBe(true);
		expect(r.cappedMoves, r.kind).toBe(true);
	}
});

test("a batch renders in workers the same as on the page", async ({ page }) => {
	await expectWorkersMatchPage(page);
});

test("a stopped batch adds nothing to the pool", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await expect(poolCount(page)).toHaveText(/^1\s+source$/i);
	await page.getByTitle("Generate images into the pool").click();
	const panel = page.getByRole("dialog", { name: "Generate images" });
	await panel.getByRole("button", { name: "64", exact: true }).click();
	await panel.getByRole("button", { name: "Use 64 images" }).click();
	// Some done already: a stop drops those too.
	await expect(panel.getByText(/Rendering [1-9]\d*\/64/)).toBeVisible({
		timeout: 30_000,
	});
	await panel.getByRole("button", { name: "Stop" }).click();

	await expect(
		panel.getByRole("button", { name: "Use 64 images" }),
	).toBeEnabled();
	await expect(panel.getByRole("button", { name: "Cancel" })).toBeVisible();
	// Long enough for a render that ignored the stop to land.
	await page.waitForTimeout(3000);
	await expect(poolCount(page)).toHaveText(/^1\s+source$/i);

	await panel.getByRole("button", { name: "Cancel" }).click();
	await expect(panel).toBeHidden();
	await expect(poolCount(page)).toHaveText(/^1\s+source$/i);
});

test("a typed count generates that many images", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await page.getByTitle("Generate images into the pool").click();
	const panel = page.getByRole("dialog", { name: "Generate images" });
	const field = panel.getByRole("spinbutton", { name: "Count" });
	await field.fill("3");
	await field.press("Enter");

	await expect(
		panel.getByRole("button", { name: "16", exact: true }),
	).toHaveAttribute("aria-pressed", "false");
	await panel.getByRole("button", { name: "Use 3 images" }).click();
	await expect(panel).toBeHidden({ timeout: 30_000 });
	await expect(poolCount(page)).toHaveText(/^4\s+sources$/i);
});

import { expect, type Page } from "@playwright/test";

interface PoolReport {
	gen: string;
	/** Mean per-channel distance, 0..255, from the same spec drawn on the page. */
	distance: number;
	blank: boolean;
	/** The spec read back out of the PNG's own bytes. */
	specKept: boolean;
}

/** A mixed batch through the real render workers, against each image drawn on the
 * page's own context. The fallback throws, so a worker that can't draw fails here. */
export async function expectWorkersMatchPage(page: Page) {
	await page.goto("/");
	const reports: PoolReport[] = await page.evaluate(async () => {
		const load = (path: string) => import(/* @vite-ignore */ path);
		const { planBatch } = await load("/src/lib/generators/index.ts");
		const { renderInPool, spawnRenderWorker } = await load(
			"/src/lib/generators/render-pool.ts",
		);
		const { renderPng } = await load("/src/lib/generators/render.ts");
		const { readGenerated } = await load("/src/lib/generators/png-meta.ts");
		const w = 160;
		const h = 90;
		const specs = planBatch(7, {
			count: 6,
			variety: "wild",
			kind: "mix",
			palette: null,
		});
		const blobs: Blob[] = await renderInPool(
			specs.map((spec: unknown) => ({ spec, width: w, height: h })),
			{
				workers: 3,
				spawn: spawnRenderWorker,
				fallback: () => {
					throw new Error("A render worker failed");
				},
			},
		);
		const pixels = async (blob: Blob) => {
			const c = new OffscreenCanvas(w, h);
			const ctx = c.getContext("2d")!;
			ctx.drawImage(await createImageBitmap(blob), 0, 0);
			return ctx.getImageData(0, 0, w, h).data;
		};
		const out: PoolReport[] = [];
		for (const [i, spec] of specs.entries()) {
			const a = await pixels(blobs[i]);
			const b = await pixels(await renderPng(spec, w, h));
			let sum = 0;
			let lo = 765;
			let hi = 0;
			for (let p = 0; p < a.length; p += 4) {
				for (let c = 0; c < 4; c++) sum += Math.abs(a[p + c] - b[p + c]);
				const v = a[p] + a[p + 1] + a[p + 2];
				lo = Math.min(lo, v);
				hi = Math.max(hi, v);
			}
			const info = await readGenerated(
				new File([blobs[i]], "x.png", { type: "image/png" }),
			);
			out.push({
				gen: spec.gen,
				distance: sum / a.length,
				blank: hi - lo < 6,
				specKept: JSON.stringify(info?.spec) === JSON.stringify(spec),
			});
		}
		return out;
	});
	expect(reports).toHaveLength(6);
	for (const r of reports) {
		expect(r.blank, r.gen).toBe(false);
		expect(r.specKept, r.gen).toBe(true);
		expect(r.distance, r.gen).toBeLessThan(1);
	}
}

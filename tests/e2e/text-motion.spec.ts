import { expect, test, type Page } from "@playwright/test";
import { openEditor, PREVIEW_CANVAS } from "./app";
import { BLUE } from "./fixtures";

/** A text clip's Motion row moves its text on the preview. */

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw new Error(`uncaught page error: ${error.message}`);
	});
});

/** The middle of the text on the blue frame, as fractions of its size; null with
 * none. Selected text is tinted, so anything bright in red or green counts. */
async function textCentre(
	page: Page,
): Promise<{ x: number; y: number } | null> {
	return page.evaluate(async (selector) => {
		const source = document.querySelector(selector) as HTMLCanvasElement;
		const w = 160;
		const h = 90;
		const pixels = await new Promise<Uint8ClampedArray>((resolve) =>
			requestAnimationFrame(() => {
				const off = document.createElement("canvas");
				off.width = w;
				off.height = h;
				const ctx = off.getContext("2d", { willReadFrequently: true })!;
				ctx.drawImage(source, 0, 0, w, h);
				resolve(ctx.getImageData(0, 0, w, h).data);
			}),
		);
		let sx = 0;
		let sy = 0;
		let n = 0;
		for (let i = 0; i < pixels.length; i += 4) {
			if (pixels[i] < 120 && pixels[i + 1] < 120) continue;
			const p = i / 4;
			sx += p % w;
			sy += Math.floor(p / w);
			n++;
		}
		return n === 0 ? null : { x: sx / n / w, y: sy / n / h };
	}, PREVIEW_CANVAS);
}

test("moving a text clip's Motion slider moves its text", async ({ page }) => {
	await openEditor(page, { sources: [["blue.png", BLUE]], size: 360 });
	await page.getByRole("button", { name: "Text timeline" }).click();
	await page.getByRole("button", { name: "Text 1", exact: true }).click();
	await page.getByRole("tab", { name: "Text clip" }).click();
	await page.getByPlaceholder("Type the text for this clip").fill("HELLO");

	await expect.poll(() => textCentre(page)).not.toBeNull();
	const before = (await textCentre(page))!;
	expect(before.x).toBeCloseTo(0.5, 1);

	await page.getByRole("tab", { name: "Chain" }).click();
	const motion = page.locator('[data-effect-id^="motion-"]');
	await expect(motion).toHaveCount(1);
	await motion.getByRole("button", { name: /Motion/ }).click();
	await motion.locator('input[id$="-moveX"]').first().fill("0.25");

	await expect
		.poll(async () => (await textCentre(page))?.x ?? 0)
		.toBeGreaterThan(0.7);
	const after = (await textCentre(page))!;
	expect(after.y).toBeCloseTo(before.y, 1);
});

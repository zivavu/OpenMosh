import { expect, test } from "@playwright/test";
import { modeToggle, PREVIEW_CANVAS, selectMode } from "./app";
import { pngBytes, RED } from "./fixtures";

test("switching modes moves neither the tabs nor the panel", async ({
	page,
}) => {
	await page.goto("/");
	const boxes = [];
	for (const mode of ["Single", "Editor", "Slideshow"] as const) {
		await selectMode(page, mode);
		const tabs = (await modeToggle(page).boundingBox())!;
		const panel = (await page.locator(".panel").boundingBox())!;
		boxes.push({ tabsY: tabs.y, panelY: panel.y, height: panel.height });
	}
	expect(boxes[1]).toEqual(boxes[0]);
	expect(boxes[2]).toEqual(boxes[0]);
});

test("the corner demo toggle is clickable", async ({ page }) => {
	await page.goto("/");
	const animate = page.getByRole("button", { name: "ANIMATE" });
	await animate.click();
	const stop = page.getByRole("button", { name: "STOP" });
	await expect(stop).toBeVisible();
	await stop.click();
	await expect(animate).toBeVisible();
});

test("images the installed app is opened with go to the selected mode", async ({
	page,
}) => {
	// What the browser hands an installed app picked from "Open with".
	await page.addInitScript(
		(base64s: string[]) => {
			const handles = base64s.map((b64, i) => ({
				getFile: async () =>
					new File(
						[Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))],
						`opened-${i}.png`,
						{ type: "image/png" },
					),
			}));
			// Chromium has its own, which only a real launch fills.
			Object.defineProperty(window, "launchQueue", {
				value: {
					setConsumer: (take: (p: { files: unknown[] }) => void) =>
						Object.assign(window, { launch: () => take({ files: handles }) }),
				},
			});
		},
		[pngBytes(RED).toString("base64"), pngBytes(RED).toString("base64")],
	);
	await page.goto("/");
	await selectMode(page, "Slideshow");
	await page.evaluate(() => (window as unknown as { launch(): void }).launch());
	await expect(page.locator(PREVIEW_CANVAS)).toBeAttached({ timeout: 30_000 });
	await expect(page).toHaveURL(/#slideshow/);
});

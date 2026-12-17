import { expect, test } from "@playwright/test";
import { PREVIEW_CANVAS, recordButton, selectMode, waitForSaved } from "./app";
import { BLUE, imageFile, RED, trackFile } from "./fixtures";

/** Deep into a long export the browser can fail a slide's read for a moment. One
 * failure used to blank that slide for the rest of the video. */

test("a slideshow export retries a slide that fails to load", async ({
	page,
}) => {
	page.on("pageerror", (error) => {
		throw new Error(`uncaught page error: ${error.message}`);
	});
	await page.goto("/");
	await selectMode(page, "Slideshow");
	await page
		.locator('input[type="file"][accept*="audio"]')
		.setInputFiles(trackFile("song.wav", { seconds: 3 }));
	await page
		.locator('input[type="file"][accept*="image/png"]')
		.setInputFiles([imageFile("red.png", RED), imageFile("blue.png", BLUE)]);
	await expect(page.locator(PREVIEW_CANVAS)).toBeAttached({ timeout: 30_000 });
	await waitForSaved(page);

	// Every slide's first reads fail, as they would under memory pressure.
	await page.evaluate(() => {
		const real = window.fetch;
		let failures = 0;
		window.fetch = (input, init) => {
			const url = input instanceof Request ? input.url : String(input);
			if (url.startsWith("blob:") && failures < 3) {
				failures++;
				return Promise.reject(new TypeError("Failed to fetch"));
			}
			return real(input, init);
		};
	});

	await recordButton(page).click();
	const download = page.waitForEvent("download", { timeout: 120_000 });
	await page.getByRole("button", { name: /Start Recording/ }).click();
	await download;
	await expect(page.getByText("couldn't be read")).toHaveCount(0);
});

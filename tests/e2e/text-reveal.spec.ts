import { expect, test } from "@playwright/test";
import { addTextClip, openEditor, textCentre } from "./app";
import { BLUE } from "./fixtures";

/** A text lane's reveal brings its words in one at a time on the preview. */

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw new Error(`uncaught page error: ${error.message}`);
	});
});

test("word by word shows only the first word at a clip's start", async ({
	page,
}) => {
	await openEditor(page, { sources: [["blue.png", BLUE]], size: 360 });
	await addTextClip(page, "ONE TWO");
	await expect.poll(() => textCentre(page)).not.toBeNull();
	const whole = (await textCentre(page))!;

	await page.getByLabel("Reveal").selectOption("words");
	await page.getByLabel("Fade each in").uncheck();
	await expect
		.poll(async () => (await textCentre(page))?.share ?? 0)
		.toBeLessThan(whole.share * 0.75);
	const first = (await textCentre(page))!;
	expect(first.x).toBeLessThan(whole.x);

	// Dimmed all the way up, what's still to come shows in full.
	await page.locator("#tc-reveal-ghost").fill("1");
	await expect
		.poll(async () => (await textCentre(page))?.share ?? 0)
		.toBeCloseTo(whole.share, 2);
});

import { expect, test } from "@playwright/test";
import { addTextClip, openEditor, textCentre } from "./app";
import { BLUE } from "./fixtures";

/** A text clip's Motion row moves its text on the preview. */

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw new Error(`uncaught page error: ${error.message}`);
	});
});

test("moving a text clip's Motion slider moves its text", async ({ page }) => {
	await openEditor(page, { sources: [["blue.png", BLUE]], size: 360 });
	await addTextClip(page, "HELLO");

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

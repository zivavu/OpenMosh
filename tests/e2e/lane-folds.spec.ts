import { expect, test } from "@playwright/test";
import { openSingle } from "./app";
import { BLUE } from "./fixtures";

test("Fold all goes with the last lane on screen in single mode", async ({
	page,
}) => {
	await openSingle(page, "blue.png", BLUE);
	const textTimeline = page.getByRole("button", { name: "Text timeline" });
	const foldAll = page.getByRole("button", { name: "Fold all" });

	await textTimeline.click();
	await expect(foldAll).toBeVisible();

	await textTimeline.click();
	await expect(foldAll).toHaveCount(0);
});

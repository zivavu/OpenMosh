import { expect, test, type Page } from "@playwright/test";
import {
	canvasStats,
	openEditor,
	PREVIEW_CANVAS,
	selectClip,
	selectMode,
	waitForRender,
} from "./app";
import {
	GREEN,
	movingSquareGif,
	RED,
	subjectImageFile,
	trackFile,
} from "./fixtures";

/** Edit media opens from the rail and from a clip's panel, and both report to one
 * flag. A clip panel's editor once fought the rail's "closed" in an endless update loop. */

const errors: string[] = [];

test.beforeEach(async ({ page }) => {
	errors.length = 0;
	page.on("pageerror", (error) => errors.push(error.message));
	page.on("console", (msg) => {
		if (msg.type() === "error") errors.push(msg.text());
	});
});

function editDialog(page: Page) {
	return page.getByRole("dialog", { name: "Edit media" });
}

async function closeAndCheck(page: Page) {
	await editDialog(page).getByRole("button", { name: "Close" }).click();
	await expect(editDialog(page)).toBeHidden();
	expect(
		errors.filter((e) => /effect_update_depth|update depth/i.test(e)),
	).toEqual([]);
}

test("an image opens in Edit media from its clip's panel", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
	await selectClip(page, 0);

	await page.getByRole("button", { name: "Edit red.png" }).last().click();
	await expect(editDialog(page)).toBeVisible();
	// The loop took a few frames to blow up; give it time to.
	await page.waitForTimeout(500);
	await expect(editDialog(page)).toBeVisible();
	await closeAndCheck(page);
});

test("an image opens in Edit media from the rail", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
	await selectClip(page, 0);

	const railEdit = page.locator(".rail-edit").first();
	await railEdit.hover({ force: true });
	await railEdit.click({ force: true });
	await expect(editDialog(page)).toBeVisible();
	await page.waitForTimeout(500);
	await expect(editDialog(page)).toBeVisible();
	await closeAndCheck(page);
});

test("Motion takes out a GIF's still background", async ({ page }) => {
	await page.goto("/");
	await selectMode(page, "Editor");
	await page
		.locator('input[type="file"][accept*="audio"]')
		.setInputFiles(trackFile());
	await page
		.locator('input[type="file"][accept*="image/png"]')
		.setInputFiles(movingSquareGif("walk.gif", GREEN, RED));
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	const before = await waitForRender(page);
	expect(before.mean.g).toBeGreaterThan(100);

	const railEdit = page.locator(".rail-edit").first();
	await railEdit.hover({ force: true });
	await railEdit.click({ force: true });
	const dialog = editDialog(page);
	await dialog.getByRole("button", { name: "Motion" }).click();
	await dialog.getByLabel("Keep what moves").check();
	await expect(dialog.getByRole("button", { name: "Find again" })).toBeVisible({
		timeout: 20_000,
	});
	await closeAndCheck(page);

	// The square stays; the green it crossed is gone.
	await expect
		.poll(async () => (await canvasStats(page)).mean.g, { timeout: 10_000 })
		.toBeLessThan(40);
	const after = await canvasStats(page);
	expect(after.mean.r).toBeGreaterThan(after.mean.g);
	expect(errors.filter((e) => /shader|WebGL|GL_/i.test(e))).toEqual([]);
});

test("Cutout takes out an image's backdrop", async ({ page }) => {
	await page.goto("/");
	await selectMode(page, "Editor");
	await page
		.locator('input[type="file"][accept*="audio"]')
		.setInputFiles(trackFile());
	await page
		.locator('input[type="file"][accept*="image/png"]')
		.setInputFiles(subjectImageFile("subject.png", GREEN, RED));
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	const before = await waitForRender(page);
	expect(before.mean.g).toBeGreaterThan(100);

	const railEdit = page.locator(".rail-edit").first();
	await railEdit.hover({ force: true });
	await railEdit.click({ force: true });
	const dialog = editDialog(page);
	await dialog.getByRole("button", { name: "Cutout" }).click();
	await dialog.getByLabel("Remove background").check();
	await expect(dialog.getByLabel("Remove background")).toBeChecked();
	await closeAndCheck(page);

	// The square stays; the green around it is gone.
	await expect
		.poll(async () => (await canvasStats(page)).mean.g, { timeout: 10_000 })
		.toBeLessThan(40);
	const after = await canvasStats(page);
	expect(after.mean.r).toBeGreaterThan(after.mean.g);
	expect(errors.filter((e) => /shader|WebGL|GL_/i.test(e))).toEqual([]);
});

test("Erase and Cutout paint with one brush", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
	const railEdit = page.locator(".rail-edit").first();
	await railEdit.hover({ force: true });
	await railEdit.click({ force: true });
	const dialog = editDialog(page);

	await dialog.getByRole("button", { name: "Erase", exact: true }).click();
	const box = (await dialog.getByLabel("Media preview").boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await expect(dialog.locator(".brush-ring")).toBeVisible();
	await dialog.getByRole("button", { name: "Keep", exact: true }).click();
	await dialog.getByLabel("Brush size").fill("0.3");

	await dialog.getByRole("button", { name: "Cutout", exact: true }).click();
	await expect(
		dialog.getByRole("button", { name: "Keep", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(dialog.getByLabel("Brush size")).toHaveValue("0.3");
	await closeAndCheck(page);
});

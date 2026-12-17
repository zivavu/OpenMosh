import { expect, test, type Page } from "@playwright/test";
import {
	addTextClip,
	nearestColor,
	openEditor,
	PREVIEW_CANVAS,
	waitForRender,
} from "./app";
import { BLUE, GREEN, RED } from "./fixtures";

/** A colour field's pipette takes its colour from the preview under the next click. */

/** The text clip's Color field: its swatch, hex and pipette share a row. */
function colorRow(page: Page) {
	return page.locator("#tc-color").locator("..");
}

function hexField(page: Page) {
	return colorRow(page).getByLabel("Hex color");
}

function pipette(page: Page) {
	return colorRow(page).getByRole("button", {
		name: "Pick a color from the picture",
	});
}

function hexToRgb(hex: string) {
	const n = parseInt(hex.replace("#", ""), 16);
	return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

async function clickPreviewCorner(page: Page) {
	const box = (await page.locator(PREVIEW_CANVAS).boundingBox())!;
	await page.mouse.click(box.x + box.width * 0.08, box.y + box.height * 0.08);
}

test("picks the text colour from the preview", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
	await addTextClip(page, "probe");
	await expect(hexField(page)).toHaveValue("#ffffff");

	const probe = pipette(page);
	await probe.click();
	await expect(probe).toHaveAttribute("aria-pressed", "true");
	await clickPreviewCorner(page);

	await expect(probe).toHaveAttribute("aria-pressed", "false");
	await expect(hexField(page)).not.toHaveValue("#ffffff");
	const picked = hexToRgb(await hexField(page).inputValue());
	expect(nearestColor(picked, { RED, GREEN, BLUE })).toBe("RED");
	// The click went to the probe, so the text clip stays open.
	await expect(page.locator("#tc-color")).toBeVisible();
});

test("Escape puts the probe away without a change", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
	await addTextClip(page, "probe");

	const probe = pipette(page);
	await probe.click();
	await page.keyboard.press("Escape");
	await expect(probe).toHaveAttribute("aria-pressed", "false");
	await expect(hexField(page)).toHaveValue("#ffffff");
	// Escape belonged to the probe: the clip panel stays open.
	await expect(page.locator("#tc-color")).toBeVisible();
});

test("Edit media's key colour comes from the source frame", async ({
	page,
}) => {
	await openEditor(page, { sources: [["green.png", GREEN]] });
	await waitForRender(page);
	const railEdit = page.locator(".rail-edit").first();
	await railEdit.hover({ force: true });
	await railEdit.click({ force: true });
	const dialog = page.getByRole("dialog", { name: "Edit media" });
	await dialog.getByRole("button", { name: "Key", exact: true }).click();

	const row = dialog.locator("#ck-color").locator("..");
	await row
		.getByRole("button", { name: "Pick a color from the picture" })
		.click();
	const canvas = dialog.getByLabel("Media preview");
	const box = (await canvas.boundingBox())!;
	await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
	await expect(page.locator(".color-probe-chip")).toBeVisible();
	await page.mouse.down();
	await page.mouse.up();

	await expect(dialog).toBeVisible();
	const hex = await row.getByLabel("Hex color").inputValue();
	expect(nearestColor(hexToRgb(hex), { RED, GREEN, BLUE })).toBe("GREEN");
});

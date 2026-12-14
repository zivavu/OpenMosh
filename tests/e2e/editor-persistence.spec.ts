import { expect, test, type Page } from "@playwright/test";
import {
	expectOnlySong,
	poolCount,
	liveEffectNames,
	liveEffects,
	openEditor,
	PREVIEW_CANVAS,
	PROJECT_INPUT,
	clipMoshButton,
	mediaClips,
	renameOnlySong,
	saveProjectButton,
	selectMode,
	selectClip,
	splitClipAt,
	waitForRender,
	waitForSaved,
} from "./app";
import { BLUE, GREEN, RED } from "./fixtures";

/** Resuming an edit after a reload. Everything here crosses IndexedDB (the media pool,
 * the timeline, the localStorage mirror); the failure mode is work that looks saved and isn't. */

async function openSavedSong(page: Page) {
	await page.locator(".saved-item").first().click();
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await waitForRender(page);
}

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw new Error(`uncaught page error: ${error.message}`);
	});
});

test("a song worked on is offered back, and reopening it restores the cuts, the pool and every chain", async ({
	page,
}) => {
	await openEditor(page, {
		sources: [
			["red.png", RED],
			["green.png", GREEN],
			["blue.png", BLUE],
		],
	});
	await waitForRender(page);

	await splitClipAt(page, 0.5);
	await selectClip(page, 0);
	await clipMoshButton(page).click();
	await expect(liveEffects(page)).not.toHaveCount(0);
	const rolled = await liveEffectNames(page);
	expect(rolled.length).toBeGreaterThan(0);
	await waitForSaved(page);

	await page.goto("/");
	await selectMode(page, "Editor");
	await expect(page.locator(".recent-head .rack-label")).toHaveText("Recent");
	await expect(page.locator(".saved-item")).toHaveCount(1);
	await expect(page.locator(".saved-item")).toContainText("track.wav");
	// The pool belongs to the song, the opening file included, so three files in is three back.
	await expect(page.locator(".saved-item .saved-count")).toHaveText("3 srcs");
	await openSavedSong(page);

	await expect(mediaClips(page)).toHaveCount(2);
	// The whole pool came back, not just the source the clips point at.
	await expect(poolCount(page)).toHaveText(/^3\s+sources$/i);
	await selectClip(page, 0);
	expect(await liveEffectNames(page)).toEqual(rolled);
	// The clip never moshed is still clean, not inheriting its neighbour's chain.
	await selectClip(page, 1);
	await expect(liveEffects(page)).toHaveCount(0);
});

test("a sequence opened from one file is offered back with it", async ({
	page,
}) => {
	// The one file is the whole pool, and the pool is the song's, so this is as resumable as any.
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
	await splitClipAt(page, 0.5);
	await waitForSaved(page);

	await page.goto("/");
	await selectMode(page, "Editor");
	await expect(page.locator(".saved-item")).toHaveCount(1);
	await expect(page.locator(".saved-item .saved-count")).toHaveText("1 src");
});

test("a reload mid-edit doesn't lose the last change", async ({ page }) => {
	await openEditor(page, {
		sources: [
			["red.png", RED],
			["green.png", GREEN],
		],
	});
	await waitForRender(page);
	await splitClipAt(page, 0.25);
	await splitClipAt(page, 0.75);
	await expect(mediaClips(page)).toHaveCount(3);
	// Reloaded straight away, inside the save debounce: only the pagehide flush can keep the last cut.
	await page.reload();
	// The editor resumes the song it was on.
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await waitForRender(page);
	await expect(mediaClips(page)).toHaveCount(3);
});

test("the output format stays picked across a reload", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
	const settings = page.getByRole("button", { name: "Mosh settings" });
	const png = page.getByRole("button", { name: "PNG", exact: true });
	await settings.click();
	await png.click();
	await expect(png).toHaveAttribute("aria-pressed", "true");
	await page.reload();
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await settings.click();
	await expect(png).toHaveAttribute("aria-pressed", "true");
});

test("an idle tab leaving doesn't save over another tab's newer work", async ({
	page,
}) => {
	await openEditor(page, {
		sources: [
			["red.png", RED],
			["green.png", GREEN],
		],
	});
	await waitForRender(page);
	await splitClipAt(page, 0.5);
	await waitForSaved(page);

	const other = await page.context().newPage();
	await other.goto(page.url());
	await expect(other.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await waitForRender(other);
	await expect(mediaClips(other)).toHaveCount(2);
	await splitClipAt(other, 0.75);
	await expect(mediaClips(other)).toHaveCount(3);
	await waitForSaved(other);

	// The first tab, untouched since, leaves and opens the project again. The second
	// stays put: its own leaving would write its copy back either way.
	await page.goto("/");
	await selectMode(page, "Editor");
	await openSavedSong(page);
	await expect(mediaClips(page)).toHaveCount(3);
});

test("a project saved to a file comes back after storage is cleared", async ({
	page,
}) => {
	await openEditor(page, {
		sources: [
			["red.png", RED],
			["green.png", GREEN],
			["blue.png", BLUE],
		],
	});
	await waitForRender(page);
	await splitClipAt(page, 0.5);
	await selectClip(page, 0);
	await clipMoshButton(page).click();
	await expect(liveEffects(page)).not.toHaveCount(0);
	const rolled = await liveEffectNames(page);
	expect(rolled.length).toBeGreaterThan(0);
	await waitForSaved(page);

	// Save the whole project from the top bar.
	const downloadPromise = page.waitForEvent("download");
	await saveProjectButton(page).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/\.openmosh$/);
	const filePath = await download.path();
	expect(filePath).toBeTruthy();

	// Wipe everything the app stored, so the file is the only copy left.
	await page.goto("/");
	await page.evaluate(async () => {
		localStorage.clear();
		// Back off, as the config set it: the demo starves a CI runner's CPU.
		localStorage.setItem(
			"openmosh-settings",
			JSON.stringify({ demoBackground: false }),
		);
		const dbs = await indexedDB.databases();
		await Promise.all(
			dbs.map(
				(db) =>
					new Promise<void>((resolve) => {
						if (!db.name) return resolve();
						const req = indexedDB.deleteDatabase(db.name);
						req.onsuccess = req.onerror = req.onblocked = () => resolve();
					}),
			),
		);
	});
	await page.reload();
	await selectMode(page, "Editor");
	await expect(page.locator(".saved-item")).toHaveCount(0);

	// Open the file back through the upload screen's project picker.
	await page.locator(PROJECT_INPUT).setInputFiles(filePath!);
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await waitForRender(page);

	// The cuts, the chain and the whole pool came back.
	await expect(mediaClips(page)).toHaveCount(2);
	await expect(poolCount(page)).toHaveText(/^3\s+sources$/i);
	await selectClip(page, 0);
	expect(await liveEffectNames(page)).toEqual(rolled);
	await selectClip(page, 1);
	await expect(liveEffects(page)).toHaveCount(0);
});

test("opening a file of a stored project offers that project back", async ({
	page,
}) => {
	await openEditor(page, {
		sources: [
			["red.png", RED],
			["green.png", GREEN],
		],
	});
	await waitForRender(page);
	await splitClipAt(page, 0.5);
	await waitForSaved(page);
	const downloadPromise = page.waitForEvent("download");
	await saveProjectButton(page).click();
	const filePath = await (await downloadPromise).path();

	const openFile = async () => {
		await page.goto("/");
		await selectMode(page, "Editor");
		await page.locator(PROJECT_INPUT).setInputFiles(filePath!);
	};
	const prompt = page.getByRole("alertdialog", {
		name: "Already in your projects",
	});

	await openFile();
	await prompt.getByRole("button", { name: "Open it" }).click();
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await waitForRender(page);
	await expect(mediaClips(page)).toHaveCount(2);

	await page.goto("/");
	await selectMode(page, "Editor");
	await expect(page.locator(".saved-item")).toHaveCount(1);

	// A second copy is still one click away, and is itself recognised next time.
	await openFile();
	await prompt.getByRole("button", { name: "Import a copy" }).click();
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await waitForRender(page);
	await waitForSaved(page);
	await page.goto("/");
	await selectMode(page, "Editor");
	await expect(page.locator(".saved-item")).toHaveCount(2);

	await openFile();
	await expect(prompt).toBeVisible();
});

test("renaming the song doesn't add a copy of it when the project reopens", async ({
	page,
}) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForSaved(page);
	const url = page.url();

	await renameOnlySong(page, "Renamed");

	await page.goto("/");
	await page.goto(url);
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	await expectOnlySong(page, "Renamed");
});

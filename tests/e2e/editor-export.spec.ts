import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import {
	addTextClip,
	mediaClips,
	openEditor,
	recordButton,
	clipMoshButton,
	selectClip,
	splitClipAt,
	waitForRender,
} from "./app";
import { GREEN, RED } from "./fixtures";

/** Exporting the timeline to a file. The one irreversible thing the app does, and the last
 * place a user finds out something is wrong: every layer is live here, so this is slow. */

/** Short on purpose: the export renders every frame through a software rasterizer. */
const TRACK_SECONDS = 3;

async function exportAt(page: Page, fps: "15" | "24" = "15") {
	await recordButton(page).click();
	await page.selectOption("#rec-fps", fps);
	const download = page.waitForEvent("download", { timeout: 120_000 });
	await page.getByRole("button", { name: "Start Recording" }).click();
	return download;
}

/** Hand the exported file back to the browser and see if it will play it. */
async function probe(page: Page, path: string) {
	const base64 = readFileSync(path).toString("base64");
	return page.evaluate(async (data) => {
		const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
		const url = URL.createObjectURL(new Blob([bytes], { type: "video/webm" }));
		const video = document.createElement("video");
		video.muted = true;
		video.src = url;
		const result = await new Promise<{
			duration: number;
			width: number;
			height: number;
		} | null>((resolve) => {
			video.onloadedmetadata = () =>
				resolve({
					duration: video.duration,
					width: video.videoWidth,
					height: video.videoHeight,
				});
			video.onerror = () => resolve(null);
			setTimeout(() => resolve(null), 15_000);
		});
		URL.revokeObjectURL(url);
		return result;
	}, base64);
}

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw new Error(`uncaught page error: ${error.message}`);
	});
});

test("records a cut, moshed timeline to a playable WebM as long as the song", async ({
	page,
}) => {
	await openEditor(page, {
		sources: [
			["red.png", RED],
			["green.png", GREEN],
		],
		track: { seconds: TRACK_SECONDS },
	});
	await waitForRender(page);
	// The clip machinery in the loop: a cut, and a rolled chain on one side of it.
	await splitClipAt(page, 0.5);
	await selectClip(page, 0);
	await clipMoshButton(page).click();

	const file = await exportAt(page);
	expect(file.suggestedFilename()).toMatch(/-\d{4}-\d{2}-\d{2}-\d{4}\.webm$/);

	const path = (await file.path())!;
	const bytes = readFileSync(path);
	// EBML magic. A zero-length or half-muxed file still downloads happily.
	expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
	expect(bytes.length).toBeGreaterThan(2000);

	const played = await probe(page, path);
	expect(played, "the exported file wouldn't load as a video").not.toBeNull();
	expect(played!.width).toBeGreaterThan(0);
	expect(played!.height).toBeGreaterThan(0);
	// A frame or so of slack at each end; this guards an export that stops early or runs away.
	expect(played!.duration).toBeGreaterThan(TRACK_SECONDS - 0.5);
	expect(played!.duration).toBeLessThan(TRACK_SECONDS + 1);
});

/** The exported video's middle frame as the browser plays it: the alpha at a corner,
 * and the most anywhere. */
async function playedAlpha(page: Page, path: string) {
	const base64 = readFileSync(path).toString("base64");
	return page.evaluate(async (data) => {
		const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
		const url = URL.createObjectURL(new Blob([bytes], { type: "video/webm" }));
		const video = document.createElement("video");
		video.muted = true;
		video.src = url;
		await new Promise((resolve, reject) => {
			video.onloadeddata = resolve;
			video.onerror = reject;
		});
		video.currentTime = video.duration / 2;
		await new Promise((resolve) => (video.onseeked = resolve));
		const canvas = document.createElement("canvas");
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
		ctx.drawImage(video, 0, 0);
		const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
		URL.revokeObjectURL(url);
		let most = 0;
		for (let i = 3; i < pixels.length; i += 4) most = Math.max(most, pixels[i]);
		return { corner: pixels[3], most };
	}, base64);
}

test("a transparent export keeps the empty frame see-through", async ({
	page,
}) => {
	await openEditor(page, {
		sources: [["red.png", RED]],
		track: { seconds: 1 },
		size: 240,
	});
	await waitForRender(page);
	// Nothing under the text but the blank base.
	await mediaClips(page).first().click();
	await page.keyboard.press("Delete");
	await expect(mediaClips(page)).toHaveCount(0);
	await addTextClip(page, "HI");

	await recordButton(page).click();
	await page.selectOption("#rec-fps", "15");
	await page
		.getByRole("group", { name: "Background" })
		.getByRole("button", { name: "Transparent" })
		.click();
	const download = page.waitForEvent("download", { timeout: 120_000 });
	await page.getByRole("button", { name: "Start Recording" }).click();
	const path = (await (await download).path())!;

	const alpha = await playedAlpha(page, path);
	expect(alpha.corner).toBeLessThan(10);
	expect(alpha.most).toBeGreaterThan(200);
});

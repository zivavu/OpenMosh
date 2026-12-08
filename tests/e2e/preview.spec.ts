import { expect, test } from "@playwright/test";
import { nearestColor, openEditor, PREVIEW_CANVAS, waitForRender } from "./app";
import { BLUE, pngBytes, RED } from "./fixtures";

/**
 * The production build, served as it ships, where every other spec runs on the dev
 * server. What only a build has: hashed chunks loaded lazily, the service worker's
 * file list, and the static pages Vercel serves beside the app.
 */

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw new Error(`uncaught page error: ${error.message}`);
	});
});

test("the built app opens the editor, whose code loads on demand", async ({
	page,
}) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	await waitForRender(page);
});

test("the service worker lists only files the build serves", async ({
	request,
}) => {
	const sw = await (await request.get("/sw.js")).text();
	const precache = JSON.parse(
		/const PRECACHE = (\[.*?\]);/.exec(sw)![1],
	) as string[];
	expect(precache).toContain("/index.html");
	expect(precache.some((f) => f.startsWith("/assets/"))).toBe(true);
	expect(sw).toMatch(/const VERSION = "[0-9a-f]{12}";/);
	// One missing file fails the worker's whole install.
	for (const file of precache) {
		expect((await request.get(file)).status(), file).toBe(200);
	}
});

test("the about page and the not-found page are plain HTML", async ({
	request,
}) => {
	const home = await (await request.get("/")).text();
	expect(home).toContain('href="/about"');
	const about = await (await request.get("/about/")).text();
	expect(about).toContain("<title>About OpenMosh");
	const missing = await (
		await request.get("/no-such-page", { headers: { accept: "text/html" } })
	).text();
	expect(missing).toContain("<title>Page not found");
});

test("an image shared to the installed app opens in single mode", async ({
	page,
}) => {
	await page.goto("/");
	// Shares reach the app through its service worker, so it has to be in charge.
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
		if (navigator.serviceWorker.controller) return;
		await new Promise((resolve) =>
			navigator.serviceWorker.addEventListener("controllerchange", resolve, {
				once: true,
			}),
		);
	});
	// What the OS share sheet sends: a multipart POST to the manifest's share_target.
	await page.evaluate((base64) => {
		const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
		const files = new DataTransfer();
		files.items.add(new File([bytes], "shared.png", { type: "image/png" }));
		const input = Object.assign(document.createElement("input"), {
			type: "file",
			name: "media",
		});
		input.files = files.files;
		const form = Object.assign(document.createElement("form"), {
			method: "post",
			action: "/share-target",
			enctype: "multipart/form-data",
		});
		form.append(input);
		document.body.append(form);
		form.submit();
	}, pngBytes(RED).toString("base64"));

	await expect(page).toHaveURL(/\/#single/);
	expect(page.url()).not.toContain("shared");
	await expect(page.locator(PREVIEW_CANVAS)).toBeVisible({ timeout: 30_000 });
	const stats = await waitForRender(page);
	expect(nearestColor(stats.mean, { RED, BLUE })).toBe("RED");
});

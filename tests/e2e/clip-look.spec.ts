import { expect, test, type Page } from "@playwright/test";
import {
	addTextClip,
	clipMoshButton,
	liveEffectNames,
	mediaClips,
	openEditor,
	selectClip,
	splitClipAt,
	waitForRender,
} from "./app";

/** Ctrl+V onto picked clips gives them the copied clip's look (effects, fades) and
 * leaves what they show alone, across lane kinds. */

const fadeIn = async (page: Page) => {
	await page.getByRole("tab", { name: "Media clip" }).click();
	return page
		.locator(".row", { has: page.locator("#mc-fade-in") })
		.locator(".val")
		.innerText();
};
const effectsOn = async (page: Page) => {
	await page.getByRole("tab", { name: "Chain" }).click();
	return liveEffectNames(page);
};

test("a copied clip's effects and fades paste onto another clip", async ({
	page,
}) => {
	await openEditor(page, { sources: [["pattern.png", "pattern"]] });
	await waitForRender(page);
	await splitClipAt(page, 0.5);
	await expect(mediaClips(page)).toHaveCount(2);

	await selectClip(page, 0);
	await clipMoshButton(page).click();
	const effects = await effectsOn(page);
	expect(effects.length).toBeGreaterThan(0);
	await page.getByRole("tab", { name: "Media clip" }).click();
	await page.locator("#mc-fade-in").evaluate((el: HTMLInputElement) => {
		el.value = String(Number(el.max) / 2);
		el.dispatchEvent(new Event("input", { bubbles: true }));
	});
	const fade = await fadeIn(page);
	expect(fade).not.toBe("none");

	await page.keyboard.press("Control+c");
	await mediaClips(page).nth(1).click();
	await expect.poll(() => effectsOn(page)).not.toEqual(effects);
	await page.keyboard.press("Control+v");

	await expect.poll(() => effectsOn(page)).toEqual(effects);
	await expect.poll(() => fadeIn(page)).toBe(fade);
	// Onto the pick, not as a new clip.
	await expect(mediaClips(page)).toHaveCount(2);
});

test("a media clip's effects paste onto a text clip, which keeps its words", async ({
	page,
}) => {
	await openEditor(page, { sources: [["pattern.png", "pattern"]] });
	await waitForRender(page);
	await selectClip(page, 0);
	await clipMoshButton(page).click();
	const effects = await effectsOn(page);
	expect(effects.length).toBeGreaterThan(0);
	await page.keyboard.press("Control+c");

	await addTextClip(page, "hello");
	const words = page.getByPlaceholder("Type the text for this clip");
	await words.blur();
	await page.keyboard.press("Control+v");

	// Its own motion stays; that only crosses between text clips.
	await expect.poll(() => effectsOn(page)).toEqual(["Motion", ...effects]);
	await page.getByRole("tab", { name: "Text clip" }).click();
	await expect(words).toHaveValue("hello");
	await expect(mediaClips(page)).toHaveCount(1);
});

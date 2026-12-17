import { expect, test } from "@playwright/test";
import { openEditor } from "./app";
import { RED } from "./fixtures";

/** Held past the end of a lane list that scrolls, a lane's grip scrolls the list on
 * and the lane keeps moving through the rows it brings in. */

test.use({ viewport: { width: 1280, height: 640 } });

test("dragging a lane past the list's edge scrolls it", async ({ page }) => {
	await openEditor(page, { sources: [["red.png", RED]] });
	const list = page.locator(".tl-layers");
	for (let i = 0; i < 12; i++) {
		await page.getByRole("button", { name: "Media lane" }).click();
	}
	await expect
		.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight + 40))
		.toBe(true);

	// The lowest media lane on screen, with the list scrolled to its foot.
	await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
	const id = await list.evaluate((el) => {
		const rows = [
			...el.querySelectorAll<HTMLElement>('.tl-row[data-lane-kind="media"]'),
		];
		rows.sort(
			(a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top,
		);
		return rows[0].dataset.layerId!;
	});
	const grip = page.locator(`[data-layer-id="${id}"] .lane-grip`);
	await expect(grip).not.toHaveAttribute("title", /^On top/);
	const from = (await grip.boundingBox())!;
	const top = (await list.boundingBox())!.y;

	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	// One move, then held still: the scroll alone carries the lane up.
	await page.mouse.move(from.x + from.width / 2, top - 20);
	await expect(grip).toHaveAttribute("title", /^On top/, { timeout: 10_000 });
	await page.mouse.up();
	await expect(grip).toBeInViewport();
});

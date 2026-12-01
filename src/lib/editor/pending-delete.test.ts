import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
	dismissToast,
	getToasts,
	runToastAction,
} from "../components/ui/toast.svelte";
import {
	flushPendingDeletes,
	isPendingDelete,
	queueRecentDelete,
} from "./pending-delete.svelte";

const lastToast = () => getToasts()[getToasts().length - 1];

async function clearAll() {
	await flushPendingDeletes();
	for (const t of [...getToasts()]) dismissToast(t.id);
}

beforeEach(clearAll);
afterEach(clearAll);

describe("queueRecentDelete", () => {
	it("hides the row immediately and restores it when Undo is clicked", () => {
		let ran = 0;
		queueRecentDelete("sequence", "p:1", "Night", {
			run: async () => {
				ran++;
			},
			duration: 0,
		});
		expect(isPendingDelete("sequence", "p:1")).toBe(true);
		expect(lastToast()?.message).toBe('Deleted "Night"');

		runToastAction(lastToast().id);
		expect(isPendingDelete("sequence", "p:1")).toBe(false);
		expect(ran).toBe(0);
	});

	it("commits the delete when the toast closes without Undo", async () => {
		let ran = 0;
		let committed = 0;
		queueRecentDelete("single", "s:1", "Still", {
			run: async () => {
				ran++;
			},
			onCommitted: () => {
				committed++;
			},
			duration: 0,
		});
		expect(isPendingDelete("single", "s:1")).toBe(true);

		dismissToast(lastToast().id);
		await flushPendingDeletes();

		expect(ran).toBe(1);
		expect(committed).toBe(1);
		expect(isPendingDelete("single", "s:1")).toBe(false);
	});

	it("restores the row and reports an error if storage rejects the delete", async () => {
		const origError = console.error;
		console.error = () => {};
		try {
			queueRecentDelete("slideshow", "sl:1", "Trip", {
				run: async () => {
					throw new Error("disk full");
				},
				duration: 0,
			});
			await flushPendingDeletes();
			expect(isPendingDelete("slideshow", "sl:1")).toBe(false);
			expect(lastToast()?.type).toBe("error");
		} finally {
			console.error = origError;
		}
	});
});

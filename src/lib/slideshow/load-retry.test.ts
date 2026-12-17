import { describe, expect, it } from "bun:test";
import { withRetries } from "./load-retry";

const noWait = async () => {};

function failing(times: number) {
	let calls = 0;
	return {
		load: async () => {
			calls++;
			if (calls <= times) throw new Error(`fail ${calls}`);
			return "ok";
		},
		calls: () => calls,
	};
}

describe("withRetries", () => {
	it("gets a read that fails for a moment", async () => {
		const read = failing(2);
		expect(await withRetries(read.load, undefined, [1, 1, 1], noWait)).toBe(
			"ok",
		);
		expect(read.calls()).toBe(3);
	});

	it("gives up after the last wait with the last error", async () => {
		const read = failing(10);
		const waits: number[] = [];
		await expect(
			withRetries(read.load, undefined, [5, 10], async (ms) => {
				waits.push(ms);
			}),
		).rejects.toThrow("fail 3");
		expect(waits).toEqual([5, 10]);
	});

	it("stops waiting once the export is cancelled", async () => {
		const abort = new AbortController();
		const read = failing(10);
		const run = withRetries(read.load, abort.signal, [60_000]);
		setTimeout(() => abort.abort(), 10);
		await expect(run).rejects.toMatchObject({ name: "AbortError" });
		expect(read.calls()).toBe(1);
	});

	it("doesn't retry a result, only a failure", async () => {
		let calls = 0;
		const value = await withRetries(
			async () => {
				calls++;
				return null;
			},
			undefined,
			[1],
			noWait,
		);
		expect(value).toBeNull();
		expect(calls).toBe(1);
	});
});

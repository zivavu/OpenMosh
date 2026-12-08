import { describe, expect, test } from "bun:test";
import { readShared } from "./incoming-files";

function fakeCache(entries: [string, Response][]) {
	const byUrl = new Map(entries);
	return {
		keys: async () =>
			[...byUrl.keys()].map((u) => new Request(`https://x.test${u}`)),
		match: async (request: RequestInfo | URL) =>
			byUrl.get(new URL(String((request as Request).url)).pathname),
	} as unknown as Cache;
}

const shared = (body: string, name: string, type?: string) =>
	new Response(new Blob([new TextEncoder().encode(body)], { type }), {
		headers: { "x-file-name": encodeURIComponent(name) },
	});

describe("readShared", () => {
	test("returns files in the order they were shared, past ten", async () => {
		const entries: [string, Response][] = [];
		for (let i = 11; i >= 0; i--)
			entries.push([
				`/shared-files/${i}`,
				shared("x", `f${i}.png`, "image/png"),
			]);
		const files = await readShared(fakeCache(entries));
		expect(files.map((f) => f.name)).toEqual(
			Array.from({ length: 12 }, (_, i) => `f${i}.png`),
		);
	});

	test("keeps names, types and contents", async () => {
		const [file] = await readShared(
			fakeCache([
				["/shared-files/0", shared("abc", "ząb kot.jpg", "image/jpeg")],
			]),
		);
		expect(file.name).toBe("ząb kot.jpg");
		expect(file.type).toBe("image/jpeg");
		expect(await file.text()).toBe("abc");
	});
});

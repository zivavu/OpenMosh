import { describe, expect, test } from "bun:test";
import { renderInPool, type RenderJob, type RenderPort } from "./render-pool";
import type { RenderRequest } from "./render-worker";
import type { GeneratedSpec } from "./types";

const jobs = (n: number): RenderJob[] =>
	Array.from({ length: n }, (_, i) => ({
		spec: { gen: "gradient" } as GeneratedSpec,
		width: i,
		height: 1,
	}));

const label = async (blob: Blob) => blob.text();

type Behaviour = (req: RenderRequest) => "ok" | "error" | "crash";

class FakePort extends EventTarget implements RenderPort {
	terminated = false;
	handled: number[] = [];
	constructor(
		readonly name: string,
		readonly behave: Behaviour = () => "ok",
	) {
		super();
	}
	postMessage(req: RenderRequest) {
		this.handled.push(req.id);
		const outcome = this.behave(req);
		setTimeout(
			() => {
				if (outcome === "crash") this.dispatchEvent(new Event("error"));
				else if (outcome === "error")
					this.dispatchEvent(
						new MessageEvent("message", { data: { id: req.id, error: "x" } }),
					);
				else
					this.dispatchEvent(
						new MessageEvent("message", {
							data: { id: req.id, blob: new Blob([`${req.width}`]) },
						}),
					);
			},
			// Finish out of order.
			(req.id * 7) % 5,
		);
	}
	terminate() {
		this.terminated = true;
	}
}

const fallback = async (job: RenderJob) => new Blob([`main ${job.width}`]);

describe("renderInPool", () => {
	test("returns blobs in job order and counts every one", async () => {
		const ports = [new FakePort("a"), new FakePort("b"), new FakePort("c")];
		let k = 0;
		const progress: number[] = [];
		const out = await renderInPool(jobs(10), {
			workers: 3,
			spawn: () => ports[k++],
			fallback,
			onDone: (done, total) => {
				expect(total).toBe(10);
				progress.push(done);
			},
		});
		expect(await Promise.all(out.map(label))).toEqual(
			Array.from({ length: 10 }, (_, i) => `${i}`),
		);
		expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
		expect(ports.every((p) => p.terminated)).toBe(true);
		expect(ports.every((p) => p.handled.length > 0)).toBe(true);
	});

	test("a worker that fails retires and its job renders on the main thread", async () => {
		const bad = new FakePort("bad", () => "error");
		const good = new FakePort("good");
		const ports = [bad, good];
		let k = 0;
		const out = await renderInPool(jobs(6), {
			workers: 2,
			spawn: () => ports[k++],
			fallback,
		});
		expect(bad.handled).toEqual([0]);
		expect(bad.terminated).toBe(true);
		expect(await Promise.all(out.map(label))).toEqual([
			"main 0",
			"1",
			"2",
			"3",
			"4",
			"5",
		]);
	});

	test("a crashed worker's job falls back too", async () => {
		const out = await renderInPool(jobs(3), {
			workers: 1,
			spawn: () => new FakePort("crashy", (r) => (r.id === 1 ? "crash" : "ok")),
			fallback,
		});
		expect(await Promise.all(out.map(label))).toEqual([
			"0",
			"main 1",
			"main 2",
		]);
	});

	test("without workers everything renders on the main thread", async () => {
		const out = await renderInPool(jobs(3), {
			workers: 2,
			spawn: () => {
				throw new Error("no workers here");
			},
			fallback,
		});
		expect(await Promise.all(out.map(label))).toEqual([
			"main 0",
			"main 1",
			"main 2",
		]);
	});

	test("no jobs, no work", async () => {
		expect(
			await renderInPool([], {
				workers: 0,
				spawn: () => new FakePort("x"),
				fallback,
			}),
		).toEqual([]);
	});
});

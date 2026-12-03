import { describe, expect, test } from "bun:test";
import { createBootScreen } from "./boot-screen";

const flushMicrotasks = () => Promise.resolve();

describe("createBootScreen", () => {
	test("releases at once when nothing holds it", () => {
		let dismissed = 0;
		const boot = createBootScreen(() => dismissed++);
		boot.release();
		expect(dismissed).toBe(1);
		boot.release();
		expect(dismissed).toBe(1);
	});

	test("stays up across a same-flush hold handoff", async () => {
		let dismissed = 0;
		const boot = createBootScreen(() => dismissed++);
		const first = boot.hold();
		boot.release();
		expect(dismissed).toBe(0);

		first.destroy();
		const second = boot.hold();
		await flushMicrotasks();
		expect(dismissed).toBe(0);

		second.destroy();
		await flushMicrotasks();
		expect(dismissed).toBe(1);
	});

	test("ignores holds and duplicate destroys after release", async () => {
		let dismissed = 0;
		const boot = createBootScreen(() => dismissed++);
		const first = boot.hold();
		first.destroy();
		first.destroy();
		await flushMicrotasks();
		expect(dismissed).toBe(1);

		const late = boot.hold();
		late.destroy();
		await flushMicrotasks();
		expect(dismissed).toBe(1);
	});
});

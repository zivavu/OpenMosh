import { describe, expect, test } from "bun:test";
import { CATALOG } from "../effects/catalog";
import { isCurated } from "../effects/curation";
import { H } from "../gl/shader-lib";
import { buildAndroidPack, leftOutReason } from "./pack";

const pack = buildAndroidPack(CATALOG);
const byId = new Map(pack.effects.map((e) => [e.id, e]));

describe("the Android effect pack", () => {
	test("survives JSON unchanged, so nothing in it is a function", () => {
		expect(JSON.parse(JSON.stringify(pack))).toEqual(pack);
	});

	test("carries every shader effect but the ones it names a reason for", () => {
		for (const entry of CATALOG) {
			const reason = leftOutReason(entry);
			expect(byId.has(entry.definition.id)).toBe(reason === null);
		}
		expect(pack.effects.length).toBeGreaterThan(60);
	});

	test("keeps every pass a GLSL ES 3.00 shader with the shared header", () => {
		for (const e of pack.effects)
			for (const pass of [...e.prePasses, e.main])
				expect(pass.fragment.startsWith("#version 300 es")).toBe(true);
		expect(byId.get("posterize")!.main.fragment.startsWith(H)).toBe(true);
	});

	test("binds most effects as data, leaving the rest marked for hand-porting", () => {
		const bound = pack.effects.filter((e) => e.uniforms !== null);
		expect(bound.length / pack.effects.length).toBeGreaterThan(0.9);
		for (const e of pack.effects)
			if (e.uniforms === null)
				expect(e.handPort.some((h) => h.startsWith("setUniforms"))).toBe(true);
	});

	test("gives every curated effect its curation", () => {
		for (const e of pack.effects)
			expect(e.curation !== undefined).toBe(isCurated(e.id));
	});

	test("marks feedback and the integrated clock", () => {
		expect(byId.get("feedback")!.main.feedback).toBe(true);
		expect(byId.get("datamosh")!.main.hdrFeedback).toBe(true);
		expect(byId.get("wobble")!.rate?.param).toBe("speed");
	});

	test("is the same every run, so a regenerated file only diffs on real changes", () => {
		expect(JSON.stringify(buildAndroidPack(CATALOG))).toBe(
			JSON.stringify(pack),
		);
	});
});

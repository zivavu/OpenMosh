import { describe, expect, it } from "bun:test";
import { loadInitialEffects, type EffectInstance } from "../effects";
import { createMoshSession } from "./mosh-session";

function session(start: EffectInstance[]) {
	let effects = start;
	const s = createMoshSession({
		getEffects: () => effects,
		setEffects: (v) => (effects = v),
		getMoshOptions: () => ({}) as never,
		rollAlive: () => {
			for (const e of effects) e.enabled = false;
		},
		cancelBurst: () => {},
		endBurst: () => {},
	});
	return {
		s,
		get effects() {
			return effects;
		},
		edit(i: number, change: Partial<EffectInstance> = { enabled: true }) {
			effects = effects.map((e, j) => (j === i ? { ...e, ...change } : e));
			s.pushEdit(effects);
		},
	};
}

const enabled = (effects: EffectInstance[]) =>
	effects.flatMap((e, i) => (e.enabled ? [i] : []));

describe("createMoshSession", () => {
	it("undoes back to a restored chain, not the startup defaults", () => {
		const restored = loadInitialEffects().map((e, i) => ({
			...e,
			enabled: i < 2,
		}));
		const t = session(restored);
		t.edit(2);
		t.s.undoEdit();
		expect(enabled(t.effects)).toEqual([0, 1]);
		expect(t.s.touched).toBe(false);
	});

	it("keeps tweaks made on a mosh when ← walks away and → comes back", () => {
		const t = session(loadInitialEffects());
		t.s.roll();
		t.edit(0);
		t.s.back();
		t.s.forward();
		expect(enabled(t.effects)).toEqual([0]);
	});

	it("keeps tweaks made before the first roll for ← to return to", () => {
		const t = session(loadInitialEffects());
		t.edit(3);
		t.s.roll();
		t.s.back();
		expect(enabled(t.effects)).toEqual([3]);
	});

	it("still counts as worked on once a roll is walked back", () => {
		const t = session(loadInitialEffects());
		t.s.roll();
		t.s.back();
		expect(t.s.touched).toBe(false);
		expect(t.s.worked).toBe(true);
	});

	it("keeps an effect locked after the lock while the arrows walk older moshes", () => {
		const t = session(loadInitialEffects());
		t.s.roll();
		t.s.roll();
		t.s.back();
		t.edit(4, { enabled: true, locked: true });
		t.s.forward();
		expect(enabled(t.effects)).toEqual([4]);
		t.s.back();
		t.s.back();
		expect(enabled(t.effects)).toEqual([4]);
		expect(t.effects[4].locked).toBe(true);
	});

	it("doesn't bring a lock back once it's been taken off", () => {
		const t = session(loadInitialEffects());
		t.edit(4, { locked: true });
		t.s.roll();
		t.edit(4, { locked: false });
		t.s.back();
		expect(t.effects[4].locked).toBe(false);
	});
});

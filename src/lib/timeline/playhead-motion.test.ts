import { describe, expect, test } from "bun:test";
import { PlayheadMotion } from "./playhead-motion";

class FakeAnimation {
	currentTime: number | null = 0;
	cancelled = false;
	constructor(readonly keyframes: Keyframe[]) {}
	cancel() {
		this.cancelled = true;
	}
}

function fakeElement() {
	const animations: FakeAnimation[] = [];
	const el = {
		style: { transform: "" },
		animate: (keyframes: Keyframe[]) => {
			const a = new FakeAnimation(keyframes);
			animations.push(a);
			return a;
		},
	};
	return { el: el as unknown as HTMLElement, animations };
}

describe("PlayheadMotion", () => {
	test("holds a stopped playhead with a plain transform", () => {
		const { el, animations } = fakeElement();
		const motion = new PlayheadMotion();
		motion.attach(el);
		motion.place({ x: 40, speed: 0, endX: 800 });
		expect(el.style.transform).toBe("translate3d(40.00px, 0, 0)");
		expect(animations).toHaveLength(0);
	});

	test("lays one animation down while the clock keeps to it", () => {
		const { el, animations } = fakeElement();
		const motion = new PlayheadMotion();
		motion.attach(el);
		motion.place({ x: 0, speed: 10, endX: 100 });
		expect(animations).toHaveLength(1);
		animations[0].currentTime = 2000;
		motion.place({ x: 20.4, speed: 10, endX: 100 });
		expect(animations).toHaveLength(1);
	});

	test("starts again from where the clock is once it strays, or the view changes", () => {
		const { el, animations } = fakeElement();
		const motion = new PlayheadMotion();
		motion.attach(el);
		motion.place({ x: 0, speed: 10, endX: 100 });
		animations[0].currentTime = 2000;
		motion.place({ x: 5, speed: 10, endX: 100 });
		expect(animations[0].cancelled).toBe(true);
		expect(animations[1].keyframes[0]).toEqual({
			transform: "translate3d(5.00px, 0, 0)",
		});
		motion.place({ x: 5, speed: 20, endX: 100 });
		expect(animations).toHaveLength(3);
	});

	test("places a playhead attached after its first placement", () => {
		const { el } = fakeElement();
		const motion = new PlayheadMotion();
		motion.place({ x: 12, speed: 0, endX: 100 });
		const detach = motion.attach(el);
		expect(el.style.transform).toBe("translate3d(12.00px, 0, 0)");
		detach();
	});
});

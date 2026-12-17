import type { Attachment } from "svelte/attachments";

/** Hex at a client point, or null where there's nothing to pick. */
export type ProbeSampler = (x: number, y: number) => string | null;

interface Session {
	owner: object;
	trigger: Element | null;
	onPick: (hex: string) => void;
}

const sources = new Map<Element, ProbeSampler>();
let sourceCount = $state(0);
let session = $state.raw<Session | null>(null);

/** Whether any picture is on screen to pick from. */
export function probeAvailable(): boolean {
	return sourceCount > 0;
}

export function probeOwner(): object | null {
	return session?.owner ?? null;
}

/** Marks an area the probe can pick from; clicks anywhere inside go to `sample`. */
export function probeSource(sample: ProbeSampler): Attachment<HTMLElement> {
	return (node) => {
		sources.set(node, sample);
		sourceCount = sources.size;
		return () => {
			sources.delete(node);
			sourceCount = sources.size;
		};
	};
}

/** The sampler of the picture on top at a client point. */
function samplerAt(x: number, y: number): ProbeSampler | null {
	const top = document.elementFromPoint(x, y);
	if (!top) return null;
	for (const [area, sample] of sources) if (area.contains(top)) return sample;
	return null;
}

function sampleAt(x: number, y: number): string | null {
	return samplerAt(x, y)?.(x, y) ?? null;
}

let chip: HTMLElement | null = null;
let pointer: { x: number; y: number } | null = null;
let pressed = false;
let hex: string | null = null;
let frame = 0;

function showChip() {
	if (!chip) {
		chip = document.createElement("div");
		chip.className = "color-probe-chip";
		chip.setAttribute("aria-hidden", "true");
		chip.append(document.createElement("span"), document.createElement("b"));
		document.body.append(chip);
	}
	if (!pointer || !hex) {
		chip.style.display = "none";
		return;
	}
	const flipX = pointer.x > window.innerWidth - 110;
	const flipY = pointer.y > window.innerHeight - 44;
	chip.style.display = "";
	chip.style.left = `${pointer.x + (flipX ? -14 : 14)}px`;
	chip.style.top = `${pointer.y + (flipY ? -14 : 14)}px`;
	chip.style.translate = `${flipX ? "-100%" : "0"} ${flipY ? "-100%" : "0"}`;
	(chip.firstChild as HTMLElement).style.background = hex;
	(chip.lastChild as HTMLElement).textContent = hex;
}

// Every frame, not just on move: a playing video changes under a still pointer.
function tick() {
	hex = pointer ? sampleAt(pointer.x, pointer.y) : null;
	showChip();
	frame = requestAnimationFrame(tick);
}

function swallow(e: Event) {
	e.preventDefault();
	e.stopImmediatePropagation();
}

function onMove(e: PointerEvent) {
	pointer = { x: e.clientX, y: e.clientY };
	if (pressed) swallow(e);
}

function onDown(e: PointerEvent) {
	swallow(e);
	swallowNextClick();
	const onTrigger = session?.trigger?.contains(e.target as Node);
	if (e.button !== 0 || onTrigger || !samplerAt(e.clientX, e.clientY)) {
		stopProbe();
		return;
	}
	pointer = { x: e.clientX, y: e.clientY };
	pressed = true;
}

function onUp(e: PointerEvent) {
	if (!pressed) return;
	swallow(e);
	const s = session;
	const picked = sampleAt(e.clientX, e.clientY);
	stopProbe();
	if (s && picked) s.onPick(picked);
}

function onKey(e: KeyboardEvent) {
	if (e.key !== "Escape") return;
	swallow(e);
	stopProbe();
}

let clickTimer = 0;
function eatClick(e: Event) {
	swallow(e);
	stopEatingClicks();
}
function stopEatingClicks() {
	window.removeEventListener("click", eatClick, true);
	clearTimeout(clickTimer);
}
/** The press's click lands after the probe is gone; it mustn't reach the page. */
function swallowNextClick() {
	stopEatingClicks();
	window.addEventListener("click", eatClick, true);
	// A press that ends off its target may never click; don't eat a later one.
	clickTimer = window.setTimeout(stopEatingClicks, 400);
}

const listeners = [
	["pointermove", onMove],
	["pointerdown", onDown],
	["pointerup", onUp],
	["pointercancel", () => stopProbe()],
	["keydown", onKey],
	["blur", (e: Event) => e.target === window && stopProbe()],
] as const;

/** Arms the probe: the next click on a picture picks its colour. Clicking
 * `trigger` again, anywhere off a picture, or Escape cancels. */
export function startProbe(
	owner: object,
	trigger: Element | null,
	onPick: (hex: string) => void,
) {
	stopProbe();
	session = { owner, trigger, onPick };
	for (const [type, fn] of listeners)
		window.addEventListener(type, fn as EventListener, true);
	document.documentElement.dataset.colorProbe = "";
	frame = requestAnimationFrame(tick);
}

export function stopProbe() {
	if (!session) return;
	session = null;
	for (const [type, fn] of listeners)
		window.removeEventListener(type, fn as EventListener, true);
	delete document.documentElement.dataset.colorProbe;
	cancelAnimationFrame(frame);
	chip?.remove();
	chip = null;
	pointer = null;
	pressed = false;
	hex = null;
}

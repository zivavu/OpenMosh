import { drawOverlayText, overlayTextSignature } from "../text-overlay";
import type { TextStyle } from "./types";

/** Draw a text clip onto a 2D canvas without its motion transform: the GPU applies
 * move/scale/rotation per frame so animated text doesn't rasterize or upload every tick. */
export function drawTextToCanvas(
	canvas: HTMLCanvasElement,
	width: number,
	height: number,
	text: string,
	style: TextStyle,
): [number, number] | null {
	return drawOverlayText(canvas, width, height, text, style, true);
}

/** Everything drawTextToCanvas would put on screen; excludes style.move. */
export function textSignature(
	text: string,
	style: TextStyle,
	width: number,
	height: number,
	fontsVersion: number,
): string {
	return overlayTextSignature(text, style, width, height, fontsVersion, true);
}

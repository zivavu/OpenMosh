import { isGeneratorEffect } from "../generators/live";
import { isTextMotionEffect } from "../text/motion";

/** Settings that ride in a chain but never run as a pass: a live generator's
 * picture, a text clip's motion. They stay out of labels, counts and presets. */
export function isCarrierEffect(defId: string): boolean {
	return isGeneratorEffect(defId) || isTextMotionEffect(defId);
}

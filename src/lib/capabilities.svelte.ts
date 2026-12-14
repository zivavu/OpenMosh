import {
	detectCapabilities,
	type CapabilityReport,
	type GlCapabilities,
} from "./capabilities";

let report = $state<CapabilityReport | null>(null);
let probing: Promise<CapabilityReport> | null = null;

/** Null until the first probe settles. */
export function getCapabilityReport(): CapabilityReport | null {
	return report;
}

export function probeCapabilities(
	gl?: GlCapabilities,
): Promise<CapabilityReport> {
	probing ??= detectCapabilities(gl).then((r) => (report = r));
	return probing;
}

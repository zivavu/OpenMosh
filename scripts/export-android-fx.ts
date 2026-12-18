/** Writes the effect pack the Android app loads:
 *   bun run export:android-fx [out]   (default android/engine/src/main/assets/effects.json)
 * The Android app syncs on purpose: run this, then commit the file with any Kotlin it needs. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildAndroidPack, leftOutReason } from "../src/lib/android-fx/pack";
import { CATALOG } from "../src/lib/effects/catalog";

const root = resolve(import.meta.dir, "..");
const out = resolve(
	process.argv[2] ?? join(root, "android/engine/src/main/assets/effects.json"),
);

const pack = buildAndroidPack(CATALOG);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(pack, null, "\t") + "\n");

console.log(`${pack.effects.length} effects in ${out}`);
for (const entry of CATALOG) {
	const reason = leftOutReason(entry);
	if (reason) console.log(`  left out ${entry.definition.id}: ${reason}`);
}
for (const e of pack.effects)
	if (e.handPort.length)
		console.log(`  ${e.id}: port ${e.handPort.join("; ")}`);

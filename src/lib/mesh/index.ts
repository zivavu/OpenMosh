import { parseFbx } from "./fbx";
import { parseGltf, readGlb } from "./glb";
import { meshExtension } from "./file-type";
import type { Mesh, MeshAnimation, Morph, Skin } from "./mesh";
import { parseObj } from "./obj";
import { parsePly } from "./ply";
import { parseStl } from "./stl";

export type { Mesh, MeshAnimation, Morph, Skin };
export {
	asMeshFile,
	isMeshFile,
	MESH_ACCEPT,
	MESH_EXTENSIONS,
	MESH_TYPE,
} from "./file-type";

/** Null for a file with no triangles or points to draw. */
export async function parseMesh(file: File): Promise<Mesh | null> {
	try {
		const mesh = await parseByExtension(file);
		if (mesh?.images.length) {
			mesh.textures = await decodeTextures(mesh.images);
			mesh.images = [];
			// Textures that won't decode leave the model in its material colours.
			if (mesh.textures.length === 0) mesh.uvs = null;
		}
		return mesh;
	} catch {
		return null;
	}
}

async function parseByExtension(file: File): Promise<Mesh | null> {
	switch (meshExtension(file.name)) {
		case ".stl":
			return parseStl(new Uint8Array(await file.arrayBuffer()));
		case ".glb":
			return parseGlbFile(new Uint8Array(await file.arrayBuffer()));
		case ".fbx":
			return parseFbx(new Uint8Array(await file.arrayBuffer()));
		case ".ply":
			return parsePly(new Uint8Array(await file.arrayBuffer()));
		default:
			return parseObj(await file.text());
	}
}

/** Draco and meshopt files load their decoders first. */
async function parseGlbFile(bytes: Uint8Array): Promise<Mesh | null> {
	const glb = readGlb(bytes);
	if (!glb) return null;
	const used = glb.json.extensionsUsed ?? [];
	const compressed = used.some((e) => COMPRESSIONS.includes(e));
	const unpacked = compressed
		? await (await import("./glb-unpack")).unpackGltf(glb.json, glb.bin)
		: undefined;
	return parseGltf(glb.json, glb.bin, unpacked);
}

/** Kept in step with glb-unpack, which stays out of the main chunk. */
const COMPRESSIONS = ["KHR_draco_mesh_compression", "EXT_meshopt_compression"];

/** Largest side of the shared texture size. */
const MAX_TEXTURE_SIDE = 2048;
/** Pixels across every layer, so a model with dozens of maps stays in memory. */
const TEXTURE_BUDGET = 64 * 1024 * 1024;

/** Every picture decoded and scaled to one size; one that won't decode becomes
 * white, so it shows its material colour. Empty when none decode. Keeps the first
 * decode whenever memory allows and only resizes maps whose size differs. */
async function decodeTextures(images: Mesh["images"]): Promise<ImageBitmap[]> {
	const blobs = images.map(
		(image) => new Blob([image.bytes as BlobPart], { type: image.mime }),
	);
	const sizes: ({ width: number; height: number } | null)[] = [];
	const held: (ImageBitmap | null)[] = [];
	let heldPixels = 0;
	for (const blob of blobs) {
		const bitmap = await createImageBitmap(blob, DECODE).catch(() => null);
		if (!bitmap) {
			sizes.push(null);
			held.push(null);
			continue;
		}
		sizes.push({ width: bitmap.width, height: bitmap.height });
		const px = bitmap.width * bitmap.height;
		if (heldPixels + px <= TEXTURE_BUDGET) {
			heldPixels += px;
			held.push(bitmap);
		} else {
			bitmap.close();
			held.push(null);
		}
	}
	const ok = sizes.filter((s) => s !== null);
	if (ok.length === 0) return [];
	let w = Math.min(MAX_TEXTURE_SIDE, Math.max(...ok.map((b) => b.width)));
	let h = Math.min(MAX_TEXTURE_SIDE, Math.max(...ok.map((b) => b.height)));
	while (w * h * images.length > TEXTURE_BUDGET && w > 1 && h > 1) {
		w = Math.ceil(w / 2);
		h = Math.ceil(h / 2);
	}
	const sized = { ...DECODE, resizeWidth: w, resizeHeight: h } as const;
	let white: ImageData | null = null;
	const whiteBitmap = () => {
		if (!white) {
			white = new ImageData(1, 1);
			white.data.fill(255);
		}
		return createImageBitmap(white, sized);
	};
	const out: ImageBitmap[] = [];
	for (let i = 0; i < images.length; i++) {
		const existing = held[i];
		if (existing && existing.width === w && existing.height === h) {
			out.push(existing);
			continue;
		}
		existing?.close();
		const bitmap = sizes[i]
			? await createImageBitmap(blobs[i], sized).catch(() => null)
			: null;
		out.push(bitmap ?? (await whiteBitmap()));
	}
	return out;
}

const DECODE = {
	premultiplyAlpha: "none",
	colorSpaceConversion: "none",
	resizeQuality: "high",
} as const;

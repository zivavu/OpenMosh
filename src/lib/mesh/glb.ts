import {
	composeInto,
	identity,
	multiplyInto,
	slerpInto,
	type Mat4,
} from "./mat4";
import { MeshBuilder, type Mesh, type Morph, type Rig } from "./mesh";

interface GltfNode {
	children?: number[];
	mesh?: number;
	weights?: number[];
	skin?: number;
	matrix?: number[];
	translation?: number[];
	rotation?: number[];
	scale?: number[];
}

export interface Gltf {
	extensionsUsed?: string[];
	scene?: number;
	scenes?: { nodes?: number[] }[];
	nodes?: GltfNode[];
	meshes?: {
		weights?: number[];
		primitives: {
			attributes: Record<string, number>;
			targets?: Record<string, number>[];
			indices?: number;
			material?: number;
			mode?: number;
			extensions?: {
				KHR_draco_mesh_compression?: {
					bufferView: number;
					attributes: Record<string, number>;
				};
			};
		}[];
	}[];
	skins?: { joints: number[]; inverseBindMatrices?: number }[];
	animations?: {
		name?: string;
		channels: { sampler: number; target: { node?: number; path: string } }[];
		samplers: { input: number; output: number; interpolation?: string }[];
	}[];
	materials?: {
		pbrMetallicRoughness?: {
			baseColorFactor?: number[];
			baseColorTexture?: TextureInfo;
		};
	}[];
	textures?: { source?: number }[];
	images?: { bufferView?: number; mimeType?: string }[];
	accessors?: {
		bufferView?: number;
		byteOffset?: number;
		componentType: number;
		normalized?: boolean;
		count: number;
		type: string;
	}[];
	bufferViews?: GltfBufferView[];
}

type UvTransform = {
	offset?: number[];
	rotation?: number;
	scale?: number[];
	texCoord?: number;
};

interface TextureInfo {
	index: number;
	texCoord?: number;
	extensions?: { KHR_texture_transform?: UvTransform };
}

export interface GltfBufferView {
	byteOffset?: number;
	byteLength: number;
	byteStride?: number;
	extensions?: {
		EXT_meshopt_compression?: {
			byteOffset?: number;
			byteLength: number;
			byteStride: number;
			count: number;
			mode: string;
			filter?: string;
		};
	};
}

/** Buffer views decompressed ahead of parsing, by index; they start at byte 0. */
export type UnpackedViews = Map<number, Uint8Array>;

const COMPONENTS: Record<string, number> = {
	SCALAR: 1,
	VEC2: 2,
	VEC3: 3,
	VEC4: 4,
	MAT4: 16,
};

const utf8 = new TextDecoder();
const IDENTITY = new Float32Array([
	1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
]);

/** Zero floats accessors with no buffer view may ask for between them, at most, and
 * per byte of the file: the count is only a claim, so it can't size the allocation. */
const MAX_ZERO_ACCESSOR = 1 << 24;
const ZERO_FLOATS_PER_BYTE = 4;

/** Binary glTF: meshes or point clouds with materials, skins and the first
 * animation. Images must be embedded; external buffers aren't reachable from a
 * single file. */
export function parseGlb(bytes: Uint8Array): Mesh | null {
	const glb = readGlb(bytes);
	return glb && parseGltf(glb.json, glb.bin);
}

/** The JSON and binary chunks of a GLB; null for anything else. */
export function readGlb(
	bytes: Uint8Array,
): { json: Gltf; bin: Uint8Array } | null {
	const chunks = readChunks(bytes);
	if (!chunks) return null;
	const json = JSON.parse(utf8.decode(chunks.json)) as Gltf;
	return { json, bin: chunks.bin };
}

/** A view's bytes, from `unpacked` when it was compressed. */
export function viewBytes(
	json: Gltf,
	bin: Uint8Array,
	index: number,
	unpacked?: UnpackedViews,
): Uint8Array | null {
	const done = unpacked?.get(index);
	if (done) return done;
	const view = json.bufferViews?.[index];
	if (!view) return null;
	const start = view.byteOffset ?? 0;
	return bin.subarray(start, start + view.byteLength);
}

/** Draco and meshopt files go through `unpackGltf` first. */
export function parseGltf(
	json: Gltf,
	bin: Uint8Array,
	unpacked?: UnpackedViews,
): Mesh | null {
	const nodes = json.nodes ?? [];
	let zeroBudget = Math.min(
		MAX_ZERO_ACCESSOR,
		(bin.length + 1024) * ZERO_FLOATS_PER_BYTE,
	);

	const accessor = (index: number): { data: Float32Array; size: number } => {
		const acc = json.accessors?.[index];
		if (!acc) throw new Error("missing accessor");
		const size = COMPONENTS[acc.type] ?? 1;
		if (!Number.isInteger(acc.count) || acc.count < 0) {
			throw new Error("bad accessor count");
		}
		const view =
			acc.bufferView === undefined ? null : json.bufferViews?.[acc.bufferView];
		const bytes =
			acc.bufferView === undefined
				? null
				: viewBytes(json, bin, acc.bufferView, unpacked);
		if (!view || !bytes) {
			// No data behind it: zeros, as the spec says, but not a file's worth of them.
			zeroBudget -= acc.count * size;
			if (zeroBudget < 0) throw new Error("accessor too big");
			return { data: new Float32Array(acc.count * size), size };
		}
		const width = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[
			acc.componentType
		];
		if (!width) throw new Error("bad component type");
		const stride = view.byteStride || width * size;
		const start = acc.byteOffset ?? 0;
		// Sized from the count only once the view is known to hold that many.
		if (
			acc.count > 0 &&
			start + (acc.count - 1) * stride + size * width > bytes.byteLength
		) {
			throw new Error("accessor runs past its view");
		}
		const total = acc.count * size;
		const data = new Float32Array(total);
		const tight = stride === width * size;
		const byteStart = bytes.byteOffset + start;
		if (tight && acc.componentType === 5126 && (byteStart & 3) === 0) {
			data.set(new Float32Array(bytes.buffer, byteStart, total));
			return { data, size };
		}
		const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const norm = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[
			acc.componentType
		];
		const scale = acc.normalized && norm ? 1 / norm : 0;
		const count = acc.count;
		switch (acc.componentType) {
			case 5120:
				for (let i = 0; i < count; i++) {
					const row = start + i * stride;
					const dst = i * size;
					for (let c = 0; c < size; c++) {
						const v = dv.getInt8(row + c);
						data[dst + c] = scale ? Math.max(v * scale, -1) : v;
					}
				}
				break;
			case 5121:
				for (let i = 0; i < count; i++) {
					const row = start + i * stride;
					const dst = i * size;
					for (let c = 0; c < size; c++) {
						const v = bytes[row + c];
						data[dst + c] = scale ? v * scale : v;
					}
				}
				break;
			case 5122:
				for (let i = 0; i < count; i++) {
					const row = start + i * stride;
					const dst = i * size;
					for (let c = 0; c < size; c++) {
						const v = dv.getInt16(row + c * 2, true);
						data[dst + c] = scale ? Math.max(v * scale, -1) : v;
					}
				}
				break;
			case 5123:
				for (let i = 0; i < count; i++) {
					const row = start + i * stride;
					const dst = i * size;
					for (let c = 0; c < size; c++) {
						const v = dv.getUint16(row + c * 2, true);
						data[dst + c] = scale ? v * scale : v;
					}
				}
				break;
			case 5125:
				for (let i = 0; i < count; i++) {
					const row = start + i * stride;
					const dst = i * size;
					for (let c = 0; c < size; c++) {
						data[dst + c] = dv.getUint32(row + c * 4, true);
					}
				}
				break;
			default:
				for (let i = 0; i < count; i++) {
					const row = start + i * stride;
					const dst = i * size;
					for (let c = 0; c < size; c++) {
						data[dst + c] = dv.getFloat32(row + c * 4, true);
					}
				}
		}
		return { data, size };
	};

	// Parents first, from the scene's roots down.
	const parent = new Array<number>(nodes.length).fill(-1);
	nodes.forEach((n, i) => n.children?.forEach((c) => (parent[c] = i)));
	const order: number[] = [];
	const seen = new Set<number>();
	// A node reached twice is a cycle, which a hand-made file can hold. The parent is
	// the one it was reached from, so it always comes first in `order`.
	const visit = (i: number, from: number) => {
		if (seen.has(i) || !nodes[i]) return;
		seen.add(i);
		parent[i] = from;
		order.push(i);
		nodes[i].children?.forEach((c) => visit(c, i));
	};
	const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? [];
	roots.forEach((i) => visit(i, -1));

	const bones: { node: number; inverseBind: Mat4 }[] = [];
	const boneOf = new Map<string, number>();
	const boneFor = (key: string, node: number, inverseBind: Mat4) => {
		let slot = boneOf.get(key);
		if (slot === undefined) {
			slot = bones.length;
			bones.push({ node, inverseBind });
			boneOf.set(key, slot);
		}
		return slot;
	};

	const builder = new MeshBuilder({ uv: true, skin: true });
	// Morph targets: offsets per emitted triangle corner, and each node's weight slots.
	const morphLayout: number[] = [];
	const morphDeltas: number[] = [];
	const weightSlots = new Map<number, { base: number; defaults: number[] }>();
	let slots = 0;
	let emittedTriVerts = 0;
	/** Image index to texture layer. */
	const layerOf = new Map<number, number>();
	const imageOf = (material: number | undefined) => {
		const tex =
			json.materials?.[material ?? -1]?.pbrMetallicRoughness?.baseColorTexture
				?.index;
		return tex === undefined ? undefined : json.textures?.[tex]?.source;
	};

	// Reusable corner scratch buffers to avoid millions of tiny allocations on big meshes.
	const p0 = [0, 0, 0],
		p1 = [0, 0, 0],
		p2 = [0, 0, 0];
	const n0 = [0, 0, 0],
		n1 = [0, 0, 0],
		n2 = [0, 0, 0];
	const uv0 = [0, 0, 0],
		uv1 = [0, 0, 0],
		uv2 = [0, 0, 0];
	const j0 = [0, 0, 0, 0],
		j1 = [0, 0, 0, 0],
		j2 = [0, 0, 0, 0];
	const w0 = [1, 0, 0, 0],
		w1 = [1, 0, 0, 0],
		w2 = [1, 0, 0, 0];
	const c0 = [1, 1, 1],
		c1 = [1, 1, 1],
		c2 = [1, 1, 1];
	const ps = [p0, p1, p2];
	const ns: [number[], number[], number[]] = [n0, n1, n2];
	const uvs: [number[], number[], number[]] = [uv0, uv1, uv2];
	const js: [number[], number[], number[]] = [j0, j1, j2];
	const ws: [number[], number[], number[]] = [w0, w1, w2];
	const cs: [number[], number[], number[]] = [c0, c1, c2];
	const triExtra = { uvs, joints: js, weights: ws };

	for (const nodeIndex of order) {
		const node = nodes[nodeIndex];
		if (node.mesh === undefined) continue;
		const skin = node.skin === undefined ? null : json.skins?.[node.skin];
		const ibms = skin?.inverseBindMatrices
			? accessor(skin.inverseBindMatrices).data
			: null;
		for (const prim of json.meshes?.[node.mesh]?.primitives ?? []) {
			const mode = prim.mode ?? TRIANGLES;
			if (!DRAWN_MODES.has(mode) || prim.attributes.POSITION === undefined) {
				continue;
			}
			const pos = accessor(prim.attributes.POSITION).data;
			const nrm =
				prim.attributes.NORMAL === undefined
					? null
					: accessor(prim.attributes.NORMAL).data;
			const texInfo =
				json.materials?.[prim.material ?? -1]?.pbrMetallicRoughness
					?.baseColorTexture;
			const transform = texInfo?.extensions?.KHR_texture_transform;
			const uvAccessor =
				prim.attributes[
					`TEXCOORD_${transform?.texCoord ?? texInfo?.texCoord ?? 0}`
				];
			const uv =
				uvAccessor === undefined
					? null
					: transformUvs(accessor(uvAccessor).data, transform);
			const jnt =
				skin && prim.attributes.JOINTS_0 !== undefined
					? accessor(prim.attributes.JOINTS_0).data
					: null;
			const wgt =
				skin && prim.attributes.WEIGHTS_0 !== undefined
					? accessor(prim.attributes.WEIGHTS_0).data
					: null;
			// Vertex colours, RGB or RGBA; low-poly models often carry these instead of a texture.
			const vcol =
				prim.attributes.COLOR_0 === undefined
					? null
					: accessor(prim.attributes.COLOR_0);
			const index =
				prim.indices === undefined ? null : accessor(prim.indices).data;

			const source = imageOf(prim.material);
			if (source !== undefined && !layerOf.has(source)) {
				layerOf.set(source, layerOf.size);
			}
			const textured = source === undefined ? 0 : layerOf.get(source)! + 1;
			const factor =
				json.materials?.[prim.material ?? -1]?.pbrMetallicRoughness
					?.baseColorFactor ?? WHITE;

			// Skinned vertices index the skin's joints; rigid ones ride their node.
			const slotOfJoint = skin
				? skin.joints.map((joint, j) =>
						boneFor(
							`${node.skin}:${j}`,
							joint,
							ibms
								? Array.from(ibms.subarray(j * 16, j * 16 + 16))
								: identity(),
						),
					)
				: [boneFor(`n${nodeIndex}`, nodeIndex, identity())];
			const defaultJoint = slotOfJoint[0];
			const uvTex = uv ? textured : 0;
			const f0 = factor[0],
				f1 = factor[1],
				f2 = factor[2];
			const vcolData = vcol?.data ?? null;
			const vcolSize = vcol?.size ?? 0;

			const fillCorner = (k: number, v: number) => {
				const p = ps[k];
				const v3 = v * 3;
				p[0] = pos[v3];
				p[1] = pos[v3 + 1];
				p[2] = pos[v3 + 2];
				if (nrm) {
					const n = ns[k];
					n[0] = nrm[v3];
					n[1] = nrm[v3 + 1];
					n[2] = nrm[v3 + 2];
				}
				const u = uvs[k];
				if (uv) {
					const v2 = v * 2;
					u[0] = uv[v2];
					u[1] = uv[v2 + 1];
					u[2] = uvTex;
				} else {
					u[0] = 0;
					u[1] = 0;
					u[2] = 0;
				}
				const j = js[k];
				if (jnt) {
					const v4 = v * 4;
					j[0] = slotOfJoint[jnt[v4]] ?? 0;
					j[1] = slotOfJoint[jnt[v4 + 1]] ?? 0;
					j[2] = slotOfJoint[jnt[v4 + 2]] ?? 0;
					j[3] = slotOfJoint[jnt[v4 + 3]] ?? 0;
				} else {
					j[0] = defaultJoint;
					j[1] = defaultJoint;
					j[2] = defaultJoint;
					j[3] = defaultJoint;
				}
				const w = ws[k];
				if (wgt) {
					const v4 = v * 4;
					const a = wgt[v4];
					const b = wgt[v4 + 1];
					const c = wgt[v4 + 2];
					const d = wgt[v4 + 3];
					const sum = a + b + c + d;
					if (sum > 1e-6) {
						const inv = 1 / sum;
						w[0] = a * inv;
						w[1] = b * inv;
						w[2] = c * inv;
						w[3] = d * inv;
					} else {
						w[0] = 1;
						w[1] = 0;
						w[2] = 0;
						w[3] = 0;
					}
				} else {
					w[0] = 1;
					w[1] = 0;
					w[2] = 0;
					w[3] = 0;
				}
				const col = cs[k];
				if (vcolData) {
					const vc = v * vcolSize;
					col[0] = f0 * vcolData[vc];
					col[1] = f1 * vcolData[vc + 1];
					col[2] = f2 * vcolData[vc + 2];
				} else {
					col[0] = f0;
					col[1] = f1;
					col[2] = f2;
				}
			};

			const count = index ? index.length : pos.length / 3;
			const vertexAt = (i: number) => (index ? index[i] : i);
			const targets = (prim.targets ?? []).map((t) =>
				t.POSITION === undefined ? null : accessor(t.POSITION).data,
			);
			if (mode === POINTS) {
				for (let i = 0; i < count; i++) {
					fillCorner(0, vertexAt(i));
					builder.point(p0, c0, { uv: uv0, joints: j0, weights: w0 });
				}
				continue;
			}
			const tris = triangleCorners(mode, count);
			const corners = tris.length;
			let m0 = 0,
				m1 = 0,
				m2 = 0,
				m3 = 0;
			if (targets.length > 0) {
				let slot = weightSlots.get(nodeIndex);
				if (!slot) {
					const defaults =
						node.weights ?? json.meshes?.[node.mesh]?.weights ?? [];
					slot = {
						base: slots,
						defaults: targets.map((_, k) => defaults[k] ?? 0),
					};
					weightSlots.set(nodeIndex, slot);
					slots += targets.length;
				}
				for (let z = emittedTriVerts * 4 - morphLayout.length; z > 0; z--)
					morphLayout.push(0);
				const first = emittedTriVerts;
				const at = morphDeltas.length / 3;
				m0 = at - first;
				m1 = slot.base;
				m2 = targets.length;
				m3 = corners;
				for (let n = targets.length * corners * 3; n > 0; n--)
					morphDeltas.push(0);
				targets.forEach((t, k) => {
					if (!t) return;
					for (let c = 0; c < corners; c++) {
						const v = vertexAt(tris[c]);
						const to = (at + k * corners + c) * 3;
						morphDeltas[to] = t[v * 3];
						morphDeltas[to + 1] = t[v * 3 + 1];
						morphDeltas[to + 2] = t[v * 3 + 2];
					}
				});
			}
			for (let t = 0; t < corners; t += 3) {
				if (slots > 0) {
					morphLayout.push(m0, m1, m2, m3, m0, m1, m2, m3, m0, m1, m2, m3);
				}
				fillCorner(0, vertexAt(tris[t]));
				fillCorner(1, vertexAt(tris[t + 1]));
				fillCorner(2, vertexAt(tris[t + 2]));
				builder.triangle(p0, p1, p2, nrm ? ns : null, cs, triExtra);
			}
			emittedTriVerts += corners;
		}
	}
	if (bones.length === 0) return null;

	const rig = buildRig(
		json,
		nodes,
		parent,
		order,
		bones,
		accessor,
		weightSlots,
	);
	const mesh = builder.buildSkinned(rig, slots > 0);
	if (!mesh) return null;
	if (slots > 0 && !mesh.points && rig.weights) {
		mesh.morph = {
			deltas: new Float32Array(morphDeltas),
			layout: new Int32Array(morphLayout),
			slots,
			weights: rig.weights,
		} satisfies Morph;
	}
	// An image outside the file decodes to nothing and draws untextured.
	mesh.images = [...layerOf.keys()].map((image) => ({
		bytes:
			viewBytes(json, bin, json.images?.[image]?.bufferView ?? -1)?.slice() ??
			new Uint8Array(0),
		mime: json.images?.[image]?.mimeType ?? "image/png",
	}));
	if (mesh.images.length === 0) mesh.uvs = null;
	return mesh;
}

const WHITE = [1, 1, 1];

const POINTS = 0;
const TRIANGLES = 4;
const TRIANGLE_STRIP = 5;
const TRIANGLE_FAN = 6;
/** Lines are left out: they have no surface to draw. */
const DRAWN_MODES = new Set([POINTS, TRIANGLES, TRIANGLE_STRIP, TRIANGLE_FAN]);

/** The corners of each triangle a list, strip or fan of `count` vertices draws. */
function triangleCorners(mode: number, count: number): Int32Array {
	if (mode === TRIANGLE_STRIP) {
		const n = Math.max(0, count - 2);
		const tris = new Int32Array(n * 3);
		// Every other strip triangle swaps two corners to keep the winding.
		for (let i = 0; i < n; i++) {
			const o = i * 3;
			if (i & 1) {
				tris[o] = i + 1;
				tris[o + 1] = i;
			} else {
				tris[o] = i;
				tris[o + 1] = i + 1;
			}
			tris[o + 2] = i + 2;
		}
		return tris;
	}
	if (mode === TRIANGLE_FAN) {
		const n = Math.max(0, count - 2);
		const tris = new Int32Array(n * 3);
		for (let i = 0; i < n; i++) {
			const o = i * 3;
			tris[o] = 0;
			tris[o + 1] = i + 1;
			tris[o + 2] = i + 2;
		}
		return tris;
	}
	const n = Math.floor(count / 3) * 3;
	const tris = new Int32Array(n);
	for (let i = 0; i < n; i++) tris[i] = i;
	return tris;
}

/** KHR_texture_transform, in place: scale, then rotate, then offset. */
function transformUvs(uv: Float32Array, t: UvTransform | undefined) {
	if (!t) return uv;
	const [ox, oy] = t.offset ?? [0, 0];
	const [sx, sy] = t.scale ?? [1, 1];
	const cos = Math.cos(t.rotation ?? 0);
	const sin = Math.sin(t.rotation ?? 0);
	for (let i = 0; i < uv.length; i += 2) {
		const u = uv[i] * sx;
		const v = uv[i + 1] * sy;
		uv[i] = cos * u + sin * v + ox;
		uv[i + 1] = -sin * u + cos * v + oy;
	}
	return uv;
}

function readChunks(
	bytes: Uint8Array,
): { json: Uint8Array; bin: Uint8Array } | null {
	if (bytes.length < 20) return null;
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	// "glTF"
	if (dv.getUint32(0, true) !== 0x46546c67) return null;
	let json: Uint8Array | null = null;
	let bin: Uint8Array = new Uint8Array(0);
	for (let at = 12; at + 8 <= bytes.length;) {
		const len = dv.getUint32(at, true);
		const type = dv.getUint32(at + 4, true);
		const body = bytes.subarray(at + 8, at + 8 + len);
		if (type === 0x4e4f534a) json = body;
		else if (type === 0x004e4942) bin = body;
		at += 8 + len;
	}
	return json ? { json, bin } : null;
}

interface Track {
	node: number;
	path: "translation" | "rotation" | "scale" | "weights";
	times: Float32Array;
	values: Float32Array;
	size: number;
	step: boolean;
	cubic: boolean;
}

function buildRig(
	json: Gltf,
	nodes: GltfNode[],
	parent: number[],
	order: number[],
	bones: { node: number; inverseBind: Mat4 }[],
	accessor: (i: number) => { data: Float32Array; size: number },
	weightSlots: Map<number, { base: number; defaults: number[] }>,
): Rig {
	const clips = (json.animations ?? []).map((anim, i) => {
		const tracks: Track[] = [];
		let duration = 0;
		for (const ch of anim.channels) {
			const sampler = anim.samplers[ch.sampler];
			const path = ch.target.path;
			if (
				ch.target.node === undefined ||
				!sampler ||
				(path !== "translation" &&
					path !== "rotation" &&
					path !== "scale" &&
					(path !== "weights" || !weightSlots.has(ch.target.node)))
			) {
				continue;
			}
			const times = accessor(sampler.input).data;
			const out = accessor(sampler.output);
			tracks.push({
				node: ch.target.node,
				path,
				times,
				values: out.data,
				size:
					path === "weights"
						? weightSlots.get(ch.target.node)!.defaults.length
						: path === "rotation"
							? 4
							: 3,
				step: sampler.interpolation === "STEP",
				cubic: sampler.interpolation === "CUBICSPLINE",
			});
			if (times.length) duration = Math.max(duration, times[times.length - 1]);
		}
		return { name: anim.name || `Animation ${i + 1}`, duration, tracks };
	});

	const n = nodes.length;
	const restT = new Float32Array(n * 3);
	const restR = new Float32Array(n * 4);
	const restS = new Float32Array(n * 3);
	const restMat = new Float32Array(n * 16);
	const restHasMat = new Uint8Array(n);
	for (let i = 0; i < n; i++) {
		const node = nodes[i];
		restR[i * 4 + 3] = 1;
		restS[i * 3] = 1;
		restS[i * 3 + 1] = 1;
		restS[i * 3 + 2] = 1;
		if (node.matrix) {
			restHasMat[i] = 1;
			restMat.set(node.matrix, i * 16);
		} else {
			if (node.translation) restT.set(node.translation, i * 3);
			if (node.rotation) restR.set(node.rotation, i * 4);
			if (node.scale) restS.set(node.scale, i * 3);
		}
	}

	const localT = new Float32Array(n * 3);
	const localR = new Float32Array(n * 4);
	const localS = new Float32Array(n * 3);
	const localHasMat = new Uint8Array(n);
	const localMat = new Float32Array(16);
	const worldMat = new Float32Array(n * 16);
	const parentArr = Int32Array.from(parent);
	const orderArr = Int32Array.from(order);

	const boneCount = bones.length;
	const boneNode = new Int32Array(boneCount);
	const boneIbm = new Float32Array(boneCount * 16);
	for (let b = 0; b < boneCount; b++) {
		boneNode[b] = bones[b].node;
		boneIbm.set(bones[b].inverseBind, b * 16);
	}

	const loop = (time: number, duration: number) =>
		duration > 0 ? ((time % duration) + duration) % duration : 0;

	return {
		bones: boneCount,
		animations: clips.map(({ name, duration }) => ({ name, duration })),
		weights(time, out, animation = 0) {
			for (const { base, defaults } of weightSlots.values()) {
				out.set(defaults, base);
			}
			const clip = clips[animation] ?? clips[0];
			if (!clip) return;
			const t = loop(time, clip.duration);
			for (const track of clip.tracks) {
				if (track.path !== "weights") continue;
				sampleInto(track, t, out, weightSlots.get(track.node)!.base);
			}
		},
		pose(time, out, animation = 0) {
			const clip = clips[animation] ?? clips[0];
			const duration = clip?.duration ?? 0;
			const tracks = clip?.tracks ?? [];
			const t = loop(time, duration);
			localT.set(restT);
			localR.set(restR);
			localS.set(restS);
			localHasMat.set(restHasMat);
			for (let ti = 0; ti < tracks.length; ti++) {
				const track = tracks[ti];
				if (track.path === "weights") continue;
				const nodeIdx = track.node;
				// An animated node takes its transform from the track, not its rest matrix.
				localHasMat[nodeIdx] = 0;
				if (track.path === "translation") {
					sampleInto(track, t, localT, nodeIdx * 3);
				} else if (track.path === "rotation") {
					sampleInto(track, t, localR, nodeIdx * 4);
				} else {
					sampleInto(track, t, localS, nodeIdx * 3);
				}
			}
			for (let oi = 0; oi < orderArr.length; oi++) {
				const i = orderArr[oi];
				const p = parentArr[i];
				const wOff = i * 16;
				if (localHasMat[i]) {
					if (p >= 0) {
						multiplyInto(worldMat, restMat, worldMat, wOff, p * 16, wOff);
					} else {
						for (let k = 0; k < 16; k++) worldMat[wOff + k] = restMat[wOff + k];
					}
				} else if (p >= 0) {
					composeInto(localT, localR, localS, localMat, 0, i * 3, i * 4, i * 3);
					multiplyInto(worldMat, localMat, worldMat, wOff, p * 16, 0);
				} else {
					composeInto(
						localT,
						localR,
						localS,
						worldMat,
						wOff,
						i * 3,
						i * 4,
						i * 3,
					);
				}
			}
			for (let b = 0; b < boneCount; b++) {
				const nodeIdx = boneNode[b];
				const outOff = b * 16;
				if (nodeIdx >= 0 && nodeIdx < n) {
					multiplyInto(worldMat, boneIbm, out, outOff, nodeIdx * 16, outOff);
				} else {
					multiplyInto(IDENTITY, boneIbm, out, outOff, 0, outOff);
				}
			}
		},
	};
}

function sampleInto(
	track: Track,
	t: number,
	dest: Float32Array,
	destOff: number,
): void {
	const { times, values, size, cubic } = track;
	const n = times.length;
	const stride = cubic ? size * 3 : size;
	const cubicOff = cubic ? size : 0;
	if (n === 0) {
		for (let i = 0; i < size; i++) dest[destOff + i] = 0;
		if (track.path === "rotation") dest[destOff + 3] = 1;
		return;
	}
	if (t <= times[0] || n === 1) {
		const aOff = cubicOff;
		for (let i = 0; i < size; i++) dest[destOff + i] = values[aOff + i];
		return;
	}
	if (t >= times[n - 1]) {
		const aOff = (n - 1) * stride + cubicOff;
		for (let i = 0; i < size; i++) dest[destOff + i] = values[aOff + i];
		return;
	}
	let lo = 0;
	let hi = n - 1;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (times[mid] <= t) lo = mid;
		else hi = mid;
	}
	const aOff = lo * stride + cubicOff;
	if (track.step) {
		for (let i = 0; i < size; i++) dest[destOff + i] = values[aOff + i];
		return;
	}
	const f = (t - times[lo]) / (times[hi] - times[lo]);
	const bOff = hi * stride + cubicOff;
	if (track.path === "rotation") {
		slerpInto(values, aOff, values, bOff, f, dest, destOff);
		return;
	}
	for (let i = 0; i < size; i++) {
		const a = values[aOff + i];
		dest[destOff + i] = a + (values[bOff + i] - a) * f;
	}
}

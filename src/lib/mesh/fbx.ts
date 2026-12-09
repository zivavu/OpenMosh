import {
	identity,
	invert,
	multiply,
	multiplyInto,
	rotationAxis,
	type Mat4,
} from "./mat4";
import { MeshBuilder, type Mesh, type Rig } from "./mesh";

interface FbxNode {
	name: string;
	props: unknown[];
	children: FbxNode[];
}

const MAGIC = "Kaydara FBX Binary";
/** FBX time is in ticks of 1/46186158000 s. */
const TICKS_PER_SECOND = 46186158000;

/** Bytes per element of each array property type. */
const ARRAY_WIDTH: Record<string, number> = { d: 8, l: 8, f: 4, i: 4, b: 1 };
/** Largest array a model may unpack: far past any real mesh. */
const MAX_ARRAY_BYTES = 512 * 1024 * 1024;

const utf8 = new TextDecoder();
const IDENTITY = new Float32Array([
	1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
]);

/** Binary FBX: meshes with their skin, materials, an embedded texture and the
 * first animation stack. ASCII FBX and textures kept in separate files aren't read. */
export async function parseFbx(bytes: Uint8Array): Promise<Mesh | null> {
	const root = await readTree(bytes);
	return root ? build(root) : null;
}

export async function readTree(bytes: Uint8Array): Promise<FbxNode | null> {
	const head = utf8.decode(bytes.subarray(0, MAGIC.length));
	if (head !== MAGIC) return null;
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const version = dv.getUint32(23, true);
	const wide = version >= 7500;
	const headerSize = wide ? 25 : 13;
	const pending: Promise<void>[] = [];
	let pos = 27;

	const word = (at: number) =>
		wide ? Number(dv.getBigUint64(at, true)) : dv.getUint32(at, true);

	const readArray = (type: string, props: unknown[], slot: number): void => {
		const count = dv.getUint32(pos, true);
		const encoding = dv.getUint32(pos + 4, true);
		const byteLength = dv.getUint32(pos + 8, true);
		const raw = bytes.subarray(pos + 12, pos + 12 + byteLength);
		pos += 12 + byteLength;
		// Checked before anything is sized from it: the count is the file's word.
		const size = count * (ARRAY_WIDTH[type] ?? 1);
		if (size > (encoding === 0 ? raw.length : MAX_ARRAY_BYTES)) {
			throw new Error("FBX array larger than its data");
		}
		const decode = (data: Uint8Array) => {
			// Inflated bytes, not the count, are what's there to size from.
			if (data.byteLength < size)
				throw new Error("FBX array larger than its data");
			const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
			switch (type) {
				case "d": {
					const out = new Float64Array(count);
					if ((data.byteOffset & 7) === 0) {
						out.set(new Float64Array(data.buffer, data.byteOffset, count));
					} else {
						for (let i = 0; i < count; i++)
							out[i] = view.getFloat64(i * 8, true);
					}
					return out;
				}
				case "f": {
					const out = new Float32Array(count);
					if ((data.byteOffset & 3) === 0) {
						out.set(new Float32Array(data.buffer, data.byteOffset, count));
					} else {
						for (let i = 0; i < count; i++)
							out[i] = view.getFloat32(i * 4, true);
					}
					return out;
				}
				case "l": {
					const out = new Array<number>(count);
					for (let i = 0; i < count; i++)
						out[i] = Number(view.getBigInt64(i * 8, true));
					return out;
				}
				case "i": {
					const out = new Int32Array(count);
					if ((data.byteOffset & 3) === 0) {
						out.set(new Int32Array(data.buffer, data.byteOffset, count));
					} else {
						for (let i = 0; i < count; i++) out[i] = view.getInt32(i * 4, true);
					}
					return out;
				}
				default:
					return data.slice(0, count);
			}
		};
		if (encoding === 0) props[slot] = decode(raw);
		else
			pending.push(
				inflate(raw, size + 1024).then(
					(data) => void (props[slot] = decode(data)),
				),
			);
	};

	const readProps = (count: number): unknown[] => {
		const props: unknown[] = new Array(count);
		for (let i = 0; i < count; i++) {
			const type = String.fromCharCode(bytes[pos++]);
			switch (type) {
				case "Y":
					props[i] = dv.getInt16(pos, true);
					pos += 2;
					break;
				case "C":
					props[i] = bytes[pos++] !== 0;
					break;
				case "I":
					props[i] = dv.getInt32(pos, true);
					pos += 4;
					break;
				case "F":
					props[i] = dv.getFloat32(pos, true);
					pos += 4;
					break;
				case "D":
					props[i] = dv.getFloat64(pos, true);
					pos += 8;
					break;
				case "L":
					props[i] = Number(dv.getBigInt64(pos, true));
					pos += 8;
					break;
				case "S": {
					const len = dv.getUint32(pos, true);
					props[i] = utf8.decode(bytes.subarray(pos + 4, pos + 4 + len));
					pos += 4 + len;
					break;
				}
				case "R": {
					const len = dv.getUint32(pos, true);
					props[i] = bytes.slice(pos + 4, pos + 4 + len);
					pos += 4 + len;
					break;
				}
				case "f":
				case "d":
				case "l":
				case "i":
				case "b":
					readArray(type, props, i);
					break;
				default:
					throw new Error(`bad FBX property type ${type}`);
			}
		}
		return props;
	};

	const readNode = (): FbxNode | null => {
		const start = pos;
		const end = word(pos);
		const count = word(pos + (wide ? 8 : 4));
		const nameLength = bytes[pos + (wide ? 24 : 12)];
		if (end === 0) {
			pos += headerSize;
			return null;
		}
		// An end at or before the start would send the walk back over the same bytes forever.
		if (end <= start) throw new Error("bad FBX node offset");
		pos += headerSize;
		const name = utf8.decode(bytes.subarray(pos, pos + nameLength));
		pos += nameLength;
		const props = readProps(count);
		const children: FbxNode[] = [];
		while (pos < end) {
			const child = readNode();
			if (child) children.push(child);
		}
		pos = end;
		return { name, props, children };
	};

	const root: FbxNode = { name: "", props: [], children: [] };
	try {
		while (pos + headerSize <= bytes.length) {
			const node = readNode();
			if (!node) break;
			root.children.push(node);
		}
		await Promise.all(pending);
	} catch {
		return null;
	}
	return root;
}

/** Inflate up to `limit` bytes; a stream that would go further is refused, so a
 * small array can't unpack into gigabytes. */
async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array> {
	const reader = new Blob([data as BlobPart])
		.stream()
		.pipeThrough(new DecompressionStream("deflate"))
		.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.length;
		if (total > limit) {
			await reader.cancel();
			throw new Error("FBX array inflates past its size");
		}
		chunks.push(value);
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const chunk of chunks) {
		out.set(chunk, at);
		at += chunk.length;
	}
	return out;
}

const child = (node: FbxNode | undefined, name: string) =>
	node?.children.find((c) => c.name === name);
const kids = (node: FbxNode | undefined, name: string) =>
	node?.children.filter((c) => c.name === name) ?? [];
const numbers = (node: FbxNode | undefined, name: string): ArrayLike<number> =>
	(child(node, name)?.props[0] as ArrayLike<number> | undefined) ?? [];
const text = (node: FbxNode | undefined, name: string) =>
	(child(node, name)?.props[0] as string | undefined) ?? "";

/** A Properties70 entry's values, e.g. the three of "Lcl Rotation". */
function property(node: FbxNode, name: string): number[] | null {
	const p = kids(child(node, "Properties70"), "P").find(
		(x) => x.props[0] === name,
	);
	return p ? (p.props.slice(4) as number[]) : null;
}

interface FbxObject {
	id: number;
	type: string;
	kind: string;
	node: FbxNode;
}

interface Curve {
	times: number[];
	values: ArrayLike<number>;
}

const ROTATION_ORDERS: readonly [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2][] = [
	[0, 1, 2],
	[0, 2, 1],
	[1, 2, 0],
	[1, 0, 2],
	[2, 0, 1],
	[2, 1, 0],
];

const DEG_TO_RAD = Math.PI / 180;
const eulerTmpA = new Float32Array(16);
const eulerTmpB = new Float32Array(16);

function writeAxisRot(axis: 0 | 1 | 2, angle: number, out: Float32Array): void {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	out.set(IDENTITY);
	const i = axis === 0 ? 1 : axis === 1 ? 2 : 0;
	const j = axis === 0 ? 2 : axis === 1 ? 0 : 1;
	out[i * 4 + i] = c;
	out[i * 4 + j] = s;
	out[j * 4 + i] = -s;
	out[j * 4 + j] = c;
}

function eulerMatrixInto(
	rx: number,
	ry: number,
	rz: number,
	order: number,
	out: Float32Array,
): void {
	const axes = ROTATION_ORDERS[order] ?? ROTATION_ORDERS[0];
	const a0 = axes[0];
	const a1 = axes[1];
	const a2 = axes[2];
	const d0 = a0 === 0 ? rx : a0 === 1 ? ry : rz;
	const d1 = a1 === 0 ? rx : a1 === 1 ? ry : rz;
	const d2 = a2 === 0 ? rx : a2 === 1 ? ry : rz;
	writeAxisRot(a0, d0 * DEG_TO_RAD, out);
	writeAxisRot(a1, d1 * DEG_TO_RAD, eulerTmpA);
	multiplyInto(eulerTmpA, out, eulerTmpB);
	writeAxisRot(a2, d2 * DEG_TO_RAD, eulerTmpA);
	multiplyInto(eulerTmpA, eulerTmpB, out);
}

function eulerMatrix(degrees: number[], order: number): Mat4 {
	const out = new Float32Array(16);
	eulerMatrixInto(degrees[0], degrees[1], degrees[2], order, out);
	return Array.from(out);
}

function build(root: FbxNode): Mesh | null {
	const objectsNode = child(root, "Objects");
	if (!objectsNode) return null;
	const objects = new Map<number, FbxObject>();
	for (const node of objectsNode.children) {
		const id = node.props[0] as number;
		const [name, kind] = String(node.props[1] ?? "").split("\x00\x01");
		void name;
		objects.set(id, {
			id,
			type: node.name,
			kind: String(node.props[2] ?? kind ?? ""),
			node,
		});
	}

	// Connections: child -> parent, optionally naming the parent's property.
	const parentsOf = new Map<number, { parent: number; prop: string }[]>();
	const childrenOf = new Map<number, { child: number; prop: string }[]>();
	for (const c of child(root, "Connections")?.children ?? []) {
		const [, from, to, prop] = c.props as [string, number, number, string?];
		(parentsOf.get(from) ?? parentsOf.set(from, []).get(from)!).push({
			parent: to,
			prop: prop ?? "",
		});
		(childrenOf.get(to) ?? childrenOf.set(to, []).get(to)!).push({
			child: from,
			prop: prop ?? "",
		});
	}
	const childrenOfType = (id: number, type: string) =>
		(childrenOf.get(id) ?? [])
			.map((c) => ({ ...c, object: objects.get(c.child) }))
			.filter((c) => c.object?.type === type);

	const models = [...objects.values()].filter((o) => o.type === "Model");
	const modelIds = new Set(models.map((m) => m.id));

	// World transform of every model, animated.
	const parentModel = new Map<number, number | null>();
	for (const m of models) {
		const p = (parentsOf.get(m.id) ?? []).find((c) => modelIds.has(c.parent));
		parentModel.set(m.id, p ? p.parent : null);
	}
	const order: number[] = [];
	const seen = new Set<number>();
	const placed = new Set<number>();
	const place = (id: number) => {
		if (seen.has(id)) return;
		seen.add(id);
		const p = parentModel.get(id);
		if (p !== null && p !== undefined) {
			place(p);
			// A parent still waiting on this one is a cycle; this model roots it.
			if (!placed.has(p)) parentModel.set(id, null);
		}
		placed.add(id);
		order.push(id);
	};
	models.forEach((m) => place(m.id));

	const curves = collectCurves(objects, parentsOf, childrenOf, modelIds);
	let start = Infinity;
	let stop = -Infinity;
	for (const perModel of curves.values()) {
		for (const perProp of perModel.values()) {
			for (const curve of perProp) {
				if (!curve || curve.times.length === 0) continue;
				start = Math.min(start, curve.times[0]);
				stop = Math.max(stop, curve.times[curve.times.length - 1]);
			}
		}
	}
	const duration = stop > start ? stop - start : 0;
	if (!Number.isFinite(start)) start = 0;

	// Dense model table with precomputed PreRotation and invert(PostRotation).
	const modelCount = order.length;
	const indexOfModel = new Map<number, number>();
	for (let i = 0; i < modelCount; i++) indexOfModel.set(order[i], i);
	const parentIdx = new Int32Array(modelCount);
	const modelNodeById = new Map<number, FbxNode>();
	for (const m of models) modelNodeById.set(m.id, m.node);

	interface ModelPoseData {
		tx: number;
		ty: number;
		tz: number;
		rx: number;
		ry: number;
		rz: number;
		sx: number;
		sy: number;
		sz: number;
		order: number;
		preMat: Float32Array;
		postInvMat: Float32Array;
		tCurves: (Curve | null)[] | undefined;
		rCurves: (Curve | null)[] | undefined;
		sCurves: (Curve | null)[] | undefined;
	}
	const poseData: ModelPoseData[] = new Array(modelCount);
	for (let i = 0; i < modelCount; i++) {
		const id = order[i];
		const p = parentModel.get(id);
		parentIdx[i] =
			p !== null && p !== undefined ? (indexOfModel.get(p) ?? -1) : -1;
		const node = modelNodeById.get(id)!;
		const get = (name: string, fallback: number[]) =>
			property(node, name) ?? fallback;
		const lclT = get("Lcl Translation", [0, 0, 0]);
		const lclR = get("Lcl Rotation", [0, 0, 0]);
		const lclS = get("Lcl Scaling", [1, 1, 1]);
		const preR = get("PreRotation", [0, 0, 0]);
		const postR = get("PostRotation", [0, 0, 0]);
		const rotOrder = get("RotationOrder", [0])[0] ?? 0;
		const perModel = curves.get(id);
		poseData[i] = {
			tx: lclT[0],
			ty: lclT[1],
			tz: lclT[2],
			rx: lclR[0],
			ry: lclR[1],
			rz: lclR[2],
			sx: lclS[0],
			sy: lclS[1],
			sz: lclS[2],
			order: rotOrder,
			preMat: Float32Array.from(eulerMatrix(preR, rotOrder)),
			postInvMat: Float32Array.from(invert(eulerMatrix(postR, rotOrder))),
			tCurves: perModel?.get("Lcl Translation"),
			rCurves: perModel?.get("Lcl Rotation"),
			sCurves: perModel?.get("Lcl Scaling"),
		};
	}

	const upAxis = globalSetting(root, "UpAxis") ?? 1;
	const upFix = Float32Array.from(
		upAxis === 2 ? rotationAxis(0, -Math.PI / 2) : identity(),
	);

	// Scratch matrices reused on every pose() call.
	const worldMat = new Float32Array(modelCount * 16);
	const matT = new Float32Array(16);
	const matR = new Float32Array(16);
	const matS = new Float32Array(16);
	const matTP = new Float32Array(16);
	const matRP = new Float32Array(16);
	const matTPRP = new Float32Array(16);
	const matLocal = new Float32Array(16);

	const computeWorld = (time: number, animated = true): void => {
		const t = start + time;
		for (let i = 0; i < modelCount; i++) {
			const d = poseData[i];
			let tx = d.tx,
				ty = d.ty,
				tz = d.tz;
			let rx = d.rx,
				ry = d.ry,
				rz = d.rz;
			let sx = d.sx,
				sy = d.sy,
				sz = d.sz;
			if (animated) {
				const tc = d.tCurves;
				if (tc) {
					if (tc[0]?.times.length) tx = sampleCurve(tc[0], t);
					if (tc[1]?.times.length) ty = sampleCurve(tc[1], t);
					if (tc[2]?.times.length) tz = sampleCurve(tc[2], t);
				}
				const rc = d.rCurves;
				if (rc) {
					if (rc[0]?.times.length) rx = sampleCurve(rc[0], t);
					if (rc[1]?.times.length) ry = sampleCurve(rc[1], t);
					if (rc[2]?.times.length) rz = sampleCurve(rc[2], t);
				}
				const sc = d.sCurves;
				if (sc) {
					if (sc[0]?.times.length) sx = sampleCurve(sc[0], t);
					if (sc[1]?.times.length) sy = sampleCurve(sc[1], t);
					if (sc[2]?.times.length) sz = sampleCurve(sc[2], t);
				}
			}
			matT.set(IDENTITY);
			matT[12] = tx;
			matT[13] = ty;
			matT[14] = tz;
			multiplyInto(matT, d.preMat, matTP);
			eulerMatrixInto(rx, ry, rz, d.order, matR);
			multiplyInto(matR, d.postInvMat, matRP);
			multiplyInto(matTP, matRP, matTPRP);
			matS.set(IDENTITY);
			matS[0] = sx;
			matS[5] = sy;
			matS[10] = sz;
			multiplyInto(matTPRP, matS, matLocal);
			const p = parentIdx[i];
			const wOff = i * 16;
			if (p < 0) {
				worldMat.set(matLocal, wOff);
			} else {
				multiplyInto(worldMat, matLocal, worldMat, wOff, p * 16, 0);
			}
		}
	};

	computeWorld(0, false);
	const restWorld = new Float32Array(worldMat);

	const bones: { modelIdx: number; bind: Mat4 }[] = [];
	const boneOf = new Map<string, number>();
	const boneFor = (model: number, bind: Mat4, key: string) => {
		let slot = boneOf.get(key);
		if (slot === undefined) {
			slot = bones.length;
			bones.push({ modelIdx: indexOfModel.get(model) ?? -1, bind });
			boneOf.set(key, slot);
		}
		return slot;
	};

	const builder = new MeshBuilder({ uv: true, skin: true });
	const images: { bytes: Uint8Array; mime: string }[] = [];
	/** Texture object id to its layer. */
	const layerOf = new Map<number, number>();

	for (const meshModel of models) {
		const meshIdx = indexOfModel.get(meshModel.id);
		const meshRestWorld =
			meshIdx !== undefined
				? restWorld.subarray(meshIdx * 16, meshIdx * 16 + 16)
				: IDENTITY;
		for (const { object: geometry } of childrenOfType(
			meshModel.id,
			"Geometry",
		)) {
			if (!geometry || geometry.kind !== "Mesh") continue;
			const g = geometry.node;
			const vertices = numbers(g, "Vertices");
			const polygon = numbers(g, "PolygonVertexIndex");
			if (vertices.length === 0 || polygon.length === 0) continue;

			// Per control point: up to four bones, heaviest first.
			const influences = new Map<number, { slot: number; weight: number }[]>();
			for (const { object: skin } of childrenOfType(geometry.id, "Deformer")) {
				if (skin?.kind !== "Skin") continue;
				for (const { object: cluster } of childrenOfType(skin.id, "Deformer")) {
					if (cluster?.kind !== "Cluster") continue;
					const bone = childrenOfType(cluster.id, "Model")[0];
					if (!bone) continue;
					// The cluster's own `Transform` can't be trusted: some exporters write
					// the inverse bind matrix there. The mesh's rest transform is the bind.
					const link = numbers(cluster.node, "TransformLink");
					const bind = multiply(
						invert(link.length === 16 ? Array.from(link) : identity()),
						meshRestWorld,
					);
					const slot = boneFor(
						bone.child,
						bind,
						`${geometry.id}:${bone.child}`,
					);
					const idx = numbers(cluster.node, "Indexes");
					const wts = numbers(cluster.node, "Weights");
					for (let i = 0; i < idx.length; i++) {
						const list = influences.get(idx[i]) ?? [];
						list.push({ slot, weight: wts[i] });
						influences.set(idx[i], list);
					}
				}
			}
			const rigid = boneFor(meshModel.id, identity(), `rigid:${meshModel.id}`);

			const normals = layer(g, "LayerElementNormal", "Normals", "NormalsIndex");
			const uvs = layer(g, "LayerElementUV", "UV", "UVIndex");
			const materialNode = child(g, "LayerElementMaterial");
			const materialIndex = numbers(materialNode, "Materials");
			const allSame =
				text(materialNode, "MappingInformationType") === "AllSame";
			const materials = childrenOfType(meshModel.id, "Material");

			const info = materials.map(({ object }) => {
				const rgb = (object && property(object.node, "DiffuseColor")) ?? [
					0.8, 0.8, 0.8,
				];
				let textured = 0;
				if (object) {
					const tex = childrenOfType(object.id, "Texture").find(
						(t) => t.prop === "DiffuseColor",
					);
					const video = tex && childrenOfType(tex.child, "Video")[0];
					const content =
						video?.object && child(video.object.node, "Content")?.props[0];
					if (tex && content instanceof Uint8Array && content.length > 0) {
						if (!layerOf.has(tex.child)) {
							layerOf.set(tex.child, images.length);
							images.push({ bytes: content, mime: mimeOf(content) });
						}
						textured = layerOf.get(tex.child)! + 1;
					}
				}
				return { color: [rgb[0], rgb[1], rgb[2]], textured };
			});

			const weightsFor = (cp: number) => {
				const list = (influences.get(cp) ?? [])
					.sort((a, b) => b.weight - a.weight)
					.slice(0, 4);
				const sum = list.reduce((s, x) => s + x.weight, 0);
				if (list.length === 0 || sum <= 1e-6) {
					return { j: [rigid, 0, 0, 0], w: [1, 0, 0, 0] };
				}
				const j = [0, 0, 0, 0];
				const w = [0, 0, 0, 0];
				list.forEach((x, k) => {
					j[k] = x.slot;
					w[k] = x.weight / sum;
				});
				return { j, w };
			};

			// Polygons end on a negative index (the real one is -i - 1).
			let face: { cp: number; pv: number }[] = [];
			let faceNumber = 0;
			for (let pv = 0; pv < polygon.length; pv++) {
				const raw = polygon[pv];
				const last = raw < 0;
				face.push({ cp: last ? -raw - 1 : raw, pv });
				if (!last) continue;
				const slotMaterial = allSame
					? materialIndex[0]
					: materialIndex[faceNumber];
				const mat = info[slotMaterial ?? 0];
				const corners = face.map(({ cp, pv: at }) => {
					const uv = uvs?.(cp, at, 2);
					const skin = weightsFor(cp);
					return {
						p: [vertices[cp * 3], vertices[cp * 3 + 1], vertices[cp * 3 + 2]],
						n: normals?.(cp, at, 3) ?? null,
						uv: [uv?.[0] ?? 0, uv?.[1] ?? 0, mat?.textured ?? 0],
						...skin,
					};
				});
				for (let i = 1; i + 1 < corners.length; i++) {
					const c = [corners[0], corners[i], corners[i + 1]];
					const col = mat?.color ?? [0.8, 0.8, 0.8];
					builder.triangle(
						c[0].p,
						c[1].p,
						c[2].p,
						c.every((x) => x.n) ? [c[0].n!, c[1].n!, c[2].n!] : null,
						[col, col, col],
						{
							// FBX puts v = 0 at the bottom; textures here start at the top.
							uvs: c.map((x) => [x.uv[0], 1 - x.uv[1], x.uv[2]]) as [
								number[],
								number[],
								number[],
							],
							joints: [c[0].j, c[1].j, c[2].j],
							weights: [c[0].w, c[1].w, c[2].w],
						},
					);
				}
				face = [];
				faceNumber++;
			}
		}
	}
	if (bones.length === 0) return null;

	const boneCount = bones.length;
	const boneModelIdx = new Int32Array(boneCount);
	const boneBind = new Float32Array(boneCount * 16);
	for (let b = 0; b < boneCount; b++) {
		boneModelIdx[b] = bones[b].modelIdx;
		boneBind.set(bones[b].bind, b * 16);
	}
	const boneTmp = new Float32Array(16);

	const rig: Rig = {
		bones: boneCount,
		// Only the first animation stack is read.
		animations: duration > 0 ? [{ name: "Animation", duration }] : [],
		pose(time, out) {
			const t = duration > 0 ? ((time % duration) + duration) % duration : 0;
			computeWorld(t, true);
			for (let b = 0; b < boneCount; b++) {
				const mIdx = boneModelIdx[b];
				const bOff = b * 16;
				if (mIdx >= 0) {
					multiplyInto(worldMat, boneBind, boneTmp, 0, mIdx * 16, bOff);
				} else {
					multiplyInto(IDENTITY, boneBind, boneTmp, 0, 0, bOff);
				}
				multiplyInto(upFix, boneTmp, out, bOff, 0, 0);
			}
		},
	};
	const mesh = builder.buildSkinned(rig, false);
	if (!mesh) return null;
	mesh.images = images;
	if (images.length === 0) mesh.uvs = null;
	return mesh;
}

/** A layer element's per-corner reader: `(controlPoint, polygonVertex, size)`. */
function layer(
	geometry: FbxNode,
	element: string,
	dataName: string,
	indexName: string,
): ((cp: number, pv: number, size: number) => number[]) | null {
	const node = child(geometry, element);
	if (!node) return null;
	const data = numbers(node, dataName);
	const index = numbers(node, indexName);
	const byCorner = text(node, "MappingInformationType") === "ByPolygonVertex";
	const indexed = text(node, "ReferenceInformationType") === "IndexToDirect";
	if (data.length === 0) return null;
	return (cp, pv, size) => {
		const slot = byCorner ? pv : cp;
		const i = indexed ? index[slot] : slot;
		if (i === undefined || i < 0) return [];
		return Array.from({ length: size }, (_, k) => data[i * size + k]);
	};
}

/** Every curve, per model, per property ("Lcl Rotation"), per axis. Only the first
 * animation stack plays. */
function collectCurves(
	objects: Map<number, FbxObject>,
	parentsOf: Map<number, { parent: number; prop: string }[]>,
	childrenOf: Map<number, { child: number; prop: string }[]>,
	modelIds: Set<number>,
): Map<number, Map<string, (Curve | null)[]>> {
	const out = new Map<number, Map<string, (Curve | null)[]>>();
	const stack = [...objects.values()].find((o) => o.type === "AnimationStack");
	const layers = new Set(
		(childrenOf.get(stack?.id ?? -1) ?? [])
			.filter((c) => objects.get(c.child)?.type === "AnimationLayer")
			.map((c) => c.child),
	);
	for (const curveNode of objects.values()) {
		if (curveNode.type !== "AnimationCurveNode") continue;
		const inStack = (parentsOf.get(curveNode.id) ?? []).some((p) =>
			layers.has(p.parent),
		);
		if (stack && !inStack) continue;
		const target = (parentsOf.get(curveNode.id) ?? []).find((p) =>
			modelIds.has(p.parent),
		);
		if (!target) continue;
		const axes: (Curve | null)[] = [null, null, null];
		for (const c of childrenOf.get(curveNode.id) ?? []) {
			const curve = objects.get(c.child);
			if (curve?.type !== "AnimationCurve") continue;
			const axis = "XYZ".indexOf(c.prop.slice(-1));
			if (axis < 0) continue;
			const times = numbers(curve.node, "KeyTime");
			axes[axis] = {
				times: Array.from(times, (k) => k / TICKS_PER_SECOND),
				values: numbers(curve.node, "KeyValueFloat"),
			};
		}
		const perModel = out.get(target.parent) ?? new Map();
		perModel.set(target.prop, axes);
		out.set(target.parent, perModel);
	}
	return out;
}

function sampleCurve(curve: Curve, t: number): number {
	const { times, values } = curve;
	const n = times.length;
	if (t <= times[0] || n === 1) return values[0];
	if (t >= times[n - 1]) return values[n - 1];
	let lo = 0;
	let hi = n - 1;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (times[mid] <= t) lo = mid;
		else hi = mid;
	}
	const f = (t - times[lo]) / (times[hi] - times[lo]);
	return values[lo] + (values[hi] - values[lo]) * f;
}

function globalSetting(root: FbxNode, name: string): number | null {
	const settings = child(root, "GlobalSettings");
	return settings ? (property(settings, name)?.[0] ?? null) : null;
}

function mimeOf(bytes: Uint8Array): string {
	return bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : "image/jpeg";
}

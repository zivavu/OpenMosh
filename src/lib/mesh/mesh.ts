import {
	multiply,
	multiplyInto,
	scaling,
	translation,
	type Mat4,
} from "./mat4";

/** A triangle soup ready for the GPU: three vertices per triangle, nothing shared.
 * A point cloud has one vertex per point instead. */
export interface Mesh {
	/** xyz per vertex, fitted into a unit sphere at the origin; y up, front facing +z. */
	positions: Float32Array;
	normals: Float32Array;
	/** rgb per vertex, 0-1; null when the file carries no colour. */
	colors: Float32Array | null;
	/** u, v and which texture per vertex: 0 for none, else its index in
	 * `textures` plus one. Null without coordinates. */
	uvs: Float32Array | null;
	/** Encoded pictures, as the file carries them; `parseMesh` decodes them into `textures`. */
	images: { bytes: Uint8Array; mime: string }[];
	/** All one size, so they stack into one texture array. */
	textures: ImageBitmap[];
	/** Bones and animation. When set, `positions` is the pose at time 0 (for
	 * thumbnails) and the GPU draws `skin.bindPositions` instead. */
	skin: Skin | null;
	/** Blend shapes, added to the bind positions before the bones move them. */
	morph: Morph | null;
	/** Half-size of the box the model fills along x, y and z, in the unit sphere's
	 * units, over its whole animation. Centred on the origin. */
	extent: [number, number, number];
	triangles: number;
	/** Drawn as unlit dots, one per vertex; scanned models come like this. */
	points: boolean;
}

/** Skinned-mesh data: four bone influences per vertex, and the bones' motion. */
export interface Skin {
	/** Positions as the file has them, before any bone moves them. */
	bindPositions: Float32Array;
	/** Four indices into the bones, per vertex. */
	joints: Uint16Array;
	weights: Float32Array;
	bones: number;
	/** The file's animations; empty for a rig with nothing to play. */
	animations: MeshAnimation[];
	/** Writes every bone's column-major 4x4 at `time` (looped) into `out`, with the
	 * unit-sphere fit folded in. An `animation` the rig lacks poses the first. */
	pose(time: number, out: Float32Array, animation?: number): void;
}

export interface MeshAnimation {
	name: string;
	/** Seconds it runs before looping. */
	duration: number;
}

/** A rig before its mesh has been fitted to the unit sphere. */
export interface Rig {
	bones: number;
	animations: MeshAnimation[];
	pose(time: number, out: Float32Array, animation?: number): void;
	/** Writes every morph weight slot at `time` into `out`. */
	weights?(time: number, out: Float32Array, animation?: number): void;
}

/** Morph targets, read on the GPU per vertex. */
export interface Morph {
	/** xyz position offsets. A vertex's target k sits at entry
	 * `layout.x + k * layout.w + vertex`. */
	deltas: Float32Array;
	/** Per vertex: where its deltas start (less its own index), its first weight
	 * slot, how many targets it has (0 for none) and its primitive's vertex count. */
	layout: Int32Array;
	/** Weight slots across the whole model. */
	slots: number;
	weights(time: number, out: Float32Array, animation?: number): void;
}

type Corners = [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>];

/** Extra per-vertex data for one triangle; the builder must have been made for it. */
export interface TriangleExtra {
	/** [u, v, textured] per corner. */
	uvs?: Corners;
	/** Four bone indices and four weights per corner. */
	joints?: Corners;
	weights?: Corners;
}

/** `TriangleExtra` for a single vertex. */
export interface VertexExtra {
	uv?: ArrayLike<number>;
	joints?: ArrayLike<number>;
	weights?: ArrayLike<number>;
}

/** One kind of primitive's vertex attributes, as a parser adds them. */
class Vertices {
	positions: number[] = [];
	normals: number[] = [];
	colors: number[] = [];
	hasColor = false;
	uvs: number[] = [];
	joints: number[] = [];
	weights: number[] = [];
}

/** Collects triangles, or points, while a parser walks its file. A file with any
 * triangles is drawn as those; its points only count when it has nothing else. */
export class MeshBuilder {
	#tris = new Vertices();
	#dots = new Vertices();
	#withUv: boolean;
	#withSkin: boolean;

	constructor(options: { uv?: boolean; skin?: boolean } = {}) {
		this.#withUv = options.uv ?? false;
		this.#withSkin = options.skin ?? false;
	}

	/** `normals` per corner, or null to shade the triangle flat. */
	triangle(
		a: ArrayLike<number>,
		b: ArrayLike<number>,
		c: ArrayLike<number>,
		normals: Corners | null,
		colors: Corners | null,
		extra?: TriangleExtra,
	) {
		const ux = b[0] - a[0];
		const uy = b[1] - a[1];
		const uz = b[2] - a[2];
		const vx = c[0] - a[0];
		const vy = c[1] - a[1];
		const vz = c[2] - a[2];
		const fnx = uy * vz - uz * vy;
		const fny = uz * vx - ux * vz;
		const fnz = ux * vy - uy * vx;
		const flen = Math.sqrt(fnx * fnx + fny * fny + fnz * fnz);
		const fx = flen > 1e-12 ? fnx / flen : 0;
		const fy = flen > 1e-12 ? fny / flen : 0;
		const fz = flen > 1e-12 ? fnz / flen : 1;

		const to = this.#tris;
		const withUv = this.#withUv;
		const withSkin = this.#withSkin;
		const uvs = extra?.uvs;
		const joints = extra?.joints;
		const weights = extra?.weights;

		for (let k = 0; k < 3; k++) {
			const p = k === 0 ? a : k === 1 ? b : c;
			to.positions.push(p[0], p[1], p[2]);
			const n = normals?.[k];
			if (n) {
				const n0 = n[0];
				const n1 = n[1];
				const n2 = n[2];
				const len = Math.sqrt(n0 * n0 + n1 * n1 + n2 * n2);
				// A zeroed normal in the file shades as flat rather than black.
				if (len > 1e-9) to.normals.push(n0 / len, n1 / len, n2 / len);
				else to.normals.push(fx, fy, fz);
			} else {
				to.normals.push(fx, fy, fz);
			}
			const col = colors?.[k];
			if (col) {
				to.hasColor = true;
				to.colors.push(col[0], col[1], col[2]);
			} else {
				to.colors.push(1, 1, 1);
			}
			if (withUv) {
				const uv = uvs?.[k] ?? NO_UV;
				to.uvs.push(uv[0], uv[1], uv[2]);
			}
			if (withSkin) {
				const j = joints?.[k] ?? NO_JOINTS;
				const w = weights?.[k] ?? NO_WEIGHTS;
				to.joints.push(j[0], j[1], j[2], j[3]);
				to.weights.push(w[0], w[1], w[2], w[3]);
			}
		}
	}

	point(
		p: ArrayLike<number>,
		color: ArrayLike<number> | null,
		extra: VertexExtra = {},
	) {
		const to = this.#dots;
		to.positions.push(p[0], p[1], p[2]);
		to.normals.push(0, 0, 0);
		if (color) {
			to.hasColor = true;
			to.colors.push(color[0], color[1], color[2]);
		} else {
			to.colors.push(1, 1, 1);
		}
		if (this.#withUv) {
			const uv = extra.uv ?? NO_UV;
			to.uvs.push(uv[0], uv[1], uv[2]);
		}
		if (this.#withSkin) {
			const j = extra.joints ?? NO_JOINTS;
			const w = extra.weights ?? NO_WEIGHTS;
			to.joints.push(j[0], j[1], j[2], j[3]);
			to.weights.push(w[0], w[1], w[2], w[3]);
		}
	}

	get #drawn(): Vertices {
		return this.#tris.positions.length > 0 ? this.#tris : this.#dots;
	}

	/** Null when nothing drawable was found. */
	build(): Mesh | null {
		if (this.#drawn.positions.length === 0) return null;
		const positions = new Float32Array(this.#drawn.positions);
		if (!fitUnitSphere(positions)) return null;
		return this.#finish(positions, null, halfExtent(positions));
	}

	/** Like `build`, but the rig's whole motion decides the fit, so a dancer
	 * straying from the bind pose stays inside the sphere. */
	buildSkinned(rig: Rig, keepStaticSkin = true): Mesh | null {
		const v = this.#drawn;
		if (v.positions.length === 0 || !this.#withSkin) return null;
		const bind = new Float32Array(v.positions);
		const joints = new Uint16Array(v.joints);
		const weights = new Float32Array(v.weights);
		const fitted = fitRig(bind, joints, weights, rig);
		if (!fitted) return null;
		const { fit, extent } = fitted;
		const poseWithFit = (
			time: number,
			out: Float32Array,
			animation?: number,
		) => {
			rig.pose(time, out, animation);
			for (let b = 0; b < rig.bones; b++) {
				const off = b * 16;
				multiplyInto(fit, out, out, off, 0, off);
			}
		};
		const mats = new Float32Array(rig.bones * 16);
		poseWithFit(0, mats);
		const posed = new Float32Array(bind.length);
		skinPositions(bind, joints, weights, mats, posed);
		if (!keepStaticSkin && rig.animations.length === 0) {
			const normals = new Float32Array(v.normals);
			skinNormals(normals, joints, weights, mats);
			return this.#finish(posed, null, extent, normals);
		}
		const skin: Skin = {
			bindPositions: bind,
			joints,
			weights,
			bones: rig.bones,
			animations: rig.animations,
			pose: poseWithFit,
		};
		return this.#finish(posed, skin, extent);
	}

	#finish(
		positions: Float32Array,
		skin: Skin | null,
		extent: [number, number, number],
		normals?: Float32Array,
	): Mesh {
		const v = this.#drawn;
		const points = v === this.#dots;
		return {
			positions,
			normals: normals ?? new Float32Array(v.normals),
			colors: v.hasColor ? new Float32Array(v.colors) : null,
			uvs: this.#withUv ? new Float32Array(v.uvs) : null,
			images: [],
			textures: [],
			skin,
			morph: null,
			extent,
			triangles: points ? 0 : v.positions.length / 9,
			points,
		};
	}
}

const NO_UV = [0, 0, 0];
const NO_JOINTS = [0, 0, 0, 0];
const NO_WEIGHTS = [1, 0, 0, 0];

/** How many poses along the animations decide the fit, shared between them. */
const FIT_SAMPLES = 192;
/** The fewest poses one animation gets, however many the file has. */
const FIT_SAMPLES_MIN = 8;

/** Writes each vertex moved by its bones (`mats`: one column-major 4x4 per bone). */
function skinPositions(
	bind: Float32Array,
	joints: Uint16Array,
	weights: Float32Array,
	mats: Float32Array,
	out: Float32Array,
) {
	const count = bind.length / 3;
	for (let v = 0; v < count; v++) {
		const vi = v * 3;
		const wi = v * 4;
		const x = bind[vi];
		const y = bind[vi + 1];
		const z = bind[vi + 2];
		const w0 = weights[wi];
		const w1 = weights[wi + 1];
		const w2 = weights[wi + 2];
		const w3 = weights[wi + 3];
		if (w1 === 0 && w2 === 0 && w3 === 0) {
			const m = joints[wi] * 16;
			out[vi] =
				w0 * (mats[m] * x + mats[m + 4] * y + mats[m + 8] * z + mats[m + 12]);
			out[vi + 1] =
				w0 *
				(mats[m + 1] * x + mats[m + 5] * y + mats[m + 9] * z + mats[m + 13]);
			out[vi + 2] =
				w0 *
				(mats[m + 2] * x + mats[m + 6] * y + mats[m + 10] * z + mats[m + 14]);
			continue;
		}
		let ox = 0;
		let oy = 0;
		let oz = 0;
		for (let k = 0; k < 4; k++) {
			const w = weights[wi + k];
			if (w === 0) continue;
			const m = joints[wi + k] * 16;
			ox +=
				w * (mats[m] * x + mats[m + 4] * y + mats[m + 8] * z + mats[m + 12]);
			oy +=
				w *
				(mats[m + 1] * x + mats[m + 5] * y + mats[m + 9] * z + mats[m + 13]);
			oz +=
				w *
				(mats[m + 2] * x + mats[m + 6] * y + mats[m + 10] * z + mats[m + 14]);
		}
		out[vi] = ox;
		out[vi + 1] = oy;
		out[vi + 2] = oz;
	}
}

/** Transforms normals in place by the linear 3x3 part of each vertex's bones. */
function skinNormals(
	normals: Float32Array,
	joints: Uint16Array,
	weights: Float32Array,
	mats: Float32Array,
) {
	const count = normals.length / 3;
	for (let v = 0; v < count; v++) {
		const vi = v * 3;
		const wi = v * 4;
		const x = normals[vi];
		const y = normals[vi + 1];
		const z = normals[vi + 2];
		let ox = 0;
		let oy = 0;
		let oz = 0;
		for (let k = 0; k < 4; k++) {
			const w = weights[wi + k];
			if (w === 0) continue;
			const m = joints[wi + k] * 16;
			ox += w * (mats[m] * x + mats[m + 4] * y + mats[m + 8] * z);
			oy += w * (mats[m + 1] * x + mats[m + 5] * y + mats[m + 9] * z);
			oz += w * (mats[m + 2] * x + mats[m + 6] * y + mats[m + 10] * z);
		}
		const len = Math.sqrt(ox * ox + oy * oy + oz * oz);
		if (len > 1e-9) {
			normals[vi] = ox / len;
			normals[vi + 1] = oy / len;
			normals[vi + 2] = oz / len;
		}
	}
}

/** Largest |x|, |y| and |z| over the positions. */
function halfExtent(positions: Float32Array): [number, number, number] {
	let ex = 0;
	let ey = 0;
	let ez = 0;
	for (let i = 0; i < positions.length; i += 3) {
		const ax = Math.abs(positions[i]);
		const ay = Math.abs(positions[i + 1]);
		const az = Math.abs(positions[i + 2]);
		if (ax > ex) ex = ax;
		if (ay > ey) ey = ay;
		if (az > ez) ez = az;
	}
	return [ex, ey, ez];
}

/** Compact deduplicated skinned vertices, split into 1-bone and multi-bone groups. */
interface CompactSkinned {
	rigidPos: Float32Array;
	rigidBoneOff: Int32Array;
	rigidCount: number;
	blendPos: Float32Array;
	blendBoneOff: Int32Array;
	blendWeights: Float32Array;
	blendCount: number;
}

function compactSkinnedVertices(
	bind: Float32Array,
	joints: Uint16Array,
	weights: Float32Array,
): CompactSkinned {
	const count = bind.length / 3;
	const bindU32 = new Uint32Array(bind.buffer, bind.byteOffset, bind.length);
	const weightU32 = new Uint32Array(
		weights.buffer,
		weights.byteOffset,
		weights.length,
	);

	// Collect unique indices into `unique` using a flat open-addressed hash table.
	let cap = 16;
	while (cap < count * 2) cap <<= 1;
	const mask = cap - 1;
	const table = new Int32Array(cap).fill(-1);
	const unique = new Int32Array(count);
	let uniqueCount = 0;
	let rigidCount = 0;

	for (let v = 0; v < count; v++) {
		const vi = v * 3;
		const wi = v * 4;
		const px = bindU32[vi];
		const py = bindU32[vi + 1];
		const pz = bindU32[vi + 2];
		const j0 = joints[wi];
		const j1 = joints[wi + 1];
		const j2 = joints[wi + 2];
		const j3 = joints[wi + 3];
		const w0 = weightU32[wi];
		const w1 = weightU32[wi + 1];
		const w2 = weightU32[wi + 2];
		const w3 = weightU32[wi + 3];
		let h =
			(Math.imul(px, 0x9e3779b1) ^
				Math.imul(py, 0x85ebca77) ^
				Math.imul(pz, 0xc2b2ae3d) ^
				Math.imul((j0 << 16) | j1, 0x27d4eb2f) ^
				Math.imul((j2 << 16) | j3, 0x165667b1) ^
				w0 ^
				w1 ^
				w2 ^
				w3) >>>
			0;
		let slot = h & mask;
		let dup = false;
		for (;;) {
			const prev = table[slot];
			if (prev < 0) {
				table[slot] = v;
				break;
			}
			const pvi = prev * 3;
			const pwi = prev * 4;
			if (
				bindU32[pvi] === px &&
				bindU32[pvi + 1] === py &&
				bindU32[pvi + 2] === pz &&
				joints[pwi] === j0 &&
				joints[pwi + 1] === j1 &&
				joints[pwi + 2] === j2 &&
				joints[pwi + 3] === j3 &&
				weightU32[pwi] === w0 &&
				weightU32[pwi + 1] === w1 &&
				weightU32[pwi + 2] === w2 &&
				weightU32[pwi + 3] === w3
			) {
				dup = true;
				break;
			}
			slot = (slot + 1) & mask;
		}
		if (!dup) {
			unique[uniqueCount++] = v;
			if (
				weights[wi] === 1 &&
				weights[wi + 1] === 0 &&
				weights[wi + 2] === 0 &&
				weights[wi + 3] === 0
			) {
				rigidCount++;
			}
		}
	}

	const blendCount = uniqueCount - rigidCount;
	const rigidPos = new Float32Array(rigidCount * 3);
	const rigidBoneOff = new Int32Array(rigidCount);
	const blendPos = new Float32Array(blendCount * 3);
	const blendBoneOff = new Int32Array(blendCount * 4);
	const blendWeights = new Float32Array(blendCount * 4);
	let ri = 0;
	let bi = 0;
	for (let i = 0; i < uniqueCount; i++) {
		const v = unique[i];
		const vi = v * 3;
		const wi = v * 4;
		if (
			weights[wi] === 1 &&
			weights[wi + 1] === 0 &&
			weights[wi + 2] === 0 &&
			weights[wi + 3] === 0
		) {
			rigidPos[ri * 3] = bind[vi];
			rigidPos[ri * 3 + 1] = bind[vi + 1];
			rigidPos[ri * 3 + 2] = bind[vi + 2];
			rigidBoneOff[ri] = joints[wi] * 16;
			ri++;
		} else {
			blendPos[bi * 3] = bind[vi];
			blendPos[bi * 3 + 1] = bind[vi + 1];
			blendPos[bi * 3 + 2] = bind[vi + 2];
			blendBoneOff[bi * 4] = joints[wi] * 16;
			blendBoneOff[bi * 4 + 1] = joints[wi + 1] * 16;
			blendBoneOff[bi * 4 + 2] = joints[wi + 2] * 16;
			blendBoneOff[bi * 4 + 3] = joints[wi + 3] * 16;
			blendWeights[bi * 4] = weights[wi];
			blendWeights[bi * 4 + 1] = weights[wi + 1];
			blendWeights[bi * 4 + 2] = weights[wi + 2];
			blendWeights[bi * 4 + 3] = weights[wi + 3];
			bi++;
		}
	}
	return {
		rigidPos,
		rigidBoneOff,
		rigidCount,
		blendPos,
		blendBoneOff,
		blendWeights,
		blendCount,
	};
}

/** The matrix that centres the rig's poses on the origin and scales the furthest
 * vertex to 1, and the box those poses fill; null for a rig with no extent or a
 * non-finite pose. Every animation counts, so switching one keeps the scale. */
function fitRig(
	bind: Float32Array,
	joints: Uint16Array,
	weights: Float32Array,
	rig: Rig,
): { fit: Mat4; extent: [number, number, number] } | null {
	const per = Math.max(
		FIT_SAMPLES_MIN,
		Math.floor(FIT_SAMPLES / Math.max(1, rig.animations.length)),
	);
	const samples = rig.animations.length
		? rig.animations.flatMap((a, animation) =>
				Array.from({ length: a.duration > 0 ? per : 1 }, (_, i) => ({
					time: (i / per) * a.duration,
					animation,
				})),
			)
		: [{ time: 0, animation: 0 }];

	const stride = rig.bones * 16;
	const allMats = new Float32Array(samples.length * stride);
	const scratch = new Float32Array(stride);
	for (let s = 0; s < samples.length; s++) {
		const { time, animation } = samples[s];
		rig.pose(time, scratch, animation);
		allMats.set(scratch, s * stride);
	}

	const {
		rigidPos,
		rigidBoneOff,
		rigidCount,
		blendPos,
		blendBoneOff,
		blendWeights,
		blendCount,
	} = compactSkinnedVertices(bind, joints, weights);

	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;

	for (let s = 0; s < samples.length; s++) {
		const base = s * stride;
		for (let v = 0; v < rigidCount; v++) {
			const vi = v * 3;
			const x = rigidPos[vi];
			const y = rigidPos[vi + 1];
			const z = rigidPos[vi + 2];
			const m = base + rigidBoneOff[v];
			const ox =
				allMats[m] * x +
				allMats[m + 4] * y +
				allMats[m + 8] * z +
				allMats[m + 12];
			const oy =
				allMats[m + 1] * x +
				allMats[m + 5] * y +
				allMats[m + 9] * z +
				allMats[m + 13];
			const oz =
				allMats[m + 2] * x +
				allMats[m + 6] * y +
				allMats[m + 10] * z +
				allMats[m + 14];
			if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz))
				return null;
			if (ox < minX) minX = ox;
			if (ox > maxX) maxX = ox;
			if (oy < minY) minY = oy;
			if (oy > maxY) maxY = oy;
			if (oz < minZ) minZ = oz;
			if (oz > maxZ) maxZ = oz;
		}
		for (let v = 0; v < blendCount; v++) {
			const vi = v * 3;
			const wi = v * 4;
			const x = blendPos[vi];
			const y = blendPos[vi + 1];
			const z = blendPos[vi + 2];
			let ox = 0;
			let oy = 0;
			let oz = 0;
			for (let k = 0; k < 4; k++) {
				const w = blendWeights[wi + k];
				if (w === 0) continue;
				const m = base + blendBoneOff[wi + k];
				ox +=
					w *
					(allMats[m] * x +
						allMats[m + 4] * y +
						allMats[m + 8] * z +
						allMats[m + 12]);
				oy +=
					w *
					(allMats[m + 1] * x +
						allMats[m + 5] * y +
						allMats[m + 9] * z +
						allMats[m + 13]);
				oz +=
					w *
					(allMats[m + 2] * x +
						allMats[m + 6] * y +
						allMats[m + 10] * z +
						allMats[m + 14]);
			}
			if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz))
				return null;
			if (ox < minX) minX = ox;
			if (ox > maxX) maxX = ox;
			if (oy < minY) minY = oy;
			if (oy > maxY) maxY = oy;
			if (oz < minZ) minZ = oz;
			if (oz > maxZ) maxZ = oz;
		}
	}

	const cx = (minX + maxX) / 2;
	const cy = (minY + maxY) / 2;
	const cz = (minZ + maxZ) / 2;
	let maxR2 = 0;

	for (let s = 0; s < samples.length; s++) {
		const base = s * stride;
		for (let v = 0; v < rigidCount; v++) {
			const vi = v * 3;
			const x = rigidPos[vi];
			const y = rigidPos[vi + 1];
			const z = rigidPos[vi + 2];
			const m = base + rigidBoneOff[v];
			const dx =
				allMats[m] * x +
				allMats[m + 4] * y +
				allMats[m + 8] * z +
				allMats[m + 12] -
				cx;
			const dy =
				allMats[m + 1] * x +
				allMats[m + 5] * y +
				allMats[m + 9] * z +
				allMats[m + 13] -
				cy;
			const dz =
				allMats[m + 2] * x +
				allMats[m + 6] * y +
				allMats[m + 10] * z +
				allMats[m + 14] -
				cz;
			const r2 = dx * dx + dy * dy + dz * dz;
			if (r2 > maxR2) maxR2 = r2;
		}
		for (let v = 0; v < blendCount; v++) {
			const vi = v * 3;
			const wi = v * 4;
			const x = blendPos[vi];
			const y = blendPos[vi + 1];
			const z = blendPos[vi + 2];
			let ox = 0;
			let oy = 0;
			let oz = 0;
			for (let k = 0; k < 4; k++) {
				const w = blendWeights[wi + k];
				if (w === 0) continue;
				const m = base + blendBoneOff[wi + k];
				ox +=
					w *
					(allMats[m] * x +
						allMats[m + 4] * y +
						allMats[m + 8] * z +
						allMats[m + 12]);
				oy +=
					w *
					(allMats[m + 1] * x +
						allMats[m + 5] * y +
						allMats[m + 9] * z +
						allMats[m + 13]);
				oz +=
					w *
					(allMats[m + 2] * x +
						allMats[m + 6] * y +
						allMats[m + 10] * z +
						allMats[m + 14]);
			}
			const dx = ox - cx;
			const dy = oy - cy;
			const dz = oz - cz;
			const r2 = dx * dx + dy * dy + dz * dz;
			if (r2 > maxR2) maxR2 = r2;
		}
	}

	const radius = Math.sqrt(maxR2);
	if (radius <= 0) return null;
	return {
		fit: multiply(
			scaling(1 / radius, 1 / radius, 1 / radius),
			translation(-cx, -cy, -cz),
		),
		extent: [
			(maxX - minX) / 2 / radius,
			(maxY - minY) / 2 / radius,
			(maxZ - minZ) / 2 / radius,
		],
	};
}

/** Centres the bounding box on the origin and scales its furthest vertex to 1.
 * False for a mesh with no extent or a non-finite coordinate. */
export function fitUnitSphere(positions: Float32Array): boolean {
	let minX = Infinity;
	let minY = Infinity;
	let minZ = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	let maxZ = -Infinity;
	for (let i = 0; i < positions.length; i += 3) {
		const x = positions[i];
		const y = positions[i + 1];
		const z = positions[i + 2];
		if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
			return false;
		if (x < minX) minX = x;
		if (x > maxX) maxX = x;
		if (y < minY) minY = y;
		if (y > maxY) maxY = y;
		if (z < minZ) minZ = z;
		if (z > maxZ) maxZ = z;
	}
	const cx = (minX + maxX) / 2;
	const cy = (minY + maxY) / 2;
	const cz = (minZ + maxZ) / 2;
	let maxR2 = 0;
	for (let i = 0; i < positions.length; i += 3) {
		const dx = positions[i] - cx;
		const dy = positions[i + 1] - cy;
		const dz = positions[i + 2] - cz;
		const r2 = dx * dx + dy * dy + dz * dz;
		if (r2 > maxR2) maxR2 = r2;
	}
	const radius = Math.sqrt(maxR2);
	if (radius <= 0) return false;
	const invR = 1 / radius;
	for (let i = 0; i < positions.length; i += 3) {
		positions[i] = (positions[i] - cx) * invR;
		positions[i + 1] = (positions[i + 1] - cy) * invR;
		positions[i + 2] = (positions[i + 2] - cz) * invR;
	}
	return true;
}

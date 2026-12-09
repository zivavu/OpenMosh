/** Column-major 4x4 matrices as plain arrays, the layout glTF, FBX and GLSL share. */
export type Mat4 = number[];

export function identity(): Mat4 {
	return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/** Write `a * b` (b acts first) into `out` at `outOff`. Safe when `out === b`. */
export function multiplyInto(
	a: ArrayLike<number>,
	b: ArrayLike<number>,
	out: Float32Array | number[],
	outOff = 0,
	aOff = 0,
	bOff = 0,
): void {
	const a0 = a[aOff],
		a1 = a[aOff + 1],
		a2 = a[aOff + 2],
		a3 = a[aOff + 3];
	const a4 = a[aOff + 4],
		a5 = a[aOff + 5],
		a6 = a[aOff + 6],
		a7 = a[aOff + 7];
	const a8 = a[aOff + 8],
		a9 = a[aOff + 9],
		a10 = a[aOff + 10],
		a11 = a[aOff + 11];
	const a12 = a[aOff + 12],
		a13 = a[aOff + 13],
		a14 = a[aOff + 14],
		a15 = a[aOff + 15];
	for (let c = 0; c < 4; c++) {
		const bi = bOff + c * 4;
		const oi = outOff + c * 4;
		const b0 = b[bi],
			b1 = b[bi + 1],
			b2 = b[bi + 2],
			b3 = b[bi + 3];
		out[oi] = a0 * b0 + a4 * b1 + a8 * b2 + a12 * b3;
		out[oi + 1] = a1 * b0 + a5 * b1 + a9 * b2 + a13 * b3;
		out[oi + 2] = a2 * b0 + a6 * b1 + a10 * b2 + a14 * b3;
		out[oi + 3] = a3 * b0 + a7 * b1 + a11 * b2 + a15 * b3;
	}
}

/** a * b: b acts first. */
export function multiply(a: ArrayLike<number>, b: ArrayLike<number>): Mat4 {
	const out = new Array<number>(16);
	multiplyInto(a, b, out);
	return out;
}

/** Write TRS (scale first) into `out` at `outOff`. */
export function composeInto(
	t: ArrayLike<number>,
	q: ArrayLike<number>,
	s: ArrayLike<number>,
	out: Float32Array | number[],
	outOff = 0,
	tOff = 0,
	qOff = 0,
	sOff = 0,
): void {
	const x = q[qOff];
	const y = q[qOff + 1];
	const z = q[qOff + 2];
	const w = q[qOff + 3];
	const sx = s[sOff];
	const sy = s[sOff + 1];
	const sz = s[sOff + 2];
	const xx = x * x;
	const yy = y * y;
	const zz = z * z;
	const xy = x * y;
	const xz = x * z;
	const yz = y * z;
	const wx = w * x;
	const wy = w * y;
	const wz = w * z;
	out[outOff] = (1 - 2 * (yy + zz)) * sx;
	out[outOff + 1] = 2 * (xy + wz) * sx;
	out[outOff + 2] = 2 * (xz - wy) * sx;
	out[outOff + 3] = 0;
	out[outOff + 4] = 2 * (xy - wz) * sy;
	out[outOff + 5] = (1 - 2 * (xx + zz)) * sy;
	out[outOff + 6] = 2 * (yz + wx) * sy;
	out[outOff + 7] = 0;
	out[outOff + 8] = 2 * (xz + wy) * sz;
	out[outOff + 9] = 2 * (yz - wx) * sz;
	out[outOff + 10] = (1 - 2 * (xx + yy)) * sz;
	out[outOff + 11] = 0;
	out[outOff + 12] = t[tOff];
	out[outOff + 13] = t[tOff + 1];
	out[outOff + 14] = t[tOff + 2];
	out[outOff + 15] = 1;
}

/** Translation, unit quaternion (x, y, z, w) and scale, applied scale first. */
export function compose(
	t: ArrayLike<number>,
	q: ArrayLike<number>,
	s: ArrayLike<number>,
): Mat4 {
	const out = new Array<number>(16);
	composeInto(t, q, s, out);
	return out;
}

export function translation(x: number, y: number, z: number): Mat4 {
	const m = identity();
	m[12] = x;
	m[13] = y;
	m[14] = z;
	return m;
}

export function scaling(x: number, y: number, z: number): Mat4 {
	const m = identity();
	m[0] = x;
	m[5] = y;
	m[10] = z;
	return m;
}

/** Rotation about one axis (0 x, 1 y, 2 z), in radians. */
export function rotationAxis(axis: 0 | 1 | 2, angle: number): Mat4 {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	const m = identity();
	const i = axis === 0 ? 1 : axis === 1 ? 2 : 0;
	const j = axis === 0 ? 2 : axis === 1 ? 0 : 1;
	m[i * 4 + i] = c;
	m[i * 4 + j] = s;
	m[j * 4 + i] = -s;
	m[j * 4 + j] = c;
	return m;
}

/** General inverse; the identity for a singular matrix. */
export function invert(m: ArrayLike<number>): Mat4 {
	const a = Array.from(m);
	const inv = identity();
	for (let col = 0; col < 4; col++) {
		let pivot = col;
		for (let r = col + 1; r < 4; r++) {
			if (Math.abs(a[col * 4 + r]) > Math.abs(a[col * 4 + pivot])) pivot = r;
		}
		if (Math.abs(a[col * 4 + pivot]) < 1e-14) return identity();
		if (pivot !== col) {
			for (let k = 0; k < 4; k++) {
				const tc = a[k * 4 + col];
				a[k * 4 + col] = a[k * 4 + pivot];
				a[k * 4 + pivot] = tc;
				const ic = inv[k * 4 + col];
				inv[k * 4 + col] = inv[k * 4 + pivot];
				inv[k * 4 + pivot] = ic;
			}
		}
		const d = a[col * 4 + col];
		for (let k = 0; k < 4; k++) {
			a[k * 4 + col] /= d;
			inv[k * 4 + col] /= d;
		}
		for (let r = 0; r < 4; r++) {
			if (r === col) continue;
			const f = a[col * 4 + r];
			if (f === 0) continue;
			for (let k = 0; k < 4; k++) {
				a[k * 4 + r] -= f * a[k * 4 + col];
				inv[k * 4 + r] -= f * inv[k * 4 + col];
			}
		}
	}
	return inv;
}

/** Spherical interpolation between unit quaternions, written into `out` at `outOff`. */
export function slerpInto(
	a: ArrayLike<number>,
	aOff: number,
	b: ArrayLike<number>,
	bOff: number,
	t: number,
	out: Float32Array | number[],
	outOff = 0,
): void {
	const a0 = a[aOff],
		a1 = a[aOff + 1],
		a2 = a[aOff + 2],
		a3 = a[aOff + 3];
	const b0 = b[bOff],
		b1 = b[bOff + 1],
		b2 = b[bOff + 2],
		b3 = b[bOff + 3];
	let dot = a0 * b0 + a1 * b1 + a2 * b2 + a3 * b3;
	const sign = dot < 0 ? -1 : 1;
	dot *= sign;
	let wa = 1 - t;
	let wb = t;
	if (dot < 0.9995) {
		const theta = Math.acos(dot);
		const sin = Math.sin(theta);
		wa = Math.sin((1 - t) * theta) / sin;
		wb = Math.sin(t * theta) / sin;
	}
	const s = wb * sign;
	const q0 = wa * a0 + s * b0;
	const q1 = wa * a1 + s * b1;
	const q2 = wa * a2 + s * b2;
	const q3 = wa * a3 + s * b3;
	const len = Math.sqrt(q0 * q0 + q1 * q1 + q2 * q2 + q3 * q3) || 1;
	out[outOff] = q0 / len;
	out[outOff + 1] = q1 / len;
	out[outOff + 2] = q2 / len;
	out[outOff + 3] = q3 / len;
}

/** Spherical interpolation between unit quaternions. */
export function slerp(
	a: ArrayLike<number>,
	b: ArrayLike<number>,
	t: number,
): number[] {
	const out = new Array<number>(4);
	slerpInto(a, 0, b, 0, t, out, 0);
	return out;
}

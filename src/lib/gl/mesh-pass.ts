import { depthRange, type MeshCamera } from "../mesh/camera";
import type { Mesh, Morph, Skin } from "../mesh";
import { createProgram, getUniformLocations } from "./utils";

/** Texels per row of the morph delta texture. */
const MORPH_ROW = 4096;
/** Bones per row of the bone texture, four texels each; a row as wide as a morph row. */
const BONE_ROW = MORPH_ROW / 4;

// Same world as the transform-3d shader: x right, y down, z away from the camera.
const MESH_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location = 0) in vec3 a_position;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec3 a_color;
layout(location = 3) in vec3 a_uv;
layout(location = 4) in uvec4 a_joints;
layout(location = 5) in vec4 a_weights;
layout(location = 6) in ivec4 a_morph;
uniform sampler2D u_bones;
uniform bool u_skinned;
uniform highp sampler2D u_morphDeltas;
uniform highp sampler2D u_morphWeights;
uniform mat3 u_rotation;
uniform float u_radius;
uniform float u_distance;
uniform float u_focal;
uniform vec2 u_half;
uniform vec2 u_depth;
uniform float u_dotScale;
out vec3 v_normal;
out vec3 v_color;
out vec3 v_world;
out vec3 v_uv;
mat4 bone(uint j) {
  int x = int(j % ${BONE_ROW}u) * 4;
  int y = int(j / ${BONE_ROW}u);
  return mat4(
    texelFetch(u_bones, ivec2(x, y), 0),
    texelFetch(u_bones, ivec2(x + 1, y), 0),
    texelFetch(u_bones, ivec2(x + 2, y), 0),
    texelFetch(u_bones, ivec2(x + 3, y), 0));
}
void main() {
  vec3 pos = a_position;
  vec3 nrm = a_normal;
  for (int k = 0; k < a_morph.z; k++) {
    float w = texelFetch(u_morphWeights, ivec2(a_morph.y + k, 0), 0).r;
    if (w == 0.0) continue;
    int i = a_morph.x + k * a_morph.w + gl_VertexID;
    pos += w * texelFetch(u_morphDeltas, ivec2(i % ${MORPH_ROW}, i / ${MORPH_ROW}), 0).xyz;
  }
  if (u_skinned) {
    mat4 m = a_weights.x * bone(a_joints.x);
    if (a_weights.y > 0.0) m += a_weights.y * bone(a_joints.y);
    if (a_weights.z > 0.0) m += a_weights.z * bone(a_joints.z);
    if (a_weights.w > 0.0) m += a_weights.w * bone(a_joints.w);
    pos = (m * vec4(pos, 1.0)).xyz;
    nrm = mat3(m) * nrm;
  }
  // Model files are y up with their front facing +z; the frame is y down, looking +z.
  vec3 flip = vec3(1.0, -1.0, -1.0);
  vec3 w = u_rotation * (pos * flip * u_radius) + vec3(0.0, 0.0, u_distance);
  v_normal = u_rotation * (nrm * flip);
  v_color = a_color;
  v_uv = a_uv;
  v_world = w;
  gl_Position = vec4(u_focal * w.x / u_half.x, u_focal * w.y / u_half.y, u_depth.x * w.z + u_depth.y, w.z);
  gl_PointSize = max(u_dotScale / w.z, 1.0);
}`;

const MESH_FRAG = `#version 300 es
precision highp float;
in vec3 v_normal;
in vec3 v_color;
in vec3 v_world;
in vec3 v_uv;
uniform highp sampler2DArray u_texture;
uniform bool u_points;
out vec4 outColor;
void main() {
  vec3 base = v_color;
  if (v_uv.z > 0.5) base *= texture(u_texture, vec3(v_uv.xy, round(v_uv.z) - 1.0)).rgb;
  // Scanned points carry their own lighting and no normals.
  if (u_points) {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    outColor = vec4(base, 1.0);
    return;
  }
  vec3 n = normalize(v_normal);
  vec3 toEye = normalize(-v_world);
  // Two-sided: hand-made meshes often wind some faces backwards.
  if (dot(n, toEye) < 0.0) n = -n;
  // Up, left and in front of the camera, so a turning model shows it.
  vec3 light = normalize(vec3(-0.45, -0.65, -0.6));
  float diffuse = max(dot(n, light), 0.0);
  float spec = pow(max(dot(n, normalize(light + toEye)), 0.0), 32.0) * 0.25;
  outColor = vec4(base * (0.28 + 0.8 * diffuse) + spec, 1.0);
}`;

/** What a mesh with no colours of its own is drawn in. */
const DEFAULT_COLOR = 0.82;

/** A dot's width over the gap between points, were they spread evenly over the
 * unit sphere's surface. Under 1: a scan's surface is smaller than the sphere's. */
const DOT_SPREAD = 0.75;

/** Units the pass binds its textures to, so unit 0 stays as the renderer left it. */
const BONE_UNIT = 1;
const TEXTURE_UNIT = 2;
const MORPH_DELTA_UNIT = 3;
const MORPH_WEIGHT_UNIT = 4;

interface GpuMesh {
	vao: WebGLVertexArrayObject;
	buffers: WebGLBuffer[];
	count: number;
	/** Dot width in model units for a point cloud; 0 draws triangles. */
	dot: number;
	extent: [number, number, number];
	texture: WebGLTexture | null;
	skin: {
		skin: Skin;
		bones: WebGLTexture;
		boneW: number;
		boneH: number;
		matrices: Float32Array;
		lastTime: number;
		lastAnim: number;
	} | null;
	morph: {
		morph: Morph;
		deltas: WebGLTexture;
		weights: WebGLTexture;
		values: Float32Array;
		lastTime: number;
		lastAnim: number;
	} | null;
}

/**
 * Draws meshes, depth-tested and multisampled, into a layer texture.
 * Leaves the framebuffer, viewport, program and vertex array changed.
 */
export class MeshPass {
	#gl: WebGL2RenderingContext;
	#program: {
		program: WebGLProgram;
		uniforms: Record<string, WebGLUniformLocation>;
	} | null = null;
	#failed = false;
	#meshes = new Map<string, GpuMesh>();
	#target: {
		msFbo: WebGLFramebuffer;
		color: WebGLRenderbuffer;
		depth: WebGLRenderbuffer;
		resolveFbo: WebGLFramebuffer;
		w: number;
		h: number;
	} | null = null;

	constructor(gl: WebGL2RenderingContext) {
		this.#gl = gl;
	}

	has(id: string): boolean {
		return this.#meshes.has(id);
	}

	/** Whether this mesh's pose or morph weights vary with time. */
	isAnimated(id: string): boolean {
		const mesh = this.#meshes.get(id);
		return !!(mesh?.skin?.skin.animations.length || mesh?.morph);
	}

	/** The uploaded model's `Mesh.extent`; null before it's uploaded. */
	extent(id: string): [number, number, number] | null {
		return this.#meshes.get(id)?.extent ?? null;
	}

	upload(id: string, mesh: Mesh) {
		if (this.#meshes.has(id)) return;
		const gl = this.#gl;
		const vao = gl.createVertexArray();
		if (!vao) return;
		gl.bindVertexArray(vao);
		const vertices = mesh.positions.length / 3;
		const skin = mesh.skin;
		const buffers = [
			this.#attribute(0, skin?.bindPositions ?? mesh.positions, 3),
			this.#attribute(1, mesh.normals, 3),
			this.#attribute(
				2,
				mesh.colors ?? new Float32Array(vertices * 3).fill(DEFAULT_COLOR),
				3,
			),
			this.#attribute(3, mesh.uvs ?? new Float32Array(vertices * 3), 3),
		];
		if (skin) {
			const joints = gl.createBuffer()!;
			gl.bindBuffer(gl.ARRAY_BUFFER, joints);
			gl.bufferData(gl.ARRAY_BUFFER, skin.joints, gl.STATIC_DRAW);
			gl.enableVertexAttribArray(4);
			gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_SHORT, 0, 0);
			buffers.push(joints, this.#attribute(5, skin.weights, 4));
		}
		// More offsets than a texture holds: the model draws without its blend shapes.
		const morph =
			mesh.morph &&
			mesh.morph.deltas.length / 3 / MORPH_ROW <=
				(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)
				? mesh.morph
				: null;
		if (morph) {
			const layout = gl.createBuffer()!;
			gl.bindBuffer(gl.ARRAY_BUFFER, layout);
			gl.bufferData(gl.ARRAY_BUFFER, morph.layout, gl.STATIC_DRAW);
			gl.enableVertexAttribArray(6);
			gl.vertexAttribIPointer(6, 4, gl.INT, 0, 0);
			buffers.push(layout);
		}
		gl.bindVertexArray(null);
		const boneW = skin ? Math.min(skin.bones, BONE_ROW) * 4 : 0;
		const boneH = skin ? Math.ceil(skin.bones / BONE_ROW) : 0;
		this.#meshes.set(id, {
			vao,
			buffers,
			count: vertices,
			dot: mesh.points ? DOT_SPREAD * Math.sqrt((4 * Math.PI) / vertices) : 0,
			extent: mesh.extent,
			texture: mesh.textures.length ? this.#colorTexture(mesh.textures) : null,
			skin: skin
				? {
						skin,
						bones: this.#boneTexture(boneW, boneH),
						boneW,
						boneH,
						// Whole rows: the upload reads the texture's full width on every row.
						matrices: new Float32Array(
							(skin.bones > BONE_ROW
								? Math.ceil(skin.bones / BONE_ROW) * BONE_ROW
								: skin.bones) * 16,
						),
						lastTime: NaN,
						lastAnim: -1,
					}
				: null,
			morph: morph
				? {
						morph,
						deltas: this.#deltaTexture(morph.deltas),
						weights: this.#weightTexture(morph.slots),
						values: new Float32Array(morph.slots),
						lastTime: NaN,
						lastAnim: -1,
					}
				: null,
		});
	}

	#attribute(loc: number, data: Float32Array, size: number): WebGLBuffer {
		const gl = this.#gl;
		const buf = gl.createBuffer()!;
		gl.bindBuffer(gl.ARRAY_BUFFER, buf);
		gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
		gl.enableVertexAttribArray(loc);
		gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
		return buf;
	}

	/** One layer per picture; `parseMesh` made them all one size. */
	#colorTexture(images: ImageBitmap[]): WebGLTexture {
		const gl = this.#gl;
		const T = gl.TEXTURE_2D_ARRAY;
		const { width, height } = images[0];
		const tex = gl.createTexture()!;
		gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNIT);
		gl.bindTexture(T, tex);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		const levels = Math.floor(Math.log2(Math.max(width, height))) + 1;
		gl.texStorage3D(T, levels, gl.RGBA8, width, height, images.length);
		images.forEach((image, layer) =>
			gl.texSubImage3D(
				T,
				0,
				0,
				0,
				layer,
				width,
				height,
				1,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				image,
			),
		);
		gl.generateMipmap(T);
		gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.REPEAT);
		gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.REPEAT);
		gl.activeTexture(gl.TEXTURE0);
		return tex;
	}

	/** xyz per entry, `MORPH_ROW` to a row; half floats hold an offset well enough. */
	#deltaTexture(deltas: Float32Array): WebGLTexture {
		const gl = this.#gl;
		const entries = deltas.length / 3;
		const rows = Math.ceil(entries / MORPH_ROW);
		const padded = new Float32Array(rows * MORPH_ROW * 3);
		padded.set(deltas);
		const tex = this.#floatTexture(MORPH_DELTA_UNIT);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGB16F,
			MORPH_ROW,
			rows,
			0,
			gl.RGB,
			gl.FLOAT,
			padded,
		);
		gl.activeTexture(gl.TEXTURE0);
		return tex;
	}

	/** Bound on `unit` and left active, for the caller to fill. */
	#floatTexture(unit: number): WebGLTexture {
		const gl = this.#gl;
		const tex = gl.createTexture()!;
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		return tex;
	}

	/** Preallocated weight row updated via texSubImage2D when weights change. */
	#weightTexture(slots: number): WebGLTexture {
		const gl = this.#gl;
		const tex = this.#floatTexture(MORPH_WEIGHT_UNIT);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.R32F,
			slots,
			1,
			0,
			gl.RED,
			gl.FLOAT,
			null,
		);
		gl.activeTexture(gl.TEXTURE0);
		return tex;
	}

	/** A bone's matrix is four RGBA32F texels, read with texelFetch: no filtering. */
	#boneTexture(width: number, height: number): WebGLTexture {
		const gl = this.#gl;
		const tex = gl.createTexture()!;
		gl.activeTexture(gl.TEXTURE0 + BONE_UNIT);
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA32F,
			width,
			height,
			0,
			gl.RGBA,
			gl.FLOAT,
			null,
		);
		gl.activeTexture(gl.TEXTURE0);
		return tex;
	}

	drop(id: string) {
		const held = this.#meshes.get(id);
		if (!held) return;
		const gl = this.#gl;
		gl.deleteVertexArray(held.vao);
		for (const buf of held.buffers) gl.deleteBuffer(buf);
		if (held.texture) gl.deleteTexture(held.texture);
		if (held.skin) gl.deleteTexture(held.skin.bones);
		if (held.morph) {
			gl.deleteTexture(held.morph.deltas);
			gl.deleteTexture(held.morph.weights);
		}
		this.#meshes.delete(id);
	}

	/** Clears `tex` (w x h) and draws the mesh into it, posed `time` seconds into its
	 * `animation`. `half` is the screen box the texture covers, in the frame's
	 * half-height units. False when it couldn't. */
	draw(
		id: string,
		tex: WebGLTexture,
		w: number,
		h: number,
		camera: MeshCamera,
		half: { x: number; y: number },
		time: number,
		animation?: number,
	): boolean {
		const mesh = this.#meshes.get(id);
		const prog = this.#ensureProgram();
		const target = this.#ensureTarget(w, h);
		if (!mesh || !prog || !target) return false;
		const gl = this.#gl;

		gl.bindFramebuffer(gl.FRAMEBUFFER, target.msFbo);
		gl.viewport(0, 0, w, h);
		// The target can be bigger than this model's box; only its corner is used.
		gl.enable(gl.SCISSOR_TEST);
		gl.scissor(0, 0, w, h);
		gl.clearColor(0, 0, 0, 0);
		gl.clearDepth(1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		gl.disable(gl.SCISSOR_TEST);
		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LESS);

		gl.useProgram(prog.program);
		const u = prog.uniforms;
		const { near, far } = depthRange(camera);
		gl.uniformMatrix3fv(u["u_rotation"], false, camera.rotation);
		gl.uniform1f(u["u_radius"], camera.radius);
		gl.uniform1f(u["u_distance"], camera.distance);
		gl.uniform1f(u["u_focal"], camera.focal);
		gl.uniform2f(u["u_half"], half.x, half.y);
		gl.uniform2f(
			u["u_depth"],
			(far + near) / (far - near),
			(-2 * far * near) / (far - near),
		);
		gl.uniform1i(u["u_bones"], BONE_UNIT);
		gl.uniform1i(u["u_texture"], TEXTURE_UNIT);
		gl.uniform1i(u["u_morphDeltas"], MORPH_DELTA_UNIT);
		gl.uniform1i(u["u_morphWeights"], MORPH_WEIGHT_UNIT);
		gl.uniform1i(u["u_skinned"], mesh.skin ? 1 : 0);
		gl.uniform1i(u["u_points"], mesh.dot > 0 ? 1 : 0);
		// The dot's pixel width at unit depth: model units to frame units to pixels.
		gl.uniform1f(
			u["u_dotScale"],
			(mesh.dot * camera.radius * camera.focal * h) / (2 * half.y),
		);
		if (mesh.skin) {
			const s = mesh.skin;
			const poseTime = s.skin.animations.length > 0 ? time : 0;
			const poseAnim = animation ?? 0;
			gl.activeTexture(gl.TEXTURE0 + BONE_UNIT);
			gl.bindTexture(gl.TEXTURE_2D, s.bones);
			if (poseTime !== s.lastTime || poseAnim !== s.lastAnim) {
				s.skin.pose(poseTime, s.matrices, poseAnim);
				gl.texSubImage2D(
					gl.TEXTURE_2D,
					0,
					0,
					0,
					s.boneW,
					s.boneH,
					gl.RGBA,
					gl.FLOAT,
					s.matrices,
				);
				s.lastTime = poseTime;
				s.lastAnim = poseAnim;
			}
		}
		if (mesh.morph) {
			const m = mesh.morph;
			const morphAnim = animation ?? 0;
			gl.activeTexture(gl.TEXTURE0 + MORPH_DELTA_UNIT);
			gl.bindTexture(gl.TEXTURE_2D, m.deltas);
			gl.activeTexture(gl.TEXTURE0 + MORPH_WEIGHT_UNIT);
			gl.bindTexture(gl.TEXTURE_2D, m.weights);
			if (time !== m.lastTime || morphAnim !== m.lastAnim) {
				m.morph.weights(time, m.values, morphAnim);
				gl.texSubImage2D(
					gl.TEXTURE_2D,
					0,
					0,
					0,
					m.values.length,
					1,
					gl.RED,
					gl.FLOAT,
					m.values,
				);
				m.lastTime = time;
				m.lastAnim = morphAnim;
			}
		}
		if (mesh.texture) {
			gl.activeTexture(gl.TEXTURE0 + TEXTURE_UNIT);
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, mesh.texture);
		}
		gl.activeTexture(gl.TEXTURE0);
		gl.bindVertexArray(mesh.vao);
		// An unskinned mesh has no joint buffer, so the shader's uvec4 reads the generic
		// value, which defaults to float; ANGLE refuses the draw on the type mismatch.
		if (!mesh.skin) gl.vertexAttribI4ui(4, 0, 0, 0, 0);
		// Likewise a_morph; zero targets skips the loop.
		if (!mesh.morph) gl.vertexAttribI4i(6, 0, 0, 0, 0);
		gl.drawArrays(mesh.dot > 0 ? gl.POINTS : gl.TRIANGLES, 0, mesh.count);
		gl.disable(gl.DEPTH_TEST);

		gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.resolveFbo);
		gl.framebufferTexture2D(
			gl.DRAW_FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			tex,
			0,
		);
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.msFbo);
		gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		return true;
	}

	#ensureProgram() {
		if (this.#program || this.#failed) return this.#program;
		try {
			const program = createProgram(this.#gl, MESH_VERT, MESH_FRAG);
			this.#program = {
				program,
				uniforms: getUniformLocations(this.#gl, program),
			};
		} catch (err) {
			this.#failed = true;
			console.error(err);
		}
		return this.#program;
	}

	/** Grow-only: every model lane has its own box size, and reallocating the
	 * multisampled buffers for each one, every frame, stalls the GPU. */
	#ensureTarget(minW: number, minH: number) {
		const held = this.#target;
		if (held && held.w >= minW && held.h >= minH) return held;
		const w = Math.max(minW, held?.w ?? 0);
		const h = Math.max(minH, held?.h ?? 0);
		this.#deleteTarget();
		const gl = this.#gl;
		const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
		const msFbo = gl.createFramebuffer();
		const color = gl.createRenderbuffer();
		const depth = gl.createRenderbuffer();
		const resolveFbo = gl.createFramebuffer();
		if (!msFbo || !color || !depth || !resolveFbo) {
			if (msFbo) gl.deleteFramebuffer(msFbo);
			if (color) gl.deleteRenderbuffer(color);
			if (depth) gl.deleteRenderbuffer(depth);
			if (resolveFbo) gl.deleteFramebuffer(resolveFbo);
			return null;
		}
		gl.bindRenderbuffer(gl.RENDERBUFFER, color);
		gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
		gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
		gl.renderbufferStorageMultisample(
			gl.RENDERBUFFER,
			samples,
			gl.DEPTH_COMPONENT24,
			w,
			h,
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, msFbo);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.RENDERBUFFER,
			color,
		);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.DEPTH_ATTACHMENT,
			gl.RENDERBUFFER,
			depth,
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		this.#target = { msFbo, color, depth, resolveFbo, w, h };
		return this.#target;
	}

	#deleteTarget() {
		const t = this.#target;
		if (!t) return;
		const gl = this.#gl;
		gl.deleteFramebuffer(t.msFbo);
		gl.deleteFramebuffer(t.resolveFbo);
		gl.deleteRenderbuffer(t.color);
		gl.deleteRenderbuffer(t.depth);
		this.#target = null;
	}

	/** Frees the shared target, so it next grows to fit the new frame size. */
	releaseTarget() {
		this.#deleteTarget();
	}

	dispose() {
		for (const id of [...this.#meshes.keys()]) this.drop(id);
		this.#deleteTarget();
		if (this.#program) this.#gl.deleteProgram(this.#program.program);
		this.#program = null;
	}
}

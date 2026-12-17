export interface ParallelShaderCompile {
	readonly COMPLETION_STATUS_KHR: number;
}

export interface PendingProgram {
	program: WebGLProgram;
	vs: WebGLShader;
	fs: WebGLShader;
	vsSource: string;
	fsSource: string;
	cachedVs: boolean;
}

const vertexShaderCache = new WeakMap<
	WebGL2RenderingContext,
	Map<string, WebGLShader>
>();

function getCachedVertexShader(
	gl: WebGL2RenderingContext,
	source: string,
): { shader: WebGLShader; cached: boolean } {
	let map = vertexShaderCache.get(gl);
	if (!map) {
		map = new Map();
		vertexShaderCache.set(gl, map);
	}
	const existing = map.get(source);
	if (existing) return { shader: existing, cached: true };
	const shader = gl.createShader(gl.VERTEX_SHADER)!;
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	map.set(source, shader);
	return { shader, cached: true };
}

export function clearShaderCache(gl: WebGL2RenderingContext): void {
	const map = vertexShaderCache.get(gl);
	if (!map) return;
	for (const shader of map.values()) gl.deleteShader(shader);
	map.clear();
	vertexShaderCache.delete(gl);
}

/** Kick off shader compile and program link without forcing a synchronous driver wait. */
export function startProgram(
	gl: WebGL2RenderingContext,
	vsSource: string,
	fsSource: string,
): PendingProgram {
	const { shader: vs, cached: cachedVs } = getCachedVertexShader(gl, vsSource);
	const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
	gl.shaderSource(fs, fsSource);
	gl.compileShader(fs);
	const program = gl.createProgram()!;
	gl.attachShader(program, vs);
	gl.attachShader(program, fs);
	gl.linkProgram(program);
	return { program, vs, fs, vsSource, fsSource, cachedVs };
}

export function isProgramComplete(
	gl: WebGL2RenderingContext,
	pending: PendingProgram,
	parallel: ParallelShaderCompile,
): boolean {
	return Boolean(
		gl.getProgramParameter(pending.program, parallel.COMPLETION_STATUS_KHR),
	);
}

/** A shader that "failed" because the context is gone: every query on a lost context
 * returns null. The renderer's owner rebuilds it; it's no bug to report. */
export class ContextLostError extends Error {
	override name = "ContextLostError";
	constructor() {
		super("The WebGL context was lost");
	}
}

/** Verify link status (only querying compile logs on failure) and detach/delete the fragment shader. */
export function finishProgram(
	gl: WebGL2RenderingContext,
	pending: PendingProgram,
): WebGLProgram {
	const { program, vs, fs, vsSource, fsSource, cachedVs } = pending;
	const ok = gl.getProgramParameter(program, gl.LINK_STATUS);
	if (!ok) {
		if (gl.isContextLost()) throw new ContextLostError();
		const vsOk = gl.getShaderParameter(vs, gl.COMPILE_STATUS);
		const fsOk = gl.getShaderParameter(fs, gl.COMPILE_STATUS);
		const vsLog = vsOk ? null : gl.getShaderInfoLog(vs);
		const fsLog = fsOk ? null : gl.getShaderInfoLog(fs);
		const progLog = gl.getProgramInfoLog(program);
		gl.deleteShader(fs);
		if (!vsOk) {
			vertexShaderCache.get(gl)?.delete(vsSource);
			gl.deleteShader(vs);
		} else if (!cachedVs) {
			gl.deleteShader(vs);
		}
		gl.deleteProgram(program);
		if (!vsOk) {
			throw new Error(`Shader compile error: ${vsLog}\n\nSource:\n${vsSource}`);
		}
		if (!fsOk) {
			throw new Error(`Shader compile error: ${fsLog}\n\nSource:\n${fsSource}`);
		}
		throw new Error(`Program link error: ${progLog}`);
	}
	gl.deleteShader(fs);
	if (!cachedVs) gl.deleteShader(vs);
	return program;
}

export function cancelPendingProgram(
	gl: WebGL2RenderingContext,
	pending: PendingProgram,
): void {
	gl.deleteShader(pending.fs);
	if (!pending.cachedVs) gl.deleteShader(pending.vs);
	gl.deleteProgram(pending.program);
}

export function createProgram(
	gl: WebGL2RenderingContext,
	vsSource: string,
	fsSource: string,
): WebGLProgram {
	return finishProgram(gl, startProgram(gl, vsSource, fsSource));
}

export function getUniformLocations(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
): Record<string, WebGLUniformLocation> {
	const locations: Record<string, WebGLUniformLocation> = {};
	const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
	for (let i = 0; i < count; i++) {
		const info = gl.getActiveUniform(program, i);
		if (info) {
			const loc = gl.getUniformLocation(program, info.name);
			if (loc) locations[info.name] = loc;
		}
	}
	return locations;
}

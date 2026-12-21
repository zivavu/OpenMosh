package com.openmosh.engine.gl

import android.opengl.GLES30
import java.nio.ByteBuffer
import java.nio.ByteOrder

internal object Gl {
	fun program(vertex: String, fragment: String): Int {
		val vs = shader(GLES30.GL_VERTEX_SHADER, vertex)
		val fs = shader(GLES30.GL_FRAGMENT_SHADER, fragment)
		val program = GLES30.glCreateProgram()
		GLES30.glAttachShader(program, vs)
		GLES30.glAttachShader(program, fs)
		GLES30.glLinkProgram(program)
		GLES30.glDeleteShader(vs)
		GLES30.glDeleteShader(fs)
		val status = IntArray(1)
		GLES30.glGetProgramiv(program, GLES30.GL_LINK_STATUS, status, 0)
		if (status[0] == 0) {
			val log = GLES30.glGetProgramInfoLog(program)
			GLES30.glDeleteProgram(program)
			throw IllegalStateException("link failed: $log")
		}
		return program
	}

	private fun shader(type: Int, source: String): Int {
		val shader = GLES30.glCreateShader(type)
		GLES30.glShaderSource(shader, source)
		GLES30.glCompileShader(shader)
		val status = IntArray(1)
		GLES30.glGetShaderiv(shader, GLES30.GL_COMPILE_STATUS, status, 0)
		if (status[0] == 0) {
			val log = GLES30.glGetShaderInfoLog(shader)
			GLES30.glDeleteShader(shader)
			throw IllegalStateException("compile failed: $log")
		}
		return shader
	}

	/** The one full-screen quad every pass draws, two triangles at attribute 0. */
	fun quad(): Int {
		val vao = IntArray(1)
		GLES30.glGenVertexArrays(1, vao, 0)
		GLES30.glBindVertexArray(vao[0])
		val corners = floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, -1f, 1f, 1f, -1f, 1f, 1f)
		val data = ByteBuffer.allocateDirect(corners.size * 4).order(ByteOrder.nativeOrder())
			.asFloatBuffer().put(corners).position(0)
		val vbo = IntArray(1)
		GLES30.glGenBuffers(1, vbo, 0)
		GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, vbo[0])
		GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, corners.size * 4, data, GLES30.GL_STATIC_DRAW)
		GLES30.glEnableVertexAttribArray(0)
		GLES30.glVertexAttribPointer(0, 2, GLES30.GL_FLOAT, false, 0, 0)
		return vao[0]
	}

	fun texture(width: Int, height: Int): Int {
		val tex = IntArray(1)
		GLES30.glGenTextures(1, tex, 0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, tex[0])
		GLES30.glTexImage2D(
			GLES30.GL_TEXTURE_2D, 0, GLES30.GL_RGBA8, width, height, 0,
			GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, null,
		)
		clampAndFilter(linear = false)
		return tex[0]
	}

	/** Half-float RGBA16F texture when supported, falling back to RGBA8, with LINEAR filtering. */
	fun hdrTexture(width: Int, height: Int, halfFloat: Boolean): Int {
		val tex = IntArray(1)
		GLES30.glGenTextures(1, tex, 0)
		GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, tex[0])
		if (halfFloat) {
			GLES30.glTexImage2D(
				GLES30.GL_TEXTURE_2D, 0, GLES30.GL_RGBA16F, width, height, 0,
				GLES30.GL_RGBA, GLES30.GL_HALF_FLOAT, null,
			)
		} else {
			GLES30.glTexImage2D(
				GLES30.GL_TEXTURE_2D, 0, GLES30.GL_RGBA8, width, height, 0,
				GLES30.GL_RGBA, GLES30.GL_UNSIGNED_BYTE, null,
			)
		}
		clampAndFilter(linear = true)
		return tex[0]
	}

	/** Probes once per EGL context whether GL_RGBA16F is renderable as a color attachment. */
	fun supportsHalfFloatColorBuffer(): Boolean {
		val exts = GLES30.glGetString(GLES30.GL_EXTENSIONS).orEmpty()
		if ("EXT_color_buffer_float" !in exts && "EXT_color_buffer_half_float" !in exts) return false
		val tex = hdrTexture(2, 2, halfFloat = true)
		val fbo = framebuffer(tex)
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, fbo)
		val status = GLES30.glCheckFramebufferStatus(GLES30.GL_FRAMEBUFFER)
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
		GLES30.glDeleteFramebuffers(1, intArrayOf(fbo), 0)
		GLES30.glDeleteTextures(1, intArrayOf(tex), 0)
		return status == GLES30.GL_FRAMEBUFFER_COMPLETE
	}

	fun framebuffer(texture: Int): Int {
		val fbo = IntArray(1)
		GLES30.glGenFramebuffers(1, fbo, 0)
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, fbo[0])
		GLES30.glFramebufferTexture2D(
			GLES30.GL_FRAMEBUFFER, GLES30.GL_COLOR_ATTACHMENT0, GLES30.GL_TEXTURE_2D, texture, 0,
		)
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
		return fbo[0]
	}

	/** Filtering for the bound texture. NEAREST unless a pass asks for LINEAR, like the web. */
	fun clampAndFilter(linear: Boolean) {
		val filter = if (linear) GLES30.GL_LINEAR else GLES30.GL_NEAREST
		GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MIN_FILTER, filter)
		GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MAG_FILTER, filter)
		GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
		GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
	}
}

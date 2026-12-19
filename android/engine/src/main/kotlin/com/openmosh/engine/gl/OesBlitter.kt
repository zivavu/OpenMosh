package com.openmosh.engine.gl

import android.opengl.GLES11Ext
import android.opengl.GLES30
import com.openmosh.engine.CameraTransform
import com.openmosh.engine.EffectPack

/**
 * Copies a Camera2 [GLES11Ext.GL_TEXTURE_EXTERNAL_OES] frame through its SurfaceTexture matrix
 * and [CameraTransform] into an upright top-down 2D [Frame] that [ChainRenderer] can mosh.
 */
class OesBlitter(private val pack: EffectPack) {
	private var program = 0
	private var quad = 0
	private var uTexture = -1
	private var uFlipY = -1
	private var uTexMatrix = -1
	private var oesTexture = 0
	private val combined = FloatArray(16)

	fun onSurfaceCreated(): Int {
		quad = Gl.quad()
		program = Gl.program(pack.vertex, OES_FRAGMENT)
		uTexture = GLES30.glGetUniformLocation(program, "u_texture")
		uFlipY = GLES30.glGetUniformLocation(program, "u_flipY")
		uTexMatrix = GLES30.glGetUniformLocation(program, "u_texMatrix")
		val ids = IntArray(1)
		GLES30.glGenTextures(1, ids, 0)
		oesTexture = ids[0]
		GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTexture)
		GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_LINEAR)
		GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_LINEAR)
		GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
		GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
		return oesTexture
	}

	fun blit(
		stMatrix: FloatArray,
		sensorOrientation: Int,
		displayRotation: Int,
		frontFacing: Boolean,
		into: Frame,
	) {
		if (program == 0 || oesTexture == 0) return
		val extraRot = CameraTransform.extraRotationDegrees(stMatrix, sensorOrientation, displayRotation, frontFacing)
		val mirrorX = CameraTransform.needsMirrorX(stMatrix, frontFacing)
		val uv = CameraTransform.uvMatrix(extraRot, mirrorX)
		CameraTransform.multiply4x4(stMatrix, uv, combined)
		GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, into.fbo)
		GLES30.glViewport(0, 0, into.width, into.height)
		GLES30.glBindVertexArray(quad)
		GLES30.glUseProgram(program)
		GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
		GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTexture)
		if (uTexture >= 0) GLES30.glUniform1i(uTexture, 0)
		if (uFlipY >= 0) GLES30.glUniform1f(uFlipY, 1f)
		if (uTexMatrix >= 0) GLES30.glUniformMatrix4fv(uTexMatrix, 1, false, combined, 0)
		GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 6)
	}
}

private const val OES_FRAGMENT = """#version 300 es
#extension GL_OES_EGL_image_external_essl3 : require
precision highp float;
uniform samplerExternalOES u_texture;
uniform mat4 u_texMatrix;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec2 uv = (u_texMatrix * vec4(v_uv, 0.0, 1.0)).xy;
  outColor = texture(u_texture, uv);
}
"""

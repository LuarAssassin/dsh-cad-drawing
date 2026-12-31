import type { DecodedTile } from "../../shared/vector-wire.ts";
import {
  VECTOR_SEGMENT_STRIDE,
  VECTOR_TRIANGLE_STRIDE,
} from "../../shared/vector-types.ts";

export interface GpuTile {
  id: number;
  origin: [number, number];
  segments: number;
  triangleVertices: number;
  segmentVao: WebGLVertexArrayObject | null;
  segmentBuffer: WebGLBuffer | null;
  triangleVao: WebGLVertexArrayObject | null;
  triangleBuffer: WebGLBuffer | null;
  bytes: number;
  used: number;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Unable to allocate a WebGL2 shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (
    !gl.getShaderParameter(shader, gl.COMPILE_STATUS) &&
    !gl.isContextLost()
  ) {
    const log = gl.getShaderInfoLog(shader) ?? "unknown error";
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${log}`);
  }
  return shader;
}

export function compileProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error("Unable to allocate a WebGL2 program.");
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertex);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const log = gl.getProgramInfoLog(program) ?? "unknown error";
    gl.deleteProgram(program);
    throw new Error(`WebGL2 program link failed: ${log}`);
  }
  return program;
}

export function uniforms<K extends string>(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  names: readonly K[],
): Record<K, WebGLUniformLocation | null> {
  const out: Partial<Record<K, WebGLUniformLocation | null>> = {};
  for (const name of names) out[name] = gl.getUniformLocation(program, name);
  return out as Record<K, WebGLUniformLocation | null>;
}

export function createDataTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const texture = gl.createTexture();
  if (!texture) throw new Error("Unable to allocate a WebGL2 texture.");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function segmentVao(gl: WebGL2RenderingContext, bytes: Uint8Array) {
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
  const stride = VECTOR_SEGMENT_STRIDE;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, stride, 16);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 20);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribIPointer(3, 2, gl.UNSIGNED_SHORT, stride, 32);
  gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  return { vao, buffer };
}

function triangleVao(gl: WebGL2RenderingContext, bytes: Uint8Array) {
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
  const stride = VECTOR_TRIANGLE_STRIDE;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, stride, 8);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribIPointer(2, 2, gl.UNSIGNED_SHORT, stride, 12);
  gl.bindVertexArray(null);
  return { vao, buffer };
}

export function createTileGpu(
  gl: WebGL2RenderingContext,
  tile: DecodedTile,
  used: number,
): GpuTile {
  const seg = tile.segments ? segmentVao(gl, tile.segmentBytes) : null;
  const tri = tile.triangleVertices
    ? triangleVao(gl, tile.triangleBytes)
    : null;
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return {
    id: tile.id,
    origin: tile.origin,
    segments: tile.segments,
    triangleVertices: tile.triangleVertices,
    segmentVao: seg?.vao ?? null,
    segmentBuffer: seg?.buffer ?? null,
    triangleVao: tri?.vao ?? null,
    triangleBuffer: tri?.buffer ?? null,
    bytes: tile.segmentBytes.byteLength + tile.triangleBytes.byteLength,
    used,
  };
}

export function deleteTileGpu(gl: WebGL2RenderingContext, tile: GpuTile) {
  gl.deleteVertexArray(tile.segmentVao);
  gl.deleteBuffer(tile.segmentBuffer);
  gl.deleteVertexArray(tile.triangleVao);
  gl.deleteBuffer(tile.triangleBuffer);
}

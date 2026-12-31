import type { VectorView } from "../../shared/vector-lod.ts";
import type { VectorSceneMeta } from "../../shared/vector-types.ts";
import type { DecodedTile } from "../../shared/vector-wire.ts";
import type { GpuTile } from "./vector-gl.ts";
import {
  buildPatternTexels,
  CLEAR_COLORS,
  LAYER_TEXTURE_WIDTH,
} from "../../shared/vector-wire.ts";
import {
  compileProgram,
  createDataTexture,
  createTileGpu,
  deleteTileGpu,
  uniforms,
} from "./vector-gl.ts";
import {
  LINE_FRAGMENT_SHADER,
  LINE_VERTEX_SHADER,
  TRIANGLE_FRAGMENT_SHADER,
  TRIANGLE_VERTEX_SHADER,
} from "./vector-shaders.ts";

export type VectorTheme = "dark" | "light";
export type DeviceRect = [x: number, y: number, width: number, height: number];

const UNIFORM_NAMES = [
  "u_cam",
  "u_viewport",
  "u_zoom",
  "u_scale",
  "u_theme",
  "u_layer_count",
  "u_layers",
  "u_patterns",
  "u_pattern_count",
] as const;

type UniformMap = Record<
  (typeof UNIFORM_NAMES)[number],
  WebGLUniformLocation | null
>;

interface Pipeline {
  line: WebGLProgram;
  triangle: WebGLProgram;
  lineUniforms: UniformMap;
  triangleUniforms: UniformMap;
  layers: WebGLTexture;
  patterns: WebGLTexture;
}

export const DEFAULT_GPU_BUDGET = 384 * 1024 * 1024;

export class VectorRenderer {
  readonly gl: WebGL2RenderingContext;
  private pipeline: Pipeline | null = null;
  private readonly tiles = new Map<number, GpuTile>();
  private clock = 0;
  private layerRgba: Uint8Array = new Uint8Array(4);
  private theme: VectorTheme = "dark";
  gpuBytes = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly meta: VectorSceneMeta,
  ) {
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 is unavailable.");
    this.gl = gl;
    this.setup();
  }

  setup() {
    const gl = this.gl;
    for (const tile of this.tiles.values()) deleteTileGpu(gl, tile);
    this.tiles.clear();
    this.gpuBytes = 0;
    const line = compileProgram(gl, LINE_VERTEX_SHADER, LINE_FRAGMENT_SHADER);
    const triangle = compileProgram(
      gl,
      TRIANGLE_VERTEX_SHADER,
      TRIANGLE_FRAGMENT_SHADER,
    );
    const patterns = createDataTexture(gl);
    const texels = buildPatternTexels(this.meta.patterns);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      3,
      texels.length / 12,
      0,
      gl.RGBA,
      gl.FLOAT,
      texels,
    );
    const layers = createDataTexture(gl);
    this.pipeline = {
      line,
      triangle,
      lineUniforms: uniforms(gl, line, UNIFORM_NAMES),
      triangleUniforms: uniforms(gl, triangle, UNIFORM_NAMES),
      layers,
      patterns,
    };
    this.uploadLayers();
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private uploadLayers() {
    const gl = this.gl;
    if (!this.pipeline) return;
    const rows = Math.max(
      1,
      Math.ceil(this.layerRgba.length / 4 / LAYER_TEXTURE_WIDTH),
    );
    const data = new Uint8Array(LAYER_TEXTURE_WIDTH * rows * 4);
    data.set(this.layerRgba.subarray(0, data.length));
    gl.bindTexture(gl.TEXTURE_2D, this.pipeline.layers);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      LAYER_TEXTURE_WIDTH,
      rows,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    );
  }

  setStyle(layerRgba: Uint8Array, theme: VectorTheme) {
    this.theme = theme;
    if (
      layerRgba.length === this.layerRgba.length &&
      layerRgba.every((value, i) => value === this.layerRgba[i])
    )
      return;
    this.layerRgba = layerRgba;
    this.uploadLayers();
  }

  has(id: number) {
    return this.tiles.has(id);
  }

  get residentCount() {
    return this.tiles.size;
  }

  upload(tile: DecodedTile) {
    if (this.tiles.has(tile.id) || this.gl.isContextLost()) return;
    const gpu = createTileGpu(this.gl, tile, ++this.clock);
    this.tiles.set(tile.id, gpu);
    this.gpuBytes += gpu.bytes;
  }

  evict(budget: number, protect: ReadonlySet<number>) {
    if (this.gpuBytes <= budget) return;
    const victims = [...this.tiles.values()]
      .filter((tile) => !protect.has(tile.id))
      .sort((a, b) => a.used - b.used);
    for (const tile of victims) {
      if (this.gpuBytes <= budget) break;
      deleteTileGpu(this.gl, tile);
      this.tiles.delete(tile.id);
      this.gpuBytes -= tile.bytes;
    }
  }

  hibernateDetailTiles(keepIds: ReadonlySet<number>) {
    if (this.gl.isContextLost()) return;
    for (const tile of [...this.tiles.values()]) {
      if (keepIds.has(tile.id)) continue;
      deleteTileGpu(this.gl, tile);
      this.tiles.delete(tile.id);
      this.gpuBytes -= tile.bytes;
    }
  }

  private bind(
    program: WebGLProgram,
    u: UniformMap,
    view: VectorView,
    pipeline: Pipeline,
  ) {
    const gl = this.gl;
    gl.useProgram(program);
    gl.uniform2f(u.u_viewport, view.deviceWidth, view.deviceHeight);
    gl.uniform1f(u.u_zoom, view.devicePpw);
    gl.uniform1f(u.u_scale, 1);
    gl.uniform1i(u.u_theme, this.theme === "light" ? 1 : 0);
    gl.uniform1i(
      u.u_layer_count,
      Math.max(1, Math.min(this.meta.layers.length, 65535)),
    );
    gl.uniform1i(u.u_pattern_count, Math.max(1, this.meta.patterns.length));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pipeline.layers);
    gl.uniform1i(u.u_layers, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pipeline.patterns);
    gl.uniform1i(u.u_patterns, 1);
  }

  draw(view: VectorView, ids: readonly number[], clip: DeviceRect | null) {
    const gl = this.gl;
    const pipeline = this.pipeline;
    if (!pipeline || gl.isContextLost()) return;
    gl.viewport(0, 0, view.deviceWidth, view.deviceHeight);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (clip) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...clip);
    }
    const [r, g, b] = CLEAR_COLORS[this.theme];
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const tiles = ids
      .map((id) => this.tiles.get(id))
      .filter((tile): tile is GpuTile => tile !== undefined);
    const stamp = ++this.clock;
    for (const tile of tiles) tile.used = stamp;
    const cam = (tile: GpuTile, u: UniformMap) =>
      gl.uniform2f(u.u_cam, view.cx - tile.origin[0], view.cy - tile.origin[1]);
    this.bind(pipeline.triangle, pipeline.triangleUniforms, view, pipeline);
    for (const tile of tiles) {
      if (!tile.triangleVao) continue;
      cam(tile, pipeline.triangleUniforms);
      gl.bindVertexArray(tile.triangleVao);
      gl.drawArrays(gl.TRIANGLES, 0, tile.triangleVertices);
    }
    this.bind(pipeline.line, pipeline.lineUniforms, view, pipeline);
    for (const tile of tiles) {
      if (!tile.segmentVao) continue;
      cam(tile, pipeline.lineUniforms);
      gl.bindVertexArray(tile.segmentVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, tile.segments);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
  }

  dispose() {
    const gl = this.gl;
    for (const tile of this.tiles.values()) deleteTileGpu(gl, tile);
    this.tiles.clear();
    this.gpuBytes = 0;
    if (this.pipeline) {
      gl.deleteProgram(this.pipeline.line);
      gl.deleteProgram(this.pipeline.triangle);
      gl.deleteTexture(this.pipeline.layers);
      gl.deleteTexture(this.pipeline.patterns);
      this.pipeline = null;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  contextLost() {
    this.tiles.clear();
    this.gpuBytes = 0;
    this.pipeline = null;
  }
}

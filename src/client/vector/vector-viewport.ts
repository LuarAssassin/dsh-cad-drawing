import type { Bounds } from "../../shared/cli-types.ts";
import type { VectorView, WorldBox } from "../../shared/vector-lod.ts";
import type {
  ViewportSize,
  WorldCamera,
} from "../../shared/viewport-camera.ts";
import type { VectorScene } from "./vector-loader.ts";
import type { DeviceRect, VectorTheme } from "./vector-renderer.ts";
import {
  batchTiles,
  intersect,
  planFrame,
  prefetchCandidates,
  tilesInView,
  viewBox,
} from "../../shared/vector-lod.ts";
import { buildLayerStyles, decodeTileBatch } from "../../shared/vector-wire.ts";
import { TileLoader } from "./vector-loader.ts";
import { DEFAULT_GPU_BUDGET, VectorRenderer } from "./vector-renderer.ts";

export interface VectorInput {
  camera: WorldCamera;
  size: ViewportSize;
  clip: Bounds | null;
  theme: VectorTheme;
  hidden?: readonly string[];
  dimmed?: readonly string[];
  unlocked?: readonly string[];
}

export interface VectorCallbacks {
  onReady: () => void;
  onFailed: (reason: string) => void;
}

const LOST_TIMEOUT_MS = 3000;
const MAX_FAILURES = 2;

export function clipToDevice(
  clip: Bounds,
  view: VectorView,
): DeviceRect | null {
  const x0 = Math.floor(
    (clip.min_x - view.cx) * view.devicePpw + view.deviceWidth / 2,
  );
  const x1 = Math.ceil(
    (clip.max_x - view.cx) * view.devicePpw + view.deviceWidth / 2,
  );
  const top = Math.floor(
    view.deviceHeight / 2 - (clip.max_y - view.cy) * view.devicePpw,
  );
  const bottom = Math.ceil(
    view.deviceHeight / 2 - (clip.min_y - view.cy) * view.devicePpw,
  );
  const left = Math.max(0, x0);
  const right = Math.min(view.deviceWidth, x1);
  const low = Math.max(0, view.deviceHeight - bottom);
  const high = Math.min(view.deviceHeight, view.deviceHeight - top);
  if (right <= left || high <= low) return null;
  return [left, low, right - left, high - low];
}

export class VectorViewport {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: VectorRenderer;
  private readonly loader: TileLoader;
  private readonly abort = new AbortController();
  private input: VectorInput | null = null;
  private frame = 0;
  private inflight = false;
  private failures = 0;
  private ready = false;
  private lost = false;
  private hibernated = false;
  private lostTimer?: ReturnType<typeof setTimeout>;
  private styleKey = "";
  private styleMs = 0;
  private disposed = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly scene: VectorScene,
    private readonly callbacks: VectorCallbacks,
    private readonly budget = DEFAULT_GPU_BUDGET,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "mt-gl";
    this.canvas.setAttribute("aria-hidden", "true");
    host.append(this.canvas);
    try {
      this.renderer = new VectorRenderer(this.canvas, scene.meta);
    } catch (err) {
      this.canvas.remove();
      throw err;
    }
    this.loader = new TileLoader(scene);
    this.canvas.addEventListener("webglcontextlost", this.onLost);
    this.canvas.addEventListener("webglcontextrestored", this.onRestored);
  }

  private readonly onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
    this.renderer.contextLost();
    this.styleKey = "";
    clearTimeout(this.lostTimer);
    this.lostTimer = setTimeout(
      () => this.fail("WebGL2 context was not restored."),
      LOST_TIMEOUT_MS,
    );
  };

  private readonly onRestored = () => {
    clearTimeout(this.lostTimer);
    this.lost = false;
    try {
      this.renderer.setup();
      if (this.input) this.update(this.input);
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
  };

  private fail(reason: string) {
    if (this.disposed) return;
    this.dispose();
    this.callbacks.onFailed(reason);
  }

  setHibernated(next: boolean) {
    if (this.disposed || this.hibernated === next) return;
    this.hibernated = next;
    this.host.dataset.vectorHibernated = next ? "true" : "false";
    if (next) {
      const coarseKeep = new Set<number>();
      const level0 = this.scene.meta.levels[0];
      if (level0) {
        for (let i = 0; i < level0.tileCount; i += 1) {
          coarseKeep.add(level0.firstTile + i);
        }
      }
      this.renderer.hibernateDetailTiles(coarseKeep);
      this.host.dataset.vectorResident = String(this.renderer.residentCount);
      this.host.dataset.vectorGpuBytes = String(this.renderer.gpuBytes);
      return;
    }
    this.schedule();
  }

  update(input: VectorInput) {
    this.input = input;
    const key = JSON.stringify([
      input.theme,
      input.hidden,
      input.dimmed,
      input.unlocked,
    ]);
    if (key !== this.styleKey && !this.lost) {
      this.styleKey = key;
      const start = performance.now();
      this.renderer.setStyle(
        buildLayerStyles(
          this.scene.meta.layers,
          input.hidden,
          input.dimmed,
          input.unlocked,
        ),
        input.theme,
      );
      this.styleMs = performance.now() - start;
    }
    if (!this.hibernated) {
      this.schedule();
    }
  }

  schedule() {
    if (this.frame || this.disposed || this.hibernated) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private view(input: VectorInput): VectorView | null {
    const { width, height } = input.size;
    if (!width || !height) return null;
    const dpr = Math.min(Math.max(globalThis.devicePixelRatio || 1, 1), 3);
    const deviceWidth = Math.max(1, Math.round(width * dpr));
    const deviceHeight = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== deviceWidth) this.canvas.width = deviceWidth;
    if (this.canvas.height !== deviceHeight) this.canvas.height = deviceHeight;
    return {
      cx: input.camera.cx,
      cy: input.camera.cy,
      devicePpw: input.camera.pxPerWorld * (deviceWidth / width),
      deviceWidth,
      deviceHeight,
    };
  }

  private render() {
    const input = this.input;
    if (!input || this.lost || this.disposed || this.hibernated) return;
    const view = this.view(input);
    if (!view) return;
    const clipBox: WorldBox | null = input.clip
      ? [input.clip.min_x, input.clip.min_y, input.clip.max_x, input.clip.max_y]
      : null;
    const resident = (id: number) => this.renderer.has(id);
    const plan = planFrame(this.scene.meta, view, clipBox, resident);
    const clip = input.clip ? clipToDevice(input.clip, view) : null;
    if (input.clip && !clip) this.renderer.draw(view, [], [0, 0, 0, 0]);
    else this.renderer.draw(view, plan.draw, clip);
    const protect = new Set(plan.draw);
    if (plan.level !== plan.target) {
      const visible = viewBox(view);
      const box = clipBox ? (intersect(visible, clipBox) ?? visible) : visible;
      const wanted = tilesInView(
        this.scene.meta,
        plan.target,
        box,
        view.devicePpw,
      );
      for (const id of wanted) {
        if (resident(id)) protect.add(id);
      }
    }
    this.renderer.evict(this.budget, protect);
    this.publish(plan.level, plan.target, view);
    if ((plan.complete || plan.draw.length > 0) && !this.ready) {
      this.ready = true;
      this.callbacks.onReady();
    }
    if (plan.missing.length) this.request(plan.missing);
    else if (!this.inflight) {
      const extra = prefetchCandidates(
        this.scene.meta,
        view,
        clipBox,
        resident,
      );
      if (extra.length && this.renderer.gpuBytes < this.budget * 0.75)
        this.request(extra);
    }
  }

  private publish(level: number, target: number, view: VectorView) {
    const stats = this.loader.stats;
    const data = this.host.dataset;
    data.vectorView = [
      view.cx,
      view.cy,
      view.devicePpw,
      view.deviceWidth,
      view.deviceHeight,
    ].join(",");
    data.vectorLevel = String(level);
    data.vectorTarget = String(target);
    data.vectorResident = String(this.renderer.residentCount);
    data.vectorGpuBytes = String(this.renderer.gpuBytes);
    data.vectorRequests = String(stats.requests);
    data.vectorBytes = String(stats.bytes);
    data.vectorLastMs = stats.lastMs.toFixed(1);
    data.vectorMaxMs = stats.maxMs.toFixed(1);
    data.vectorTransport = this.loader.transport;
    data.vectorRpcFallbacks = String(stats.rpcFallbacks);
    data.vectorStyleMs = this.styleMs.toFixed(3);
  }

  private request(ids: readonly number[]) {
    if (this.inflight || this.disposed || this.hibernated) return;
    const batch = batchTiles(this.scene.meta, ids)[0];
    if (!batch?.length) return;
    this.inflight = true;
    void this.loader
      .fetch(batch, this.abort.signal)
      .then((bytes) => {
        if (this.disposed || this.lost) return;
        for (const tile of decodeTileBatch(bytes)) this.renderer.upload(tile);
        this.failures = 0;
      })
      .catch((err: unknown) => {
        if (this.disposed) return;
        this.failures += 1;
        if (this.failures >= MAX_FAILURES)
          this.fail(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        this.inflight = false;
        this.schedule();
      });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    clearTimeout(this.lostTimer);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    this.renderer.dispose();
    this.canvas.remove();
  }
}

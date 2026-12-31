import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMiaotuPlugin,
  DEFAULT_CLI_VERSION,
  TYPERT_INVOCATIONS,
} from "../src/index.ts";
import {
  DrawingSessionDescriptorSchema,
  OpenDrawingSessionInputSchema,
} from "../src/typert/schemas.ts";

const MOCK_KERNEL_SERVE = `#!/usr/bin/env node
import {appendFileSync,existsSync,writeFileSync} from "node:fs";
import {createInterface} from "node:readline";
const log = process.env.MOCK_LOG;
const record = (entry) => appendFileSync(log, JSON.stringify({ ...entry, pid: process.pid }) + "\\n");
const diag = {truncated:false,entity_limit_hit:false,segment_budget_hit:false,triangle_budget_hit:false,missing_xrefs:[],missing_font_count:0,recovery_warnings:0};
const bounds = {min_x:0,min_y:0,max_x:200,max_y:100};
const reply = (id, value) => process.stdout.write(JSON.stringify({ok:true,schema_version:1,elapsed_ms:2,...(id!==undefined?{id}:{}),...value}) + "\\n");
const cmd = process.argv[2];
record({cmd});
if (cmd === "version") {
  reply(undefined, {version:"1.0.5",serve:true,serve_protocol:2,vector:0});
} else if (cmd === "serve") {
  for await (const line of createInterface({input:process.stdin})) {
    const req = JSON.parse(line);
    record(req);
    if (req.file?.endsWith("crash.dwg") && !existsSync(log + ".crashed")) {
      writeFileSync(log + ".crashed", "");
      process.exit(7);
    }
    if (req.file?.endsWith("slow.dwg")) {
      await new Promise((r) => setTimeout(r, 120));
    }
    if (req.method === "open") {
      reply(req.id, {
        doc_rev: 1,
        inspect: {file:req.file,sha256:"a".repeat(64),format:"dwg",dwg_version:"AC1032",units:"mm",active_layout:"Model",layouts:["Model"],bounds,entity_count:33,segment_count:99,triangle_count:0,layer_count:1,text_count:2,sheet_count:1,block_ref_count:0,diagnostics:diag},
        sheets: {active_layout:"Model",sheets:[{index:0,title:"A-101",bounds,width:200,height:100,aspect_ratio:2,entity_count:33}],diagnostics:diag},
        layers: {active_layout:"Model",units:"mm",layers:[{index:0,name:"WALL",visible:true,color_rgb:[255,255,255],entity_count:33,segment_count:99,total_length:400,closed_area:100}],diagnostics:diag},
      });
    } else if (req.method === "inspect") {
      reply(req.id, {file:req.file,sha256:"a".repeat(64),format:"dwg",dwg_version:"AC1032",units:"mm",active_layout:"Model",layouts:["Model"],bounds,entity_count:33,segment_count:99,triangle_count:0,layer_count:1,text_count:2,sheet_count:1,block_ref_count:0,diagnostics:diag});
    } else if (req.method === "snap") {
      reply(req.id, {hit:{x:10,y:20,kind:"endpoint",distance:0.5}});
    } else if (req.method === "render") {
      const png = Buffer.from("89504e470d0a1a0a", "hex");
      process.stdout.write(JSON.stringify({ok:true,schema_version:1,elapsed_ms:2,id:req.id,binary_length:png.length,out_path:req.out??"",width:req.width??800,height:req.height??600,theme:req.theme??"light",viewport_bounds:bounds,bytes:png.length,entity_count:33,segment_count:99,diagnostics:diag}) + "\\n");
      process.stdout.write(png);
    }
  }
}
`;

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "miaotu-kernel-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function requests(): Array<{
  cmd?: string;
  pid: number;
  id?: number;
  method?: string;
  file?: string;
}> {
  const file = path.join(home, "requests");
  return fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : [];
}

function setup() {
  const binary = path.join(home, "cli.mjs");
  fs.writeFileSync(binary, MOCK_KERNEL_SERVE, { mode: 0o755 });
  return createMiaotuPlugin(
    {},
    {
      dshHome: home,
      initialConfig: { defaultRenderTheme: "light" },
      env: {
        ...process.env,
        MIAOTU_CLI_BIN: binary,
        MIAOTU_CLI_DISABLE_SERVE: "0",
        MOCK_LOG: path.join(home, "requests"),
      },
    },
  );
}

describe("cadDocumentKernel unified hot session & priority queue", () => {
  it("validates openDrawingSession Typert codec and shares a single resident process across GUI and cad_* tools", async () => {
    expect(DEFAULT_CLI_VERSION).toBe("1.0.5");
    const inv = TYPERT_INVOCATIONS.find(
      (item) => item.method === "openDrawingSession",
    );
    expect(inv?.parameters[0]?.codec.schema).toBe(
      OpenDrawingSessionInputSchema,
    );
    expect(inv?.result.schema).toBe(DrawingSessionDescriptorSchema);

    const plugin = setup();
    try {
      const desc = await plugin.rpc.openDrawingSession({
        path: "/tmp/plan.dwg",
        sheet: 0,
      });
      expect(DrawingSessionDescriptorSchema.parse(desc)).toMatchObject({
        filePath: "/tmp/plan.dwg",
        theme: "light",
        entityCount: 33,
        snapSupported: true,
      });

      const inspectTool = plugin.tools.find((t) => t.name === "cad_inspect")!;
      const toolOut = (await inspectTool.execute({
        file: "/tmp/plan.dwg",
      })) as { entity_count: number };
      expect(toolOut.entity_count).toBe(33);

      const calls = requests();
      expect(calls.filter((r) => r.cmd === "version")).toHaveLength(1);
      expect(calls.filter((r) => r.cmd === "serve")).toHaveLength(1);
      expect(new Set(calls.slice(1).map((r) => r.pid)).size).toBe(1);
    } finally {
      await plugin.dispose();
    }
  });

  it("prioritizes realtime snap ahead of queued background/foreground jobs and recovers from daemon crash", async () => {
    const plugin = setup();
    try {
      await plugin.kernel.acquire();
      const slowOpen = plugin.kernel.openDocument("/tmp/slow.dwg", {
        priority: "foreground",
      });
      slowOpen.catch(() => {});
      await vi.waitFor(
        () =>
          expect(requests().some((r) => r.file === "/tmp/slow.dwg")).toBe(true),
        { timeout: 5000 },
      );

      const bgInspect = plugin.kernel.inspect("/tmp/bg.dwg", {
        priority: "background",
      });
      const fgInspect = plugin.kernel.inspect("/tmp/fg.dwg", {
        priority: "foreground",
      });
      const rtSnap = plugin.kernel.snap("/tmp/rt.dwg", {
        x: 10,
        y: 20,
        tolerance: 5,
      });

      const [, , , snapRes] = await Promise.all([
        slowOpen,
        bgInspect,
        fgInspect,
        rtSnap,
      ]);
      expect(snapRes.hit?.kind).toBe("endpoint");

      const methodOrder = requests()
        .filter((r) => r.method)
        .map((r) => `${r.method}:${path.basename(r.file ?? "")}`);
      expect(methodOrder).toEqual([
        "open:slow.dwg",
        "snap:rt.dwg",
        "inspect:fg.dwg",
        "inspect:bg.dwg",
      ]);

      const recovered = await plugin.kernel.inspect("/tmp/crash.dwg");
      expect(recovered.entity_count).toBe(33);
      expect(requests().filter((r) => r.cmd === "serve")).toHaveLength(2);
    } finally {
      await plugin.dispose();
    }
  });
});

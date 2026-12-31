import type { MeasurementRecord, ViewerMarkup } from "../src/shared/types.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createMiaotuPlugin, TYPERT_INVOCATIONS } from "../src/index.ts";

const cli = `#!/usr/bin/env node
import {appendFileSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {dirname} from "node:path";
import {createInterface} from "node:readline";
const [cmd,...args]=process.argv.slice(2);
const flag=name=>args.includes(name)?args[args.indexOf(name)+1]:undefined;
const diag={truncated:false,entity_limit_hit:false,segment_budget_hit:false,triangle_budget_hit:false,missing_xrefs:[],missing_font_count:0,recovery_warnings:0};
const bounds={min_x:0,min_y:0,max_x:120,max_y:80};
function send(payload){console.log(JSON.stringify({ok:true,schema_version:1,elapsed_ms:1,...payload}));}
function writeBinaryReply(header,bytes){
 process.stdout.write(JSON.stringify({ok:true,schema_version:1,elapsed_ms:1,binary_length:bytes.length,...header})+"\\n");
 process.stdout.write(bytes);
}
function run(req){
 const temp=flag("--markup-json");
 const data=temp?JSON.parse(readFileSync(temp,"utf8")):req.markup_json;
 appendFileSync(process.env.LOG,JSON.stringify({cmd,pid:process.pid,req,temp,args,data})+"\\n");
 const out=req.out??flag("--out");
 const method=req.method??cmd.replace("-","_");
 if(method==="open")return send({doc_rev:1,inspect:{file:req.file,sha256:"0".repeat(64),format:"dwg",dwg_version:"AC1032",units:"mm",active_layout:"Model",layouts:["Model"],bounds,entity_count:10,segment_count:20,triangle_count:0,layer_count:2,text_count:1,sheet_count:1,block_ref_count:0,diagnostics:diag},sheets:{active_layout:"Model",sheets:[],diagnostics:diag},layers:{active_layout:"Model",units:"mm",layers:[],diagnostics:diag}});
 if(method==="inspect")return send({file:args[0],sha256:"0".repeat(64),format:"dwg",dwg_version:"AC1032",units:"mm",active_layout:"Model",layouts:["Model"],bounds,entity_count:10,segment_count:20,triangle_count:0,layer_count:2,text_count:1,sheet_count:1,block_ref_count:0,diagnostics:diag});
 if(method==="sheets")return send({active_layout:"Model",sheets:[],diagnostics:diag});
 if(method==="layers")return send({active_layout:"Model",units:"mm",layers:[],diagnostics:diag});
 if(method==="vector_open")return send({ok:false,code:"INVALID_REQUEST",message:"no vector"});
 if(method==="query")return send({total_matched:1,total_length:20,total_closed_area:0,aggregate_bounds:bounds,entities:[{handle:"FF",kind:"LINE",layer:"0",bounds,width:10,height:10,segment_count:1,length:20,closed_area:0,nearby_texts:[]}],diagnostics:diag});
 if(method==="search")return send({query:req.query??flag("--query"),total_matches:1,offset:0,limit:50,matches:[{handle:"F",text:"CAD",layer:"L",bounds:{min_x:1,min_y:2,max_x:3,max_y:4},sheet_index:0}],diagnostics:diag});
 if(method==="snap")return send({hit:{x:5,y:1,kind:"endpoint",distance:1}});
 if(method==="render"){
  const png=Buffer.from("89504e470d0a1a0a","hex");
  if(out){mkdirSync(dirname(out),{recursive:true});writeFileSync(out,png);}
  if(req.binary_png)return writeBinaryReply({out_path:out??"",width:400,height:300,theme:"light",bytes:8,viewport_bounds:bounds,entity_count:10,segment_count:20,diagnostics:diag},png);
  return send({out_path:out,width:400,height:300,theme:"light",bytes:8,viewport_bounds:bounds,entity_count:10,segment_count:20,diagnostics:diag});
 }
 const mode=req.mode??flag("--mode");
 if(mode==="sheets")return send({ok:false,code:"INVALID_ARGUMENT",message:"no sheets"});
 const value=Buffer.from("%PDF-sample");
 mkdirSync(dirname(out),{recursive:true});
 writeFileSync(out,value);
 send({out_path:out,bytes:value.length,mode,color:req.color??flag("--color"),pages:1,raster_images:0,diagnostics:diag});
}
if(cmd==="version")send({version:"1.0.5",serve:process.env.RESIDENT==="yes",serve_protocol:2});
else if(cmd==="serve"){for await(const line of createInterface({input:process.stdin}))run(JSON.parse(line));}
else run({});
`;

const homes: string[] = [];
afterEach(() => {
  for (const dir of homes.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

function setup(serve: boolean) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "viewer-"));
  homes.push(home);
  const bin = path.join(home, "cli.mjs");
  fs.writeFileSync(bin, cli, { mode: 0o755 });
  const log = path.join(home, "log");
  const plugin = createMiaotuPlugin(
    {},
    {
      dshHome: home,
      env: {
        ...process.env,
        MIAOTU_CLI_BIN: bin,
        LOG: log,
        RESIDENT: serve ? "yes" : "no",
      },
    },
  );
  return { home, plugin, log };
}

const marks: ViewerMarkup[] = [
  { kind: "cloud", a: [0, 1], b: [10, 12] },
  { kind: "arrow", a: [0, 1], b: [2, 3] },
  { kind: "text", a: [4, 5], text: "复核", height: 1 },
];
const records: MeasurementRecord[] = [
  { kind: "distance", value: 5, segments: [5], category: "P" },
];

describe("interactive v2 host 10-method RPC", () => {
  for (const serve of [true, false]) {
    it(`opens drawing session, executes viewerQuery (search/snap/pick/readAsset), mutates ledger, and exports PDF & tables (serve=${serve})`, async () => {
      const { home, plugin, log } = setup(serve);
      const { rpc } = plugin;
      const dwgPath = path.join(home, "图 A.dwg");
      fs.writeFileSync(dwgPath, "AC1032", "utf8");
      const source = { path: dwgPath, layout: "Model" };
      const view = { ...source, marks, dimLayers: ["D"], hideLayers: ["H"] };
      try {
        const desc = await rpc.openDrawingSession({
          ...view,
          highlightHandle: "FF",
          preferRaster: true,
        });
        expect(desc).toMatchObject({
          dimmedLayers: ["D"],
          hiddenLayers: ["H"],
          snapSupported: serve,
        });
        expect(desc.raster?.token).toBeTruthy();
        const readRaster = await rpc.viewerQuery({
          kind: "readAsset",
          token: desc.raster!.token,
        });
        expect(readRaster).toMatchObject({
          kind: "readAsset",
          mediaType: "image/png",
        });

        const found = await rpc.viewerQuery({
          kind: "search",
          ...source,
          query: "CAD",
        });
        expect(found).toMatchObject({
          kind: "search",
          query: "CAD",
          totalMatches: 1,
          matches: [{ handle: "F", sheetIndex: 0 }],
        });

        const snap = await rpc.viewerQuery({
          kind: "snap",
          ...source,
          x: 4,
          y: 1,
          tolerance: 2,
          hideLayers: ["H"],
        });
        expect(snap).toEqual(
          serve
            ? {
                kind: "snap",
                hit: { x: 5, y: 1, kind: "endpoint", distance: 1 },
                elapsedMs: 1,
              }
            : { kind: "snap", hit: null, elapsedMs: 0 },
        );

        const picked = await rpc.viewerQuery({
          kind: "pick",
          ...source,
          bbox: [0, 0, 50, 50],
        });
        expect(picked).toMatchObject({
          kind: "pick",
          totalMatched: 1,
        });

        const ledgerRes = await rpc.mutateLedger({
          path: dwgPath,
          author: "human",
          annotations: marks,
        });
        expect(ledgerRes.ledger.annotations).toHaveLength(3);
        expect(fs.existsSync(ledgerRes.indexPath)).toBe(true);

        const pdf = await rpc.exportFromViewer({
          kind: "pdf",
          ...view,
          mode: "view",
          bbox: [0, 0, 12, 14],
        });
        if (pdf.kind !== "pdf") throw new Error("expected pdf");
        expect(pdf.rasterImages).toBe(0);
        const pdfAsset = await rpc.viewerQuery({
          kind: "readAsset",
          token: pdf.asset.token,
        });
        if (pdfAsset.kind !== "readAsset") throw new Error("expected asset");
        expect(pdfAsset.dataBase64).toBe(
          fs.readFileSync(pdf.outPath, "base64"),
        );

        await expect(
          rpc.exportFromViewer({ kind: "pdf", ...view, mode: "sheets" }),
        ).rejects.toThrow("no sheets");

        for (const format of ["csv", "xlsx"] as const) {
          const table = await rpc.exportFromViewer({
            kind: "table",
            path: dwgPath,
            format,
            records,
          });
          expect(table).toMatchObject({
            kind: "table",
            format,
            recordCount: 1,
            totals: { P: { length: 5, count: 1, area: 0 } },
          });
          expect(fs.existsSync(table.outPath)).toBe(true);
        }

        const calls: Array<{ pid: number; temp?: string }> = fs
          .readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        if (serve) {
          expect(new Set(calls.map((c) => c.pid)).size).toBe(1);
        } else {
          for (const call of calls) {
            if (call.temp) {
              expect(fs.existsSync(path.dirname(call.temp))).toBe(false);
            }
          }
        }
      } finally {
        await plugin.dispose();
      }
    });
  }

  it("rejects invalid view ranges, caller-controlled destinations, and malformed records via Typert codecs", () => {
    for (const [method, input] of [
      ["viewerQuery", { kind: "search", path: "x.dwg", query: " " }],
      [
        "viewerQuery",
        { kind: "snap", path: "x.dwg", x: 1, y: 1, tolerance: 0 },
      ],
      [
        "exportFromViewer",
        { kind: "pdf", path: "x.dwg", mode: "view", bbox: [1, 2, 1, 3] },
      ],
      [
        "exportFromViewer",
        { kind: "pdf", path: "x.dwg", mode: "all", out: "x.pdf" },
      ],
      ["exportFromViewer", { kind: "table", records: [{}], format: "csv" }],
    ] as const) {
      const descriptor = TYPERT_INVOCATIONS.find(
        (inv) => inv.method === method,
      );
      expect(
        descriptor?.parameters[0]?.codec.schema.safeParse(input).success,
      ).toBe(false);
    }
  });
});

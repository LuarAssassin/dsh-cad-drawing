import type { MeasurementRecord, ViewerMarkup } from "../src/shared/types.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createMiaotuPlugin, TYPERT_INVOCATIONS } from "../src/index.ts";

const cli = `#!/usr/bin/env node
import {appendFileSync,readFileSync,writeFileSync,truncateSync} from "node:fs";
import {createInterface} from "node:readline";
const [cmd,...args]=process.argv.slice(2);
const flag=name=>args.includes(name)?args[args.indexOf(name)+1]:undefined;
function send(payload){console.log(JSON.stringify({ok:true,schema_version:1,elapsed_ms:1,...payload}));}
function run(req){
 const temp=flag("--markup-json")??flag("--input-json");
 const data=temp?readFileSync(temp,"utf8"):req.markup_json??req.records_json;
 appendFileSync(process.env.LOG,JSON.stringify({cmd,pid:process.pid,req,temp,args,data})+"\\n");
 const out=req.out??flag("--out");
 const method=req.method??cmd.replace("-","_");
 if(method==="search")return send({query:req.query??flag("--query"),total_matches:1,matches:[{handle:"F",text:"CAD",layer:"L",bounds:{min_x:1,min_y:2,max_x:3,max_y:4},sheet_index:0}]});
 if(method==="snap")return send({hit:{x:5,y:1,kind:"endpoint",distance:1}});
 if(method==="render"){
  writeFileSync(out,Buffer.from("89504e470d0a1a0a","hex"));
  return send({out_path:out,width:400,height:300,theme:"light",bytes:8});
 }
 const pdf=method==="export_pdf";
 const value=Buffer.from(pdf?"%PDF-sample":"table");
 writeFileSync(out,value);
 const mode=req.mode??flag("--mode");
 const big=mode==="all";
 const bytes=big?12582913:value.length;
 if(big)truncateSync(out,bytes);
 if(mode==="sheets")return send({ok:false,code:"INVALID_ARGUMENT",message:"no sheets"});
 const inline=req.inline_base64?value.toString("base64"):undefined;
 send(pdf?{bytes,mode,color:req.color??flag("--color"),pages:1,raster_images:0,pdf_base64:inline}:{bytes,format:req.format??flag("--format"),record_count:1,totals:{P:{length:5,area:0,count:1}},file_base64:inline});
}
if(cmd==="version")send({version:"1.0.1",serve:process.env.RESIDENT==="yes"});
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

describe("interactive host RPC", () => {
  for (const serve of [true, false]) {
    it(`shares drawing options, validates exports and removes temporary files (serve=${serve})`, async () => {
      const { home, plugin, log } = setup(serve);
      const { rpc } = plugin;
      const source = { path: "/tmp/图 A.dwg", layout: "Model" };
      const view = { ...source, marks, dimLayers: ["D"], hideLayers: ["H"] };
      try {
        const preview = await rpc.previewDrawing({
          ...view,
          highlightHandle: "FF",
          includeMetadata: false,
        });
        expect(preview).toMatchObject({
          marks,
          dimmedLayers: ["D"],
          hiddenLayers: ["H"],
          snapSupported: serve,
        });
        const found = await rpc.searchDrawing({ ...source, query: "CAD" });
        expect(found).toMatchObject({
          query: "CAD",
          totalMatches: 1,
          matches: [{ handle: "F", sheetIndex: 0 }],
        });
        const snap = await rpc.snapDrawing({
          ...source,
          x: 4,
          y: 1,
          tolerance: 2,
          hideLayers: ["H"],
        });
        expect(snap).toEqual(
          serve
            ? {
                hit: { x: 5, y: 1, kind: "endpoint", distance: 1 },
                elapsedMs: 1,
              }
            : { hit: null, elapsedMs: 0 },
        );
        const pdf = await rpc.exportDrawingPdf({
          ...view,
          mode: "view",
          bbox: [0, 0, 12, 14],
        });
        expect(pdf.rasterImages).toBe(0);
        expect(pdf.pdfBase64).toBe(fs.readFileSync(pdf.outPath, "base64"));
        const dir = path.join(home, "exports", "miaotu");
        expect(path.dirname(pdf.outPath)).toBe(dir);
        expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
        const all = await rpc.exportDrawingPdf({ ...view, mode: "all" });
        expect(all.pdfBase64).toBeUndefined();
        await expect(
          rpc.exportDrawingPdf({ ...view, mode: "sheets" }),
        ).rejects.toThrow("no sheets");
        for (const format of ["csv", "xlsx"] as const) {
          const table = await rpc.exportMeasurements({
            path: source.path,
            format,
            records,
          });
          expect(table).toMatchObject({
            format,
            recordCount: 1,
            totals: { P: { length: 5, count: 1, area: 0 } },
          });
          expect(table.fileBase64).toBe(
            fs.readFileSync(table.outPath, "base64"),
          );
          expect(path.dirname(table.outPath)).toBe(dir);
        }
        expect(fs.readdirSync(dir)).toHaveLength(4);
        const calls: {
          cmd: string;
          pid: number;
          temp?: string;
          data?: string;
          args: string[];
        }[] = fs
          .readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const markupCalls = calls.filter(
          (c) => c.data && JSON.parse(c.data)[0].kind === "cloud",
        );
        expect(markupCalls).toHaveLength(4);
        for (const call of markupCalls)
          expect(JSON.parse(call.data!)).toEqual(marks);
        expect(
          calls.filter((c) => c.data && JSON.parse(c.data)[0].category === "P"),
        ).toHaveLength(2);
        if (serve) {
          expect(new Set(calls.map((c) => c.pid)).size).toBe(1);
          expect(calls[0]).toMatchObject({
            req: { handle: "FF", dim_layers: ["D"], hide_layers: ["H"] },
          });
          expect(calls[3]).toMatchObject({
            req: {
              method: "export_pdf",
              bbox: [0, 0, 12, 14],
              inline_base64: true,
            },
          });
        } else {
          expect(calls[0]?.args).toEqual(
            expect.arrayContaining([
              "--handle",
              "FF",
              "--dim-layer",
              "D",
              "--hide-layer",
              "H",
            ]),
          );
          expect(calls[2]?.args).toEqual(
            expect.arrayContaining([
              "--bbox",
              "0,0,12,14",
              "--markup-json",
              "--dim-layer",
              "D",
              "--hide-layer",
              "H",
            ]),
          );
          expect(calls.some((c) => c.cmd === "snap")).toBe(false);
          expect(calls.filter((c) => c.temp)).toHaveLength(6);
          for (const call of calls)
            if (call.temp)
              expect(fs.existsSync(path.dirname(call.temp))).toBe(false);
        }
      } finally {
        await plugin.dispose();
      }
    });
  }
  it("rejects invalid view ranges, caller-controlled destinations and malformed records", () => {
    for (const [method, input] of [
      ["searchDrawing", { path: "x.dwg", query: " " }],
      ["snapDrawing", { path: "x.dwg", x: 1, y: 1, tolerance: 0 }],
      ["exportDrawingPdf", { path: "x.dwg", mode: "view", bbox: [1, 2, 1, 3] }],
      ["exportDrawingPdf", { path: "x.dwg", mode: "all", out: "x.pdf" }],
      ["exportMeasurements", { records: [{}], format: "csv" }],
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

import { MOCK_CLI_SCRIPT } from "./mock-cli.ts";

export const MOCK_SERVE = MOCK_CLI_SCRIPT.replace(
  "main();",
  `
const { appendFileSync, existsSync } = await import("node:fs");
const log = process.env.MOCK_LOG;
const record = (entry) => appendFileSync(log, JSON.stringify({ ...entry, pid: process.pid }) + "\\n");
const reply = (value) => process.stdout.write(JSON.stringify({ok:true,schema_version:1,elapsed_ms:4,...value}) + "\\n");
const cmd = process.argv[2];
record({cmd});
if (cmd === "version") {
  reply({version:"1.0.1",serve:true});
} else if (cmd === "serve") {
  const {createInterface} = await import("node:readline");
  for await (const line of createInterface({input:process.stdin})) {
    const req = JSON.parse(line);
    record(req);
    if (req.method === "open") {
      reply({
        inspect:{units:"mm",entity_count:33,layer_count:1},
        sheets:{sheets:[]},layers:{layers:[{name:"WALL",visible:true,entity_count:12}]},
      });
      continue;
    }
    if (req.file.endsWith("crash.dwg") && !existsSync(log + ".crashed")) {
      writeFileSync(log + ".crashed", "");
      process.exit(7);
    }
    if (req.file.endsWith("slow.dwg")) await new Promise(resolve => setTimeout(resolve, 300));
    const data = process.env.MOCK_PREVIEW_DATA;
    if (req.out) writeFileSync(req.out, Buffer.from(data,"base64"));
    reply({
      width:req.width,height:req.height,theme:req.theme,
      viewport_bounds:{min_x:0,min_y:0,max_x:20,max_y:10},
      png_base64:req.inline_base64 ? data : undefined,
      bytes:16,entity_count:33,segment_count:99,
    });
  }
} else if (process.argv.includes("/tmp/hang.dwg")) {
  process.on("SIGTERM", () => { record({cmd:"terminated"}); process.exit(0); });
  record({cmd:"started"});
  setTimeout(() => {},30000);
} else {
  main();
}
`,
);

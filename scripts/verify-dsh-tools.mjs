import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

async function invokeLiveTool(toolsSvc, name, args) {
  const signal = new AbortController().signal;
  const settled = await toolsSvc.execute({
    calls: [
      {
        id: `verify-${name}-${Date.now()}`,
        name,
        arguments: JSON.stringify(args),
      },
    ],
    signal,
  });
  assert.equal(settled.results.length, 1, `Expected 1 outcome for ${name}`);
  const entry = settled.results[0].result;
  assert.equal(
    entry.isError,
    false,
    `Live DSH ToolExecutionPipeline failed on ${name}: ${JSON.stringify(entry.content)}`,
  );
  return entry;
}

export async function verifyLiveToolsPipeline(
  toolsSvc,
  tempHome,
  expectedTools,
  testDwg,
) {
  await invokeLiveTool(toolsSvc, "cad_viewer", {});
  const smokeXlsx = path.join(tempHome, "smoke-bom.xlsx");
  await invokeLiveTool(toolsSvc, "cad_export", {
    kind: "table",
    out: smokeXlsx,
    records: [
      { category: "导线夹", item: "Φ22 固定孔", count: 15, length_mm: 1036.05 },
    ],
  });
  assert.ok(fs.existsSync(smokeXlsx), "Expected smoke XLSX written to disk");

  if (!testDwg) {
    return { pipelineVerifiedTools: 2 };
  }

  const inspectTool = toolsSvc.get("cad_inspect");
  assert.ok(inspectTool, "Expected cad_inspect in live ctx.tools");
  const cwdResolved = await inspectTool.execute(
    { file: path.basename(testDwg) },
    {
      agent: {
        session: {
          id: "live-cwd-verify",
          header: { cwd: path.dirname(testDwg) },
        },
      },
    },
  );
  assert.equal(path.resolve(cwdResolved.file), path.resolve(testDwg));

  const executed = new Set();
  const run = async (name, args) => {
    const res = await invokeLiveTool(toolsSvc, name, args);
    executed.add(name);
    return res;
  };

  await run("cad_viewer", {});
  await run("cad_viewer", {
    file: testDwg,
    theme: "light",
    marks: [
      { kind: "cloud", a: [0, 0], b: [200, 150] },
      { kind: "text", a: [10, 160], text: "Live Viewer Markup" },
    ],
  });
  await run("cad_viewer", { clearMarks: true });
  const inspectEntry = await run("cad_inspect", {});

  await run("cad_query", { select: "sheets" });
  await run("cad_query", { select: "layers", onlyVisible: true });
  await run("cad_query", {
    select: "texts",
    query: ".{2,}",
    regex: true,
    limit: 10,
  });
  await run("cad_query", { select: "blocks", includeInstances: true });
  await run("cad_query", { select: "entities", limit: 10 });

  await run("cad_annotate", {
    action: "add",
    marks: [{ kind: "cloud", a: [0, 0], b: [180, 120] }],
  });

  const diffPng = path.join(tempHome, "live-diff.png");
  await run("cad_audit", {
    baseFile: testDwg,
    revisedFile: testDwg,
    alignSheets: true,
    renderOut: diffPng,
    focusDiff: true,
  });
  assert.ok(fs.existsSync(diffPng), "Expected live diff overlay PNG on disk");

  await run("cad_export", {
    kind: "render",
    theme: "dark",
    marks: [
      { kind: "cloud", a: [0, 0], b: [200, 150] },
      { kind: "arrow", a: [260, 210], b: [200, 150] },
      { kind: "text", a: [270, 220], text: "Live QA" },
    ],
  });

  const livePdf = path.join(tempHome, "live-markup.pdf");
  await run("cad_export", {
    kind: "pdf",
    out: livePdf,
    mode: "all",
    color: "paper",
    marks: [{ kind: "cloud", a: [0, 0], b: [300, 200] }],
  });
  assert.ok(fs.existsSync(livePdf), "Expected live markup PDF on disk");

  const liveTable = path.join(tempHome, "live-table.xlsx");
  await run("cad_export", {
    kind: "table",
    out: liveTable,
    records: [
      { category: "管线", label: "DN50", count: 12, total_length: 142.5 },
    ],
  });
  assert.ok(fs.existsSync(liveTable), "Expected live table XLSX on disk");

  await run("cad_export", {
    kind: "batch",
    targets: [testDwg],
    batchAction: "inspect",
  });

  for (const name of expectedTools) {
    assert.ok(
      executed.has(name),
      `Expected ${name} to be verified through live toolsSvc.execute()`,
    );
  }

  return {
    pipelineVerifiedTools: executed.size,
    inspectedSummary: inspectEntry.content?.[0]?.text ?? null,
  };
}

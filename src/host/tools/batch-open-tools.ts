import type { CliBatchResult } from "../../shared/cli-types.ts";
import type {
  DshPluginContext,
  DshToolDefinition,
  DshToolExecuteContext,
  OpenDesktopResult,
  PluginSettingsState,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { DesktopAppManager } from "../desktop-app.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import { readCtxService } from "../../shared/types.ts";
import {
  resolveDesktopTargetPath,
  resolvePathWithCwd,
} from "../session-cwd.ts";
import {
  BatchOutputSchema,
  OpenDesktopOutputSchema,
} from "./output-schemas-deliver.ts";
import {
  buildPresentationMeta,
  makeTextBlock,
  shortFileName,
} from "./presentation.ts";
import {
  renderBatchOutput,
  renderOpenDesktopOutput,
} from "./render-output-deliver.ts";
import {
  BatchInputZod,
  BatchParamsSchema,
  OpenInputZod,
  OpenParamsSchema,
} from "./schemas-deliver.ts";
import { parseToolInput, resolveDrawingFileInput } from "./schemas-read.ts";

export interface BatchOpenToolsDeps {
  ctx?: DshPluginContext;
  cliRunner: CliRunner;
  desktopAppManager: DesktopAppManager;
  getSettings: () => PluginSettingsState;
  resolveActiveFile?: (exec?: DshToolExecuteContext) => string | null;
  resolveSessionCwd?: SessionCwdResolver;
}

interface BackgroundBatchResult {
  ok: true;
  mode: "background";
  jobId: string;
  action: "inspect" | "search" | "sheets" | "export-pdf";
  targets: string[];
}

type BatchToolOutput =
  | BackgroundBatchResult
  | (CliBatchResult & { mode: "foreground" });

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error && reason.name === "AbortError") {
    return reason;
  }
  const err = new Error(
    typeof reason === "string" && reason.length > 0
      ? reason
      : "Operation aborted",
  );
  err.name = "AbortError";
  return err;
}

function isBackgroundBatchResult(
  value: unknown,
): value is BackgroundBatchResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "mode" in value &&
    value.mode === "background" &&
    "jobId" in value
  );
}

export function createBatchOpenTools(
  deps: BatchOpenToolsDeps,
): DshToolDefinition[] {
  const {
    ctx,
    cliRunner,
    desktopAppManager,
    getSettings,
    resolveActiveFile,
    resolveSessionCwd,
  } = deps;

  const batchTool: DshToolDefinition = {
    name: "cad_batch",
    description:
      "Batch-process directories or multiple DWG/DXF CAD drawings read-only (inspect, search, sheets, or export-pdf) with per-file error isolation and optional DSH background job tracking.",
    parameters: BatchParamsSchema,
    output: {
      schema: BatchOutputSchema,
      render(_args, value) {
        if (isBackgroundBatchResult(value)) {
          return makeTextBlock(
            `Started background CAD batch job ${value.jobId} (${value.action} on ${value.targets.length} target(s)). Use job_output to read results.`,
          );
        }
        return renderBatchOutput(value as CliBatchResult);
      },
      presentationMeta(_args, value) {
        if (isBackgroundBatchResult(value)) {
          return buildPresentationMeta({
            tool: "cad_batch",
            title: `Batch ${value.action}`,
            kpiLine: `Background job ${value.jobId} · ${value.targets.length} targets`,
            details: [
              { label: "Job ID", value: value.jobId },
              { label: "Action", value: value.action },
            ],
          });
        }
        const res = value as CliBatchResult;
        return buildPresentationMeta({
          tool: "cad_batch",
          title: `Batch ${res.action}`,
          kpiLine: `${res.succeeded}/${res.total_files} ok · ${res.failed} failed`,
          elapsedMs: res.elapsed_ms,
          details: [
            { label: "Action", value: res.action },
            { label: "Succeeded", value: String(res.succeeded) },
            { label: "Failed", value: String(res.failed) },
          ],
        });
      },
    },
    async execute(rawInput, exec): Promise<BatchToolOutput> {
      const input = parseToolInput(BatchInputZod, rawInput);
      if (exec?.signal?.aborted) {
        throw createAbortError(exec.signal.reason);
      }

      const sessionCwd = await resolveSessionCwd?.(exec);
      const resolvedTargets = input.targets.map((target) =>
        resolvePathWithCwd(target, sessionCwd),
      );
      const resolvedOutDir = input.outDir
        ? resolvePathWithCwd(input.outDir, sessionCwd)
        : undefined;
      const settings = getSettings();
      const args = ["batch", ...resolvedTargets, "--action", input.action];
      if (input.query) args.push("--query", input.query);
      if (input.regex) args.push("--regex");
      if (resolvedOutDir) args.push("--out-dir", resolvedOutDir);
      if (input.action === "export-pdf") {
        args.push("--color", input.color ?? settings.defaultPdfColor);
        if (input.mode) args.push("--mode", input.mode);
      }
      if (input.maxFiles !== undefined) {
        args.push("--max-files", String(input.maxFiles));
      }

      const jobsSvc = readCtxService(ctx, "jobs");
      if (input.runInBackground && typeof jobsSvc?.start === "function") {
        const started = jobsSvc.start({
          kind: "cad-batch",
          label: `cad batch ${input.action} (${resolvedTargets.length})`,
          owner: exec?.agent,
          run(handle) {
            const jobController = new AbortController();
            const onHandleAbort = () => jobController.abort();
            if (handle.signal?.aborted) onHandleAbort();
            else
              handle.signal?.addEventListener("abort", onHandleAbort, {
                once: true,
              });
            const done = cliRunner
              .runJson<CliBatchResult>(args, {
                signal: jobController.signal,
                cwd: sessionCwd,
              })
              .then((batchResult) => {
                handle.append?.(`${JSON.stringify(batchResult)}\n`);
              })
              .catch((err) => {
                const msg = err instanceof Error ? err.message : String(err);
                handle.append?.(
                  `${JSON.stringify({ ok: false, error: msg })}\n`,
                );
                throw err;
              })
              .finally(() => {
                handle.signal?.removeEventListener("abort", onHandleAbort);
              });
            return {
              cancel() {
                jobController.abort();
              },
              done,
            };
          },
        });

        return {
          ok: true,
          mode: "background",
          jobId: started.id,
          action: input.action,
          targets: resolvedTargets,
        };
      }

      const result = await cliRunner.runJson<CliBatchResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
      return { ...result, mode: "foreground" };
    },
  };

  const openTool: DshToolDefinition = {
    name: "cad_open_desktop",
    description:
      "Launch a local DWG/DXF drawing in the external desktop CAD companion app (miaotu://open), optionally centered on a layout, sheet, or entity handle (omit 'file' to target the active sidebar drawing). To view or check drawings inside DSH's built-in right sidebar, use cad_viewer instead.",
    parameters: OpenParamsSchema,
    output: {
      schema: OpenDesktopOutputSchema,
      render(_args, value) {
        return renderOpenDesktopOutput(value as OpenDesktopResult);
      },
      presentationMeta(args, value) {
        const input = args as {
          path?: string;
          file?: string;
          layout?: string;
          sheet?: number;
          handle?: string;
        };
        const res = value as OpenDesktopResult & { source_path?: string };
        const sourcePath = res.source_path ?? input.path ?? input.file;
        return buildPresentationMeta({
          tool: "cad_open_desktop",
          title: `Open ${shortFileName(sourcePath ?? "Drawing")}`,
          kpiLine: res.installed
            ? `Launched in Desktop CAD · ${input.handle ? `handle ${input.handle}` : "ready"}`
            : `Desktop CAD app not installed · see ${res.installUrl}`,
          sourcePath,
          layout: input.layout,
          sheet: input.sheet,
          handle: input.handle,
          details: [
            { label: "Installed", value: res.installed ? "Yes" : "No" },
            { label: "Deep Link", value: res.uri },
            ...(!res.installed
              ? [{ label: "Install Guide", value: res.installUrl }]
              : []),
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(OpenInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const explicitTarget = input.file ?? input.path;
      const targetPath = explicitTarget
        ? resolveDesktopTargetPath(explicitTarget, sessionCwd)
        : resolveDrawingFileInput(
            undefined,
            resolveActiveFile,
            exec,
            sessionCwd,
          );
      const res = await desktopAppManager.open({
        path: targetPath,
        layout: input.layout,
        sheet: input.sheet,
        handle: input.handle,
      });
      return { ...res, source_path: targetPath };
    },
  };

  return [batchTool, openTool];
}

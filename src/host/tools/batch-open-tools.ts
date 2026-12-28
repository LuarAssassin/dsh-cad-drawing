import type { CliBatchResult } from "../../shared/cli-types.ts";
import type {
  DshPluginContext,
  DshToolDefinition,
  OpenDesktopResult,
  PluginSettingsState,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { DesktopAppManager } from "../desktop-app.ts";
import { readCtxService } from "../../shared/types.ts";
import {
  buildPresentationMeta,
  makeTextBlock,
  shortFileName,
} from "./presentation.ts";
import {
  BatchInputZod,
  BatchParamsSchema,
  CanonicalObjectOutputSchema,
  OpenInputZod,
  OpenParamsSchema,
} from "./schemas-deliver.ts";
import { parseToolInput } from "./schemas-read.ts";

export interface BatchOpenToolsDeps {
  ctx?: DshPluginContext;
  cliRunner: CliRunner;
  desktopAppManager: DesktopAppManager;
  getSettings: () => PluginSettingsState;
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
  const { ctx, cliRunner, desktopAppManager, getSettings } = deps;

  const batchTool: DshToolDefinition = {
    name: "miaotu_batch",
    description:
      "Process directories or multiple CAD drawings read-only (inspect, search, sheets, or export-pdf) with per-file error isolation and optional DSH background job tracking.",
    parameters: BatchParamsSchema,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(_args, value) {
        if (isBackgroundBatchResult(value)) {
          return makeTextBlock(
            `Started background miaotu batch job ${value.jobId} (${value.action} on ${value.targets.length} target(s)).`,
          );
        }
        const res = value as CliBatchResult;
        return makeTextBlock(
          `Batch ${res.action}: ${res.succeeded}/${res.total_files} succeeded, ${res.failed} failed (${res.elapsed_ms}ms)`,
        );
      },
      presentationMeta(_args, value) {
        if (isBackgroundBatchResult(value)) {
          return buildPresentationMeta({
            tool: "miaotu_batch",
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
          tool: "miaotu_batch",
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

      const settings = getSettings();
      const args = ["batch", ...input.targets, "--action", input.action];
      if (input.query) args.push("--query", input.query);
      if (input.regex) args.push("--regex");
      if (input.outDir) args.push("--out-dir", input.outDir);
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
          kind: "miaotu-batch",
          label: `miaotu batch ${input.action} (${input.targets.length})`,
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
              .runJson<CliBatchResult>(args, { signal: jobController.signal })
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
          targets: input.targets,
        };
      }

      const result = await cliRunner.runJson<CliBatchResult>(args, {
        signal: exec?.signal,
      });
      return { ...result, mode: "foreground" };
    },
  };

  const openTool: DshToolDefinition = {
    name: "miaotu_open",
    description:
      "Open a local drawing directly in the native Miaotu desktop CAD viewer via validated miaotu://open deep link, optionally centering on a layout, sheet, or hex entity handle.",
    parameters: OpenParamsSchema,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(_args, value) {
        const res = value as OpenDesktopResult;
        if (!res.installed) {
          return makeTextBlock(
            `Miaotu desktop app is not installed. Install via ${res.installUrl} (deep link prepared: ${res.uri}).`,
          );
        }
        return makeTextBlock(`${res.message} (${res.uri})`);
      },
      presentationMeta(args, value) {
        const input = args as {
          path?: string;
          layout?: string;
          sheet?: number;
          handle?: string;
        };
        const res = value as OpenDesktopResult;
        return buildPresentationMeta({
          tool: "miaotu_open",
          title: `Open ${shortFileName(input.path ?? "Drawing")}`,
          kpiLine: res.installed
            ? `Launched in Miaotu · ${input.handle ? `handle ${input.handle}` : "ready"}`
            : `Desktop app not installed · see ${res.installUrl}`,
          sourcePath: input.path,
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
    async execute(rawInput) {
      const input = parseToolInput(OpenInputZod, rawInput);
      return desktopAppManager.open(input);
    },
  };

  return [batchTool, openTool];
}

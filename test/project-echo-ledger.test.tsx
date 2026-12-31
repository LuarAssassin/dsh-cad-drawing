import type { DrawingLedger } from "../src/shared/types.ts";
import * as React from "react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { MiaotuSidebarPreview } from "../src/client/index.tsx";
import { createEmptyDrawingLedger } from "../src/shared/types.ts";
import { artifact as baseArtifact, mount } from "./helpers/canvas.tsx";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

vi.mock("@deepseek-ai/dsh-client-ui-primitives/client", async () => {
  const { createPrimitivesMock } = await import("./helpers/client-mocks.ts");
  return createPrimitivesMock();
});

function buildSampleLedger(): DrawingLedger {
  const base = createEmptyDrawingLedger("/tmp/sample.dwg");
  return {
    ...base,
    takeoffItems: [
      {
        id: "tk-1",
        module: "04-混凝土",
        name: "GZ1 构造柱",
        unit: "根",
        quantity: 24,
        formula: "count(handles=24)",
        sourceHandles: ["3F9A"],
        verifiedByHuman: false,
      },
    ],
    auditIssues: [
      {
        id: "au-1",
        severity: "error",
        kind: "假尺寸预警",
        summary: "尺寸篡改：文字 3600 ≠ 实测 3420",
        handles: ["3F9A"],
        bbox: [20, 30, 80, 70],
        status: "open",
      },
    ],
  };
}

describe("project ECHO v2.0 P3 ledgers and diff restore capsule", () => {
  it("supports takeoff/audit ledgers (Ice-Cobalt spotlight, zero mint-green, human verify/ruling, count & scale calibration) and DiffRestoreBar 2.5s restore", async () => {
    const api = createMockApi(createMockSnapshot(false));
    let currentLedger = buildSampleLedger();
    const baseOpen = api.openDrawingSession;
    vi.mocked(api.openDrawingSession).mockImplementation(async (inp) => {
      const desc = await baseOpen(inp);
      return {
        ...desc,
        hasOriginalBackup: true,
        originalBackupPath: "/tmp/.dsh-cad/backups/orig.dwg",
        ledger: currentLedger,
      };
    });
    vi.mocked(api.mutateLedger).mockImplementation(async (inp) => {
      if (inp.verifyTakeoffItem) {
        currentLedger = {
          ...currentLedger,
          takeoffItems: currentLedger.takeoffItems.map((it) =>
            it.id === inp.verifyTakeoffItem!.id
              ? { ...it, verifiedByHuman: inp.verifyTakeoffItem!.verified }
              : it,
          ),
        };
      }
      if (inp.updateAuditIssue) {
        currentLedger = {
          ...currentLedger,
          auditIssues: currentLedger.auditIssues.map((it) =>
            it.id === inp.updateAuditIssue!.id
              ? { ...it, status: inp.updateAuditIssue!.status }
              : it,
          ),
        };
      }
      return {
        ledger: currentLedger,
        workspaceStoreDir: "/tmp/.dsh-cad",
        indexPath: "/tmp/.dsh-cad/INDEX.md",
        bridgeRevision: 1,
      };
    });

    const view = mount(
      <MiaotuSidebarPreview
        api={api}
        locale="en"
        artifact={{
          ...baseArtifact,
          units: "mm",
          snapSupported: false,
          hasOriginalBackup: true,
          originalBackupPath: "/tmp/.dsh-cad/backups/orig.dwg",
          marks: [{ kind: "cloud", a: [10, 20], b: [60, 80] }],
          ledger: currentLedger,
        }}
      />,
    );
    view.wheel(0);

    expect(
      view.container.querySelector('[data-testid="miaotu-pip-measure"]')
        ?.textContent,
    ).toBe("1");
    expect(
      view.container.querySelector('[data-testid="miaotu-pip-markup"]')
        ?.textContent,
    ).toBe("1");
    expect(
      view.container.querySelector('[data-testid="miaotu-diff-restore-bar"]'),
    ).toBeTruthy();

    await act(async () => view.button("Measure").click());
    await act(async () => {
      view.container
        .querySelector<HTMLElement>('[data-testid="miaotu-takeoff-row-tk-1"]')!
        .click();
    });
    await vi.waitFor(() =>
      expect(
        view.canvas.querySelector('[data-testid="miaotu-spotlight-entity"]'),
      ).toBeTruthy(),
    );
    expect(view.container.textContent).toContain("count(handles=24)");

    await act(async () => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-takeoff-verify-tk-1"]',
        )!
        .click();
    });
    expect(api.mutateLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        author: "human",
        verifyTakeoffItem: { id: "tk-1", verified: true },
      }),
    );
    const spotlightRect = view.canvas.querySelector<SVGRectElement>(
      '[data-testid="miaotu-spotlight-entity"]',
    )!;
    expect(spotlightRect.getAttribute("stroke")).toBe("#38BDF8");
    expect(spotlightRect.getAttribute("stroke")).not.toMatch(
      /#10B981|#059669/i,
    );

    view.pointer("pointerdown", 10, 20);
    view.pointer("pointerup", 10, 20);
    view.pointer("pointerdown", 13, 24);
    view.pointer("pointerup", 13, 24);
    act(() => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-scale-calibrate-btn"]',
        )!
        .click();
    });
    const calInput = view.container.querySelector<HTMLInputElement>(
      '[data-testid="miaotu-calibrate-input"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(calInput, "10");
      calInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-calibrate-apply"]',
        )!
        .click();
    });
    expect(
      view.container
        .querySelector('[data-testid="miaotu-measure-reading"]')
        ?.getAttribute("data-value"),
    ).toBe("10");

    await act(async () => view.button("Count").click());
    view.pointer("pointerdown", 30, 40);
    view.pointer("pointerup", 30, 40);
    view.pointer("pointerdown", 50, 60);
    view.pointer("pointerup", 50, 60);
    await act(async () => view.button("Add to list").click());
    expect(
      view.canvas.querySelector('[data-testid="miaotu-committed-measurement"]'),
    ).toBeTruthy();

    await act(async () => {
      view.container
        .querySelector<HTMLButtonElement>('[data-testid="miaotu-export-xlsx"]')!
        .click();
    });
    expect(api.exportFromViewer).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "table",
        format: "xlsx",
        includeTakeoff: true,
      }),
    );

    await act(async () => view.button("Markup").click());
    await act(async () => {
      view.container
        .querySelector<HTMLElement>('[data-testid="miaotu-audit-row-au-1"]')!
        .click();
    });
    expect(
      view.canvas.querySelector('[data-testid="miaotu-audit-badge"]'),
    ).toBeTruthy();
    await act(async () => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-audit-confirm-au-1"]',
        )!
        .click();
    });
    expect(api.mutateLedger).toHaveBeenCalledWith(
      expect.objectContaining({
        updateAuditIssue: { id: "au-1", status: "confirmed" },
      }),
    );

    await act(async () => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-mark-remove-0"]',
        )!
        .click();
    });
    expect(view.canvas.querySelectorAll("[data-mark]")).toHaveLength(0);

    await act(async () => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-diff-mode-overlay"]',
        )!
        .click();
    });
    expect(api.viewerQuery).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "diffBackup" }),
    );

    const restoreBtn = view.container.querySelector<HTMLButtonElement>(
      '[data-testid="miaotu-restore-backup-btn"]',
    )!;
    act(() => restoreBtn.click());
    expect(restoreBtn.getAttribute("data-confirm-armed")).toBe("true");
    expect(api.viewerQuery).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: "restoreBackup" }),
    );
    await act(async () => restoreBtn.click());
    expect(api.viewerQuery).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "restoreBackup" }),
    );
  });
});

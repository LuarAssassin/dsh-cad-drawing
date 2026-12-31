import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MiaotuSettingsPage } from "../src/client/index.tsx";
import { MIAOTU_INSTALL_URL } from "../src/shared/types.ts";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

vi.mock("@deepseek-ai/dsh-client-ui-primitives/client", async () => {
  const { createPrimitivesMock } = await import("./helpers/client-mocks.ts");
  return createPrimitivesMock();
});

const cleanups: Array<() => void> = [];

function mountElement(element: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  act(() => {
    root.render(element);
  });
  return host;
}

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

describe("dsh-miaotu settings UI", () => {
  it("keeps primary preferences upfront and moves technical metadata to info popovers and advanced toggle", async () => {
    const snap = createMockSnapshot(false);
    const api = createMockApi(snap);
    const host = mountElement(
      React.createElement(MiaotuSettingsPage, {
        api,
        locale: "zh",
        initialSnapshot: snap,
      }),
    );

    expect(host.textContent).not.toContain("离线");
    expect(host.textContent).not.toContain("SHA-256");
    expect(host.textContent).toContain("看图与导出");
    expect(host.textContent).toContain("/Library/Fonts/CAD");
    expect(
      host.querySelector('[data-testid="miaotu-engine-metrics"]'),
    ).toBeNull();
    expect(
      host.querySelector('[data-testid="miaotu-custom-path-input"]'),
    ).toBeNull();
    expect(
      host.querySelector('[data-testid="miaotu-download-btn"]'),
    ).toBeNull();

    act(() => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-engine-info-btn"]',
        )!
        .click();
    });
    const engineMetrics = host.querySelector(
      '[data-testid="miaotu-engine-metrics"]',
    );
    expect(engineMetrics?.textContent).toContain("SHA-256");
    expect(engineMetrics?.textContent).toContain(snap.binary.version);

    act(() => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-desktop-info-btn"]',
        )!
        .click();
    });
    expect(
      host.querySelector('[data-testid="miaotu-desktop-info-panel"]')
        ?.textContent,
    ).toContain(MIAOTU_INSTALL_URL);

    act(() => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-engine-advanced-btn"]',
        )!
        .click();
    });
    expect(
      host.querySelector('[data-testid="miaotu-custom-path-input"]'),
    ).not.toBeNull();

    const idleHost = mountElement(
      React.createElement(MiaotuSettingsPage, {
        api,
        locale: "zh",
        initialSnapshot: {
          ...snap,
          binary: { ...snap.binary, state: "idle" as const },
        },
      }),
    );
    expect(
      idleHost.querySelector('[data-testid="miaotu-download-btn"]'),
    ).not.toBeNull();

    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-pdf-color-mono"]',
        )!
        .click();
    });
    expect(api.updatePluginSettings).toHaveBeenCalledWith({
      defaultPdfColor: "mono",
    });

    await act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-remove-font-/Library/Fonts/CAD"]',
        )!
        .click();
    });
    expect(api.updatePluginSettings).toHaveBeenCalledWith({
      removeFontDir: "/Library/Fonts/CAD",
    });
  });
});

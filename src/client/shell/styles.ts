import * as React from "react";

export const MONO_FONT =
  "var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)";

export const COBALT_ACCENT = "var(--miaotu-cobalt, #2563EB)";

export const AMBER_BG = "var(--miaotu-amber-bg, rgba(217, 119, 6, 0.12))";
export const AMBER_BORDER =
  "var(--miaotu-amber-border, rgba(217, 119, 6, 0.35))";
export const AMBER_TEXT = "var(--miaotu-amber-text, #B45309)";

export const sharedStyles = {
  root: {
    display: "flex",
    flexDirection: "column" as const,
    gap: "0",
    minWidth: 0,
    maxWidth: "100%",
    boxSizing: "border-box" as const,
    overflowWrap: "anywhere" as const,
    color: "var(--dsw-alias-label-primary, #111827)",
    fontSize: "13px",
    lineHeight: 1.5,
  },
  modulePanel: {
    background:
      "var(--dsw-alias-bg-module-platform, rgba(148, 163, 184, 0.12))",
    border: "1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.28))",
  },
  section: {
    display: "flex",
    flexDirection: "column" as const,
    gap: "10px",
    padding: "14px 0",
    minWidth: 0,
  },
  sectionDivider: {
    borderTop:
      "0.5px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.28))",
  },
  sectionHeading: {
    fontSize: "12px",
    fontWeight: 600,
    letterSpacing: "0.02em",
    color: "var(--dsw-alias-label-secondary, #475569)",
    margin: 0,
  },
  inputColumn: {
    display: "grid",
    gridTemplateColumns: "minmax(0,1fr)",
    flex: "1 1 200px",
    minWidth: 0,
  },
  rowBetween: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    flexWrap: "wrap" as const,
    minWidth: 0,
  },
  rowInline: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap" as const,
    minWidth: 0,
  },
  muted: {
    fontSize: "12px",
    color: "var(--dsw-alias-label-secondary, #64748B)",
    margin: 0,
  },
  monoValue: {
    fontFamily: MONO_FONT,
    fontVariantNumeric: "tabular-nums" as const,
    fontSize: "12px",
    color: "var(--dsw-alias-label-primary, #111827)",
    overflowWrap: "anywhere" as const,
  },
  codePill: {
    fontFamily: MONO_FONT,
    fontVariantNumeric: "tabular-nums" as const,
    fontSize: "11.5px",
    padding: "2px 6px",
    borderRadius: "5px",
    background:
      "var(--dsw-alias-bg-module-platform, rgba(148, 163, 184, 0.14))",
    color: "var(--dsw-alias-label-primary, #111827)",
    maxWidth: "100%",
    overflowWrap: "anywhere" as const,
  },
  warningBar: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "6px 10px",
    borderRadius: "7px",
    background: AMBER_BG,
    border: `1px solid ${AMBER_BORDER}`,
    color: AMBER_TEXT,
    fontSize: "12px",
    fontWeight: 500,
    lineHeight: 1.4,
    minWidth: 0,
  },
  progressTrack: {
    width: "100%",
    height: "5px",
    borderRadius: "999px",
    background:
      "var(--dsw-alias-bg-module-platform, rgba(148, 163, 184, 0.22))",
    overflow: "hidden" as const,
  },
  progressFill: {
    height: "100%",
    borderRadius: "999px",
    background: COBALT_ACCENT,
    transition: "width 140ms ease",
  },
};

export function MiaotuMark({
  size = 18,
}: {
  size?: number;
}): React.ReactElement {
  return React.createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      "aria-hidden": "true",
      style: { flexShrink: 0 },
    },
    React.createElement("rect", {
      x: 1.5,
      y: 1.5,
      width: 21,
      height: 21,
      rx: 5.5,
      fill: "#2563EB",
    }),
    React.createElement("rect", {
      x: 5.5,
      y: 6,
      width: 13,
      height: 12,
      rx: 1.5,
      stroke: "#FFFFFF",
      strokeWidth: 1.7,
    }),
    React.createElement("path", {
      d: "M5.5 14H13.5V18M12 6V11M9 9.5H15",
      stroke: "#FFFFFF",
      strokeWidth: 1.4,
      strokeLinecap: "round",
    }),
  );
}

export function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.writeText === "function"
  ) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  return Promise.resolve(false);
}

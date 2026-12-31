import * as React from "react";

export const MONO_FONT =
  'var(--dsw-font-mono, ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace)';

export const BUSINESS_ACCENT =
  "var(--dsw-alias-state-business-primary, rgb(65, 118, 230))";
export const BUSINESS_SOFT =
  "var(--dsw-alias-state-business-tertiary, rgba(122, 170, 255, 0.16))";
export const WARN_BG =
  "var(--dsw-alias-state-warn-tertiary, rgba(245, 158, 11, 0.14))";
export const WARN_TEXT =
  "var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary, rgb(221, 134, 41)))";
export const ERROR_ACCENT =
  "var(--dsw-alias-state-error-primary, rgb(242, 90, 90))";
export const ELEVATION_PANEL =
  "var(--dsw-elevation-panel, 0 0 0 0.5px var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12)), 0 8px 24px rgba(0, 0, 0, 0.14))";
export const ELEVATION_PROMINENT =
  "var(--dsw-elevation-prominent, 0 0 0 0.5px var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12)), 0 10px 28px rgba(0, 0, 0, 0.22))";

export const sharedStyles = {
  root: {
    display: "flex",
    flexDirection: "column" as const,
    gap: "0",
    minWidth: 0,
    maxWidth: "100%",
    boxSizing: "border-box" as const,
    overflowWrap: "anywhere" as const,
    color: "var(--dsw-alias-label-primary, rgb(15, 17, 21))",
    fontSize: "13px",
    lineHeight: 1.5,
  },
  modulePanel: {
    background:
      "var(--dsw-alias-bg-module-platform, rgba(148, 163, 184, 0.12))",
    border: "0.5px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.22))",
  },
  tonalCard: {
    background: "var(--dsw-alias-card-fill, rgba(148, 163, 184, 0.06))",
    border: "0.5px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.22))",
    borderRadius: "10px",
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
      "0.5px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.22))",
  },
  sectionHeading: {
    fontSize: "12px",
    fontWeight: 600,
    letterSpacing: "0.02em",
    color: "var(--dsw-alias-label-secondary, rgb(97, 102, 107))",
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
    color: "var(--dsw-alias-label-secondary, rgb(97, 102, 107))",
    margin: 0,
  },
  tertiary: {
    fontSize: "11.5px",
    color: "var(--dsw-alias-label-tertiary, rgb(129, 133, 140))",
    margin: 0,
  },
  monoValue: {
    fontFamily: MONO_FONT,
    fontVariantNumeric: "tabular-nums" as const,
    fontSize: "12px",
    color: "var(--dsw-alias-label-primary, rgb(15, 17, 21))",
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
    color: "var(--dsw-alias-label-primary, rgb(15, 17, 21))",
    maxWidth: "100%",
    overflowWrap: "anywhere" as const,
  },
  warningBar: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "5px 9px",
    borderRadius: "6px",
    background: WARN_BG,
    color: WARN_TEXT,
    fontSize: "11.5px",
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
    background: BUSINESS_ACCENT,
    transition: "width 140ms ease",
  },
};

export function EchoMark({
  size = 16,
  tone = "mono",
}: {
  size?: number;
  tone?: "mono" | "artwork";
}): React.ReactElement {
  if (tone === "artwork") {
    return React.createElement(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 36 36",
        fill: "none",
        "aria-hidden": "true",
        "data-echo-mark": "artwork",
        style: { flexShrink: 0 },
      },
      React.createElement("path", {
        d: "M7 10.5V29H25.5",
        stroke: "var(--dsw-alias-label-primary, currentColor)",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
      React.createElement("path", {
        d: "M7 20.5H15.5V29",
        stroke: "var(--dsw-alias-label-secondary, currentColor)",
        strokeWidth: 1.7,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
      React.createElement("path", {
        d: "M17.5 12A6.5 6.5 0 0 1 24 18.5",
        stroke: "#539CFA",
        strokeWidth: 2.2,
        strokeLinecap: "round",
      }),
      React.createElement("path", {
        d: "M18.5 6.5A12.5 12.5 0 0 1 30 18",
        stroke: "#539CFA",
        strokeOpacity: 0.52,
        strokeWidth: 2,
        strokeLinecap: "round",
      }),
      React.createElement("circle", {
        cx: 15.5,
        cy: 20.5,
        r: 2,
        fill: "#539CFA",
      }),
    );
  }
  return React.createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: size <= 14 ? 2 : 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      "data-echo-mark": "mono",
      style: { flexShrink: 0 },
    },
    React.createElement("path", {
      d: size <= 14 ? "M4 7v13h13" : "M4 7v13h13M4 14h6v6",
    }),
    React.createElement("path", {
      d: "M12.5 7.5a4.5 4.5 0 0 1 4 4M13.5 3.8a8.5 8.5 0 0 1 6.7 6.7",
    }),
  );
}

export function EchoGuideIcon(): React.ReactElement {
  return React.createElement(EchoMark, { size: 36, tone: "artwork" });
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

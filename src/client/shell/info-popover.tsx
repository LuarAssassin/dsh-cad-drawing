import * as React from "react";
import { sharedStyles } from "./styles.ts";

export interface InfoRow {
  label: string;
  value: string;
  mono?: boolean;
}

export interface InfoPopoverProps {
  label: string;
  rows: readonly InfoRow[];
  placement?: "top" | "bottom";
  align?: "start" | "center" | "end";
  buttonTestId?: string;
  panelTestId?: string;
  footer?: React.ReactNode;
}

function InfoCircleIcon(): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9.25" />
      <path d="M12 11v5.2" />
      <circle cx="12" cy="7.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function InfoPopover({
  label,
  rows,
  placement = "bottom",
  align = "start",
  buttonTestId,
  panelTestId,
  footer,
}: InfoPopoverProps): React.ReactElement | null {
  const rootRef = React.useRef<HTMLSpanElement>(null);
  const [hovered, setHovered] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  const open = hovered || pinned;

  React.useEffect(() => {
    if (!pinned) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setPinned(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pinned]);

  if (rows.length === 0 && !footer) return null;

  const panelPos: React.CSSProperties =
    placement === "top"
      ? { bottom: "100%", paddingBottom: "6px" }
      : { top: "100%", paddingTop: "6px" };
  const horizPos: React.CSSProperties =
    align === "end"
      ? { right: 0 }
      : align === "center"
        ? { left: "50%", transform: "translateX(-50%)" }
        : { left: 0 };

  return (
    <span
      ref={rootRef}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        flexShrink: 0,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        title={label}
        data-testid={buttonTestId}
        onClick={() => setPinned((prev) => !prev)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "36px",
          height: "36px",
          minWidth: "36px",
          minHeight: "36px",
          marginInline: "-6px",
          padding: 0,
          border: 0,
          borderRadius: "8px",
          cursor: "pointer",
          background: open
            ? "var(--dsw-alias-bg-module-platform, rgba(148, 163, 184, 0.18))"
            : "transparent",
          color: open
            ? "var(--miaotu-cobalt, #2563EB)"
            : "var(--dsw-alias-label-secondary, #64748B)",
        }}
      >
        <InfoCircleIcon />
      </button>
      {open ? (
        <div
          style={{
            position: "absolute",
            zIndex: 30,
            width: "max-content",
            maxWidth: "min(276px, calc(100vw - 32px))",
            ...panelPos,
            ...horizPos,
          }}
        >
          <div
            role="dialog"
            aria-label={label}
            data-testid={panelTestId}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              padding: "10px 12px",
              borderRadius: "10px",
              background:
                "var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-surface, #FFFFFF))",
              border:
                "1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.32))",
              boxShadow:
                "0 8px 24px rgba(15, 23, 42, 0.14), 0 1px 3px rgba(15, 23, 42, 0.08)",
              color: "var(--dsw-alias-label-primary, #111827)",
              textAlign: "left",
            }}
          >
            {rows.map((row) => (
              <div
                key={row.label}
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: "12px",
                  minWidth: 0,
                }}
              >
                <span style={{ ...sharedStyles.muted, flexShrink: 0 }}>
                  {row.label}
                </span>
                <span
                  style={{
                    ...(row.mono ? sharedStyles.monoValue : {}),
                    fontSize: "12px",
                    textAlign: "right",
                    overflowWrap: "anywhere",
                  }}
                >
                  {row.value}
                </span>
              </div>
            ))}
            {footer ? (
              <div
                style={{
                  paddingTop: rows.length > 0 ? "6px" : 0,
                  borderTop:
                    rows.length > 0
                      ? "0.5px solid var(--dsw-alias-border-l3, rgba(148, 163, 184, 0.22))"
                      : undefined,
                }}
              >
                {footer}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </span>
  );
}

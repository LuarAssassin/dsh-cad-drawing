import * as Primitives from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { MONO_FONT } from "./styles.ts";

function readPrimitive<K extends keyof typeof Primitives>(
  key: K,
): (typeof Primitives)[K] | undefined {
  if (!Object.hasOwn(Primitives, key)) return undefined;
  return Primitives[key];
}

function isComponent(value: unknown): boolean {
  return (
    typeof value === "function" ||
    (typeof value === "object" && value !== null && "$$typeof" in value)
  );
}

export function DeepDiveShimmer(props: {
  children: React.ReactNode;
  active?: boolean;
  className?: string;
}): React.ReactElement {
  const wrapperStyle: React.CSSProperties = {
    color: "var(--dsw-alias-label-deep-diving, rgb(86, 134, 254))",
    fontWeight: 500,
    display: "inline-flex",
    alignItems: "center",
    minWidth: 0,
    ["--dsw-alias-label-shimmer" as string]:
      "var(--dsw-alias-label-deep-diving-shimmer, rgba(183, 200, 254, 0.85))",
  };
  const HostShimmer = readPrimitive("TextShimmer");
  if (HostShimmer && isComponent(HostShimmer)) {
    return React.createElement(
      "span",
      { className: props.className, style: wrapperStyle },
      React.createElement(
        HostShimmer,
        { active: props.active ?? true },
        props.children,
      ),
    );
  }
  return React.createElement(
    "span",
    {
      className:
        `${props.active !== false ? "mt-deep-shimmer " : ""}${props.className ?? ""}`.trim(),
      style: wrapperStyle,
    },
    props.children,
  );
}

export function UiPathLabel(props: {
  path: string;
  className?: string;
  style?: React.CSSProperties;
}): React.ReactElement {
  const HostPathLabel = readPrimitive("PathLabel");
  if (HostPathLabel && isComponent(HostPathLabel)) {
    return React.createElement(HostPathLabel, props);
  }
  const normalized = props.path.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");
  const dir = idx >= 0 ? normalized.slice(0, idx + 1) : "";
  const base = idx >= 0 ? normalized.slice(idx + 1) : normalized;
  return React.createElement(
    "span",
    {
      title: props.path,
      className: props.className,
      style: {
        display: "inline-flex",
        alignItems: "baseline",
        minWidth: 0,
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
        ...props.style,
      },
    },
    dir
      ? React.createElement(
          "span",
          {
            style: {
              color: "var(--dsw-alias-label-tertiary, rgb(129, 133, 140))",
              overflow: "hidden",
              textOverflow: "ellipsis",
            },
          },
          dir,
        )
      : null,
    React.createElement(
      "span",
      { style: { color: "var(--dsw-alias-label-primary, currentColor)" } },
      base,
    ),
  );
}

export function IceCobaltCheckIcon({
  size = 13,
}: {
  size?: number;
}): React.ReactElement {
  return React.createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 16 16",
      fill: "none",
      "aria-hidden": "true",
      style: { flexShrink: 0 },
    },
    React.createElement("circle", {
      cx: 8,
      cy: 8,
      r: 6.2,
      stroke: "#539CFA",
      strokeWidth: 1.4,
      fill: "rgba(83, 156, 250, 0.16)",
    }),
    React.createElement("path", {
      d: "m5.2 8.1 1.9 1.9 3.8-4",
      stroke: "#38BDF8",
      strokeWidth: 1.6,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    }),
  );
}

export function ActionMorphButton(props: {
  idleLabel: string;
  doneLabel?: string;
  primary?: boolean;
  disabled?: boolean;
  testId?: string;
  className?: string;
  onAction: () => Promise<unknown>;
}): React.ReactElement {
  const [phase, setPhase] = React.useState<"idle" | "running" | "done">("idle");
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = () => {
    if (phase === "running" || props.disabled) return;
    clearTimeout(timerRef.current);
    setPhase("running");
    void props
      .onAction()
      .then(() => {
        if (!mountedRef.current) return;
        setPhase("done");
        timerRef.current = setTimeout(() => {
          if (mountedRef.current) setPhase("idle");
        }, 1600);
      })
      .catch(() => {
        if (mountedRef.current) setPhase("idle");
      });
  };

  const cls = [
    props.primary !== false ? "mt-primary" : "mt-outline-btn",
    phase === "done" ? "mt-btn-morphed" : "",
    props.className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return React.createElement(
    "button",
    {
      type: "button",
      className: cls,
      "data-testid": props.testId,
      "data-morph-state": phase,
      disabled: Boolean(props.disabled || phase === "running"),
      onClick: handleClick,
    },
    phase === "running"
      ? React.createElement("span", {
          className: "mt-spin-ring",
          "aria-hidden": "true",
        })
      : phase === "done"
        ? React.createElement(IceCobaltCheckIcon, { size: 13 })
        : null,
    React.createElement(
      "span",
      null,
      phase === "done" ? (props.doneLabel ?? props.idleLabel) : props.idleLabel,
    ),
  );
}

export function InlineConfirmButton(props: {
  idleLabel: string;
  confirmLabel: string;
  timeoutMs?: number;
  disabled?: boolean;
  dangerOutline?: boolean;
  testId?: string;
  className?: string;
  onConfirm: () => void;
}): React.ReactElement {
  const [armed, setArmed] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  React.useEffect(
    () => () => {
      clearTimeout(timerRef.current);
    },
    [],
  );

  const handleClick = () => {
    if (props.disabled) return;
    if (!armed) {
      setArmed(true);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(setArmed, props.timeoutMs ?? 2500, false);
      return;
    }
    clearTimeout(timerRef.current);
    setArmed(false);
    props.onConfirm();
  };

  const cls = [
    props.dangerOutline ? "mt-outline-btn mt-danger-outline" : "mt-ghost-btn",
    armed ? "mt-btn-confirming" : "",
    props.className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return React.createElement(
    "button",
    {
      type: "button",
      className: cls,
      "data-testid": props.testId,
      "data-confirm-armed": armed ? "true" : "false",
      "aria-label": armed ? props.confirmLabel : props.idleLabel,
      disabled: props.disabled,
      onClick: handleClick,
      style: { fontFamily: armed ? undefined : MONO_FONT },
    },
    armed ? props.confirmLabel : props.idleLabel,
  );
}

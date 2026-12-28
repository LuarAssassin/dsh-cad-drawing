import * as React from "react";

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: "primary" | "ghost" | "outline" | "toolbar";
    size?: "md" | "sm";
    icon?: React.ReactNode;
  }
>(
  (
    { children, icon, variant = "outline", size = "md", style, ...rest },
    ref,
  ) => {
    const isPrimary = variant === "primary";
    const isGhost = variant === "ghost";
    return React.createElement(
      "button",
      {
        ref,
        type: "button",
        style: {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "5px",
          padding: size === "sm" ? "5px 10px" : "7px 14px",
          fontSize: "12px",
          fontWeight: 500,
          borderRadius: "7px",
          cursor: rest.disabled ? "not-allowed" : "pointer",
          opacity: rest.disabled ? 0.5 : 1,
          border: isPrimary
            ? "1px solid #2563EB"
            : isGhost
              ? "1px solid transparent"
              : "1px solid var(--dsw-alias-border-l2)",
          background: isPrimary
            ? "#2563EB"
            : isGhost
              ? "transparent"
              : "var(--dsw-alias-bg-button, transparent)",
          color: isPrimary ? "#FFFFFF" : "var(--dsw-alias-label-primary)",
          ...style,
        },
        ...rest,
      },
      icon,
      children,
    );
  },
);

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ style, ...rest }, ref) =>
  React.createElement("input", {
    ref,
    style: {
      padding: "6px 10px",
      fontSize: "12.5px",
      borderRadius: "7px",
      border: "1px solid var(--dsw-alias-border-l2)",
      background: "var(--dsw-alias-bg-input)",
      color: "var(--dsw-alias-label-primary)",
      outline: "none",
      ...style,
    },
    ...rest,
  }),
);

export function SegmentedControl<Value extends string>(props: {
  id: string;
  value: Value;
  options: readonly Array<{ value: Value; label: string }>[number][];
  onChange: (next: Value) => void;
  label: string;
}): React.ReactElement {
  return React.createElement(
    "div",
    {
      id: props.id,
      role: "radiogroup",
      "aria-label": props.label,
      style: {
        display: "inline-flex",
        gap: "2px",
        padding: "2px",
        borderRadius: "8px",
        background: "var(--dsw-alias-bg-module-platform)",
        border: "1px solid var(--dsw-alias-border-l3)",
      },
    },
    props.options.map((opt) => {
      const selected = props.value === opt.value;
      return React.createElement(
        "button",
        {
          key: opt.value,
          type: "button",
          role: "radio",
          "aria-checked": selected,
          "data-testid": `${props.id}-${opt.value}`,
          onClick: () => props.onChange(opt.value),
          style: {
            padding: "4px 9px",
            fontSize: "12px",
            fontWeight: selected ? 600 : 400,
            borderRadius: "6px",
            border: selected
              ? "1px solid var(--dsw-alias-border-l2)"
              : "1px solid transparent",
            background: selected
              ? "var(--dsw-alias-bg-surface)"
              : "transparent",
            color: selected
              ? "var(--miaotu-cobalt)"
              : "var(--dsw-alias-label-secondary)",
            cursor: "pointer",
          },
        },
        opt.label,
      );
    }),
  );
}

export function Tag(props: {
  tone?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  const isInfo = props.tone === "info";
  const isSuccess = props.tone === "success";
  return React.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        flexShrink: 0,
        whiteSpace: "nowrap",
        padding: "2px 8px",
        borderRadius: "999px",
        fontSize: "11px",
        fontWeight: 600,
        background: isInfo
          ? "var(--miaotu-cobalt-wash)"
          : isSuccess
            ? "rgba(16, 185, 129, 0.14)"
            : "var(--dsw-alias-bg-module-platform)",
        color: isInfo
          ? "var(--miaotu-cobalt)"
          : isSuccess
            ? "#059669"
            : "var(--dsw-alias-label-secondary)",
      },
    },
    props.children,
  );
}

export function StateDot(props: {
  state: string;
  size?: number;
}): React.ReactElement {
  const color =
    props.state === "done"
      ? "#2563EB"
      : props.state === "ongoing"
        ? "#3B82F6"
        : props.state === "warning"
          ? "#D97706"
          : props.state === "error"
            ? "#DC2626"
            : "#94A3B8";
  const px = props.size ?? 10;
  return React.createElement("span", {
    style: {
      display: "inline-block",
      width: `${px}px`,
      height: `${px}px`,
      borderRadius: "50%",
      background: color,
      flexShrink: 0,
    },
  });
}

function makeIcon(d: string) {
  return ({ size = 14 }: { size?: number | string }) =>
    React.createElement(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
      },
      React.createElement("path", { d }),
    );
}

export const IconCopyOutlineRegular = makeIcon("M5 5h8v8H5zM3 11V3h8");
export const IconCheckOutlineRegular = makeIcon("M3.5 8.5L6.5 11.5L12.5 4.5");
export const IconLinkOutlineRegular = makeIcon(
  "M6.5 9.5l3-3M5 7L3.5 8.5a2.1 2.1 0 003 3L8 10M11 9l1.5-1.5a2.1 2.1 0 00-3-3L8 6",
);
export const IconShieldOutlineRegular = makeIcon(
  "M8 2l5 2v4c0 3.2-2.2 5.4-5 6-2.8-.6-5-2.8-5-6V4l5-2z",
);

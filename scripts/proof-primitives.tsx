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
    const isGhost = variant === "ghost" || variant === "toolbar";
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
          height: size === "sm" ? "28px" : "34px",
          padding: size === "sm" ? "0 10px" : "0 14px",
          fontSize: "12px",
          fontWeight: 500,
          borderRadius: "7px",
          cursor: rest.disabled ? "not-allowed" : "pointer",
          opacity: rest.disabled ? 0.45 : 1,
          border:
            isPrimary || isGhost
              ? "0"
              : "0.5px solid var(--dsw-alias-border-button-secondary)",
          background: isPrimary
            ? "var(--dsw-alias-button-primary-fill)"
            : "transparent",
          color: isPrimary
            ? "var(--dsw-alias-label-primary-foreground)"
            : "var(--dsw-alias-label-primary)",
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
      padding: "5px 10px",
      fontSize: "12.5px",
      borderRadius: "7px",
      border: "0.5px solid var(--dsw-alias-border-l2)",
      background: "var(--dsw-alias-bg-module-platform)",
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
  options: readonly Array<{
    value: Value;
    label: string;
    disabled?: boolean;
  }>[number][];
  onChange: (next: Value) => void;
  label: string;
  disabled?: boolean;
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
        border: "0",
        maxWidth: "100%",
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
          disabled: Boolean(props.disabled || opt.disabled),
          onClick: () => props.onChange(opt.value),
          style: {
            padding: "4px 9px",
            fontSize: "11.5px",
            fontWeight: selected ? 600 : 400,
            borderRadius: "6px",
            border: "0",
            background: selected
              ? "var(--dsw-alias-bg-layer-1)"
              : "transparent",
            boxShadow: selected ? "0 1px 3px rgba(0, 0, 0, 0.16)" : "none",
            color: selected
              ? "var(--dsw-alias-label-primary)"
              : "var(--dsw-alias-label-secondary)",
            cursor: "pointer",
            whiteSpace: "nowrap",
          },
        },
        opt.label,
      );
    }),
  );
}

export function Tooltip(props: {
  label: string | (() => string);
  children: React.ReactElement<Record<string, unknown>>;
}): React.ReactElement {
  const tip = typeof props.label === "function" ? props.label() : props.label;
  return React.cloneElement(props.children, {
    title: (props.children.props.title as string | undefined) ?? tip,
  });
}

export const MenuSurface = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { compact?: boolean; phase?: string }
>(({ compact: _c, phase: _p, style, ...rest }, ref) =>
  React.createElement("div", {
    ref,
    style: {
      borderRadius: "10px",
      background: "var(--dsw-alias-bg-layer-2)",
      boxShadow: "var(--dsw-elevation-prominent)",
      padding: "5px",
      ...style,
    },
    ...rest,
  }),
);

export function MenuItemButton(props: {
  children?: React.ReactNode;
  icon?: React.ReactNode;
  current?: boolean;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}): React.ReactElement {
  return React.createElement(
    "button",
    {
      type: "button",
      role: "menuitem",
      disabled: props.disabled,
      onClick: props.onSelect,
      className: "mt-menu-item",
    },
    React.createElement(
      "span",
      { style: { display: "inline-flex", alignItems: "center", gap: "7px" } },
      props.icon,
      props.children,
    ),
  );
}

export function TextShimmer(props: {
  children?: React.ReactNode;
  active?: boolean;
}): React.ReactElement {
  return React.createElement(
    "span",
    { className: props.active !== false ? "mt-deep-shimmer" : undefined },
    props.children,
  );
}

export function PathLabel(props: { path: string }): React.ReactElement {
  return React.createElement("span", { title: props.path }, props.path);
}

export function DisclosureRow(props: {
  icon?: React.ReactNode;
  title: string;
  open: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}): React.ReactElement {
  return React.createElement(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: "6px" } },
    React.createElement(
      "button",
      {
        type: "button",
        "aria-expanded": props.open,
        onClick: props.onToggle,
        className: "mt-disclosure-btn",
      },
      props.icon,
      React.createElement("span", null, props.title),
    ),
    props.open ? props.children : null,
  );
}

export function DropZone(props: {
  label: string;
  onDrop: () => void;
}): React.ReactElement {
  return React.createElement("div", { "data-drop-zone": "" }, props.label);
}

export function Tag(props: {
  tone?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  const isDanger = props.tone === "danger";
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
        background: isDanger
          ? "rgba(242, 90, 90, 0.14)"
          : "var(--dsw-alias-state-business-soft)",
        color: isDanger
          ? "var(--dsw-alias-state-error-primary)"
          : "var(--dsw-alias-state-business-primary)",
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
    props.state === "done" || props.state === "ongoing"
      ? "var(--dsw-alias-state-business-primary)"
      : props.state === "warning"
        ? "var(--dsw-alias-state-warn-primary)"
        : props.state === "error"
          ? "var(--dsw-alias-state-error-primary)"
          : "var(--dsw-alias-state-idle-primary)";
  const px = props.size ?? 9;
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

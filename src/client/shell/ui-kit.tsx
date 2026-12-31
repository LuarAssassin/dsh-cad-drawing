import type {
  ButtonVariant,
  DisclosureRowProps,
  DropZoneProps,
  MenuItemButtonProps,
  MenuSurfaceProps,
  SegmentedControlOption,
  StateDotState,
  TagTone,
  TooltipSide,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as Primitives from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import {
  BUSINESS_ACCENT,
  BUSINESS_SOFT,
  ELEVATION_PROMINENT,
  ERROR_ACCENT,
} from "./styles.ts";

export {
  ActionMorphButton,
  DeepDiveShimmer,
  IceCobaltCheckIcon,
  InlineConfirmButton,
  UiPathLabel,
} from "./ui-actions.tsx";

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

export const UiButton = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: "md" | "sm";
    icon?: React.ReactNode;
  }
>((props, ref) => {
  const HostButton = readPrimitive("Button");
  if (HostButton && isComponent(HostButton)) {
    return React.createElement(HostButton, { ...props, ref });
  }
  const {
    children,
    icon,
    variant = "outline",
    size = "md",
    style,
    ...rest
  } = props;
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
        borderRadius: "6px",
        cursor: rest.disabled ? "not-allowed" : "pointer",
        opacity: rest.disabled ? 0.45 : 1,
        border: isPrimary
          ? "0"
          : isGhost
            ? "0"
            : "0.5px solid var(--dsw-alias-border-l3, rgba(148, 163, 184, 0.28))",
        background: isPrimary
          ? "var(--dsw-alias-button-primary-fill, rgb(15, 17, 21))"
          : "transparent",
        color: isPrimary
          ? "var(--dsw-alias-label-primary-foreground, rgb(255, 255, 255))"
          : "var(--dsw-alias-label-primary, currentColor)",
        ...style,
      },
      ...rest,
    },
    icon,
    children,
  );
});

export const UiInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { icon?: React.ReactNode }
>((props, ref) => {
  const HostInput = readPrimitive("Input");
  if (HostInput && isComponent(HostInput)) {
    return React.createElement(HostInput, { ...props, ref });
  }
  const { icon: _icon, style, ...rest } = props;
  return React.createElement("input", {
    ref,
    style: {
      padding: "5px 10px",
      fontSize: "12.5px",
      borderRadius: "7px",
      border:
        "0.5px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.24))",
      background:
        "var(--dsw-alias-bg-module-platform, rgba(148, 163, 184, 0.12))",
      color: "var(--dsw-alias-label-primary, currentColor)",
      outline: "none",
      ...style,
    },
    ...rest,
  });
});

export function UiSegmentedControl<Value extends string>(props: {
  id: string;
  value: Value;
  options: readonly SegmentedControlOption<Value>[];
  onChange: (next: Value) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}): React.ReactElement {
  const HostSegmented = readPrimitive("SegmentedControl");
  if (HostSegmented && isComponent(HostSegmented)) {
    return React.createElement(HostSegmented<Value>, props);
  }
  return React.createElement(
    "div",
    {
      id: props.id,
      role: "radiogroup",
      "aria-label": props.label,
      className: props.className ?? "mt-segment",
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
          "aria-pressed": selected,
          "data-mode": opt.value,
          "data-testid": `${props.id}-${opt.value}`,
          disabled: Boolean(props.disabled || opt.disabled),
          title: opt.title,
          onClick: () => props.onChange(opt.value),
          className: "mt-grow",
        },
        opt.label,
      );
    }),
  );
}

export function UiTooltip(props: {
  label: string;
  shortcutKeys?: readonly string[];
  side?: TooltipSide;
  align?: "center" | "end";
  disabled?: boolean;
  children: React.ReactElement<Record<string, unknown>>;
}): React.ReactElement {
  const HostTooltip = readPrimitive("Tooltip");
  if (HostTooltip && isComponent(HostTooltip)) {
    return React.createElement(HostTooltip, {
      label: props.label,
      shortcutKeys: props.shortcutKeys,
      side: props.side ?? "bottom",
      align: props.align,
      portal: true,
      disabled: props.disabled,
      children: props.children,
    });
  }
  const tip = props.shortcutKeys?.length
    ? `${props.label} (${props.shortcutKeys.join("")})`
    : props.label;
  if (props.disabled) return props.children;
  return React.cloneElement(props.children, {
    "data-echo-tip": tip,
    title: (props.children.props.title as string | undefined) ?? tip,
  });
}

export const UiMenuSurface = React.forwardRef<HTMLDivElement, MenuSurfaceProps>(
  (props, ref) => {
    const HostMenuSurface = readPrimitive("MenuSurface");
    if (HostMenuSurface && isComponent(HostMenuSurface)) {
      return React.createElement(HostMenuSurface, { ...props, ref });
    }
    const { compact: _compact, phase: _phase, style, ...rest } = props;
    return React.createElement("div", {
      ref,
      style: {
        borderRadius: "10px",
        background:
          "var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, #232324))",
        boxShadow: ELEVATION_PROMINENT,
        padding: "5px",
        ...style,
      },
      ...rest,
    });
  },
);

export function UiMenuItemButton(
  props: MenuItemButtonProps,
): React.ReactElement {
  const HostMenuItem = readPrimitive("MenuItemButton");
  if (HostMenuItem && isComponent(HostMenuItem)) {
    return React.createElement(HostMenuItem, props);
  }
  return React.createElement(
    React.Fragment,
    null,
    props.separatorBefore
      ? React.createElement("div", {
          style: {
            height: "0.5px",
            background: "var(--dsw-alias-border-l2, rgba(148,163,184,0.2))",
            margin: "3px 4px",
          },
        })
      : null,
    React.createElement(
      "button",
      {
        type: "button",
        role: "menuitem",
        disabled: props.disabled,
        "aria-current": props.current || undefined,
        className: "mt-menu-item",
        onClick: props.onSelect,
        style: props.danger ? { color: ERROR_ACCENT } : undefined,
      },
      React.createElement(
        "span",
        { style: { display: "inline-flex", alignItems: "center", gap: "7px" } },
        props.icon,
        props.children,
      ),
    ),
  );
}

export function UiDisclosureRow(
  props: Pick<
    DisclosureRowProps,
    "icon" | "title" | "open" | "expandable" | "onToggle" | "children"
  > & { testId?: string },
): React.ReactElement {
  const HostDisclosure = readPrimitive("DisclosureRow");
  if (HostDisclosure && isComponent(HostDisclosure)) {
    return React.createElement(
      "div",
      { "data-testid": props.testId },
      React.createElement(HostDisclosure, {
        icon: props.icon,
        title: props.title,
        open: props.open,
        expandable: props.expandable,
        expandOnRowClick: true,
        onToggle: props.onToggle,
        children: props.children,
      }),
    );
  }
  return React.createElement(
    "div",
    {
      "data-testid": props.testId,
      style: { display: "flex", flexDirection: "column", gap: "6px" },
    },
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
      React.createElement(
        "span",
        { style: { marginLeft: "auto", opacity: 0.65, fontSize: "11px" } },
        props.open ? "▴" : "▾",
      ),
    ),
    props.open ? props.children : null,
  );
}

export function UiDropZone(props: DropZoneProps): React.ReactElement {
  const HostDropZone = readPrimitive("DropZone");
  if (HostDropZone && isComponent(HostDropZone)) {
    return React.createElement(HostDropZone, props);
  }
  return React.createElement(
    "div",
    {
      "data-drop-zone": "",
      onDragOver: (e) => {
        e.preventDefault();
        e.stopPropagation();
      },
      onDrop: (e) => {
        e.preventDefault();
        e.stopPropagation();
        props.onDrop();
      },
      style: {
        position: "fixed",
        left: props.rect.left,
        top: props.rect.top,
        width: props.rect.width,
        height: props.rect.height,
        padding: "8px",
        zIndex: 45,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--dsw-alias-bg-mask-drop, rgba(21, 21, 23, 0.72))",
      },
    },
    React.createElement(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "6px",
          padding: "16px 24px",
          borderRadius: "12px",
          border: `1.5px dashed ${BUSINESS_ACCENT}`,
          color: BUSINESS_ACCENT,
          fontWeight: 600,
        },
      },
      props.icon,
      React.createElement("span", null, props.label),
    ),
  );
}

export function UiTag(props: {
  tone?: TagTone;
  children?: React.ReactNode;
}): React.ReactElement {
  const HostTag = readPrimitive("Tag");
  if (HostTag && isComponent(HostTag)) {
    return React.createElement(HostTag, props);
  }
  return React.createElement(
    "span",
    {
      style: {
        display: "inline-flex",
        alignItems: "center",
        padding: "1px 7px",
        borderRadius: "999px",
        fontSize: "11px",
        fontWeight: 600,
        background:
          props.tone === "danger" ? "rgba(242, 90, 90, 0.14)" : BUSINESS_SOFT,
        color: props.tone === "danger" ? ERROR_ACCENT : BUSINESS_ACCENT,
      },
    },
    props.children,
  );
}

export function UiStateDot(props: {
  state: StateDotState;
  size?: number;
}): React.ReactElement {
  const HostStateDot = readPrimitive("StateDot");
  if (HostStateDot && isComponent(HostStateDot)) {
    return React.createElement(HostStateDot, props);
  }
  const px = props.size ?? 9;
  const fill =
    props.state === "done" || props.state === "ongoing"
      ? BUSINESS_ACCENT
      : props.state === "warning"
        ? "var(--dsw-alias-state-warn-primary, rgb(245, 158, 11))"
        : props.state === "error"
          ? ERROR_ACCENT
          : "var(--dsw-alias-state-idle-primary, rgb(151, 157, 166))";
  return React.createElement("span", {
    style: {
      display: "inline-block",
      width: `${px}px`,
      height: `${px}px`,
      borderRadius: "50%",
      background: fill,
      flexShrink: 0,
    },
  });
}

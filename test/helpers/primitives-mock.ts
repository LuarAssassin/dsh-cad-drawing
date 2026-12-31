import * as React from "react";

export function createPrimitivesMock(): Record<string, unknown> {
  const Button = React.forwardRef<
    HTMLButtonElement,
    React.ButtonHTMLAttributes<HTMLButtonElement> & {
      variant?: string;
      size?: string;
      icon?: React.ReactNode;
    }
  >(({ children, icon, variant, size, ...rest }, ref) =>
    React.createElement(
      "button",
      {
        ref,
        type: "button",
        "data-variant": variant,
        "data-size": size,
        ...rest,
      },
      icon,
      children,
    ),
  );
  const Input = React.forwardRef<
    HTMLInputElement,
    React.InputHTMLAttributes<HTMLInputElement>
  >((props, ref) => React.createElement("input", { ref, ...props }));
  const SegmentedControl = ({
    id,
    value,
    options,
    onChange,
  }: {
    id: string;
    value: string;
    options: Array<{ value: string; label: string }>;
    onChange: (next: string) => void;
  }) =>
    React.createElement(
      "div",
      { role: "radiogroup", id },
      options.map((opt) =>
        React.createElement(
          "button",
          {
            key: opt.value,
            type: "button",
            role: "radio",
            "aria-checked": value === opt.value,
            "data-testid": `${id}-${opt.value}`,
            onClick: () => onChange(opt.value),
          },
          opt.label,
        ),
      ),
    );
  const StateDot = ({ state }: { state: string }) =>
    React.createElement("span", {
      "data-testid": "state-dot",
      "data-state": state,
    });
  const Tag = ({
    children,
    tone,
  }: {
    children?: React.ReactNode;
    tone?: string;
  }) => React.createElement("span", { "data-tag-tone": tone }, children);
  const Tooltip = ({
    label,
    children,
  }: {
    label: string | (() => string);
    children: React.ReactElement<Record<string, unknown>>;
  }) =>
    React.cloneElement(children, {
      "data-tooltip": typeof label === "function" ? label() : label,
    });
  const MenuSurface = React.forwardRef<
    HTMLDivElement,
    React.HTMLAttributes<HTMLDivElement> & {
      compact?: boolean;
      phase?: string;
    }
  >(({ compact: _c, phase: _p, ...rest }, ref) =>
    React.createElement("div", { ref, ...rest }),
  );
  const MenuItemButton = ({
    children,
    icon,
    current,
    disabled,
    onSelect,
  }: {
    children?: React.ReactNode;
    icon?: React.ReactNode;
    current?: boolean;
    disabled?: boolean;
    onSelect: () => void;
  }) =>
    React.createElement(
      "button",
      {
        type: "button",
        role: "menuitem",
        disabled,
        "aria-current": current || undefined,
        onClick: onSelect,
      },
      icon,
      children,
    );
  const TextShimmer = ({ children }: { children?: React.ReactNode }) =>
    React.createElement("span", { "data-shimmer": "true" }, children);
  const PathLabel = ({ path }: { path: string }) =>
    React.createElement("span", { title: path }, path);
  const DisclosureRow = ({
    title,
    open,
    onToggle,
    children,
  }: {
    title: string;
    open: boolean;
    onToggle: () => void;
    children?: React.ReactNode;
  }) =>
    React.createElement(
      "div",
      null,
      React.createElement(
        "button",
        { type: "button", "aria-expanded": open, onClick: onToggle },
        title,
      ),
      open ? children : null,
    );
  const DropZone = ({ label, onDrop }: { label: string; onDrop: () => void }) =>
    React.createElement(
      "div",
      {
        "data-drop-zone": "true",
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          onDrop();
        },
      },
      label,
    );
  const Icon = () => React.createElement("svg", { width: 12, height: 12 });
  return {
    Button,
    Input,
    SegmentedControl,
    StateDot,
    Tag,
    Tooltip,
    MenuSurface,
    MenuItemButton,
    TextShimmer,
    PathLabel,
    DisclosureRow,
    DropZone,
    IconCheckOutlineRegular: Icon,
    IconCopyOutlineRegular: Icon,
    IconLinkOutlineRegular: Icon,
    IconShieldOutlineRegular: Icon,
  };
}

declare module "@deepseek-ai/dsh-client-ui-primitives/client" {
  import type {
    ButtonHTMLAttributes,
    ComponentPropsWithoutRef,
    ComponentType,
    ForwardRefExoticComponent,
    HTMLAttributes,
    InputHTMLAttributes,
    JSX,
    MemoExoticComponent,
    ReactElement,
    ReactNode,
    RefAttributes,
    SVGAttributes,
  } from "react";

  export type ButtonVariant = "primary" | "ghost" | "outline" | "toolbar";

  export const Button: ForwardRefExoticComponent<
    {
      variant?: ButtonVariant;
      size?: "md" | "sm";
      icon?: ReactNode;
      className?: string | undefined;
      children?: ReactNode;
    } & ButtonHTMLAttributes<HTMLButtonElement> &
      RefAttributes<HTMLButtonElement>
  >;

  export const Input: ForwardRefExoticComponent<
    {
      icon?: ReactNode;
      className?: string;
    } & InputHTMLAttributes<HTMLInputElement> &
      RefAttributes<HTMLInputElement>
  >;

  export interface SegmentedControlOption<Value extends string> {
    value: Value;
    label: string;
    disabled?: boolean;
    title?: string;
  }

  export function SegmentedControl<Value extends string>(props: {
    id: string;
    value: Value;
    options: readonly SegmentedControlOption<Value>[];
    onChange: (next: Value) => void;
    label: string;
    disabled?: boolean;
    className?: string | undefined;
  }): JSX.Element;

  export type TooltipSide = "top" | "bottom" | "left" | "right";

  export function Tooltip(props: {
    label: string | (() => string);
    shortcutKeys?: readonly string[] | undefined;
    side?: TooltipSide;
    align?: "center" | "end";
    delayMs?: number;
    focusDelayMs?: number;
    gap?: number;
    disabled?: boolean;
    portal?: boolean;
    maxWidth?: number;
    openOnClick?: boolean;
    onlyWhenClipped?: boolean;
    children: ReactElement;
  }): JSX.Element;

  export interface MenuSurfaceProps extends ComponentPropsWithoutRef<"div"> {
    compact?: boolean;
    phase?: "enter" | "dismiss" | "replace" | undefined;
  }

  export const MenuSurface: ForwardRefExoticComponent<
    MenuSurfaceProps & RefAttributes<HTMLDivElement>
  >;

  export interface MenuItemButtonProps {
    children?: ReactNode;
    shortcut?: {
      keys: readonly string[];
      aria?: string | undefined;
    };
    icon?: ReactNode;
    current?: boolean;
    disabled?: boolean;
    disabledReason?: string | undefined;
    danger?: boolean;
    separatorBefore?: boolean;
    onSelect: () => void;
  }

  export function MenuItemButton(props: MenuItemButtonProps): JSX.Element;

  export interface TextShimmerProps {
    children?: ReactNode;
    active?: boolean | undefined;
    className?: string | undefined;
    contentClassName?: string | undefined;
  }

  export const TextShimmer: MemoExoticComponent<
    (props: TextShimmerProps) => JSX.Element
  >;

  export function PathLabel(
    props: {
      path: string;
    } & Omit<HTMLAttributes<HTMLSpanElement>, "children" | "title">,
  ): JSX.Element;

  export interface DisclosureRowProps {
    icon: ReactNode;
    title: string;
    open: boolean;
    expandable: boolean;
    onToggle: () => void;
    running?: boolean | undefined;
    expandOnRowClick?: boolean | undefined;
    previewChevron?: boolean | undefined;
    keepContentWhenOpen?: boolean | undefined;
    collapsedContent?: ReactNode;
    headerAccessory?: ReactNode;
    children?: ReactNode;
    className?: string | undefined;
    rowClassName?: string | undefined;
    contentClassName?: string | undefined;
    contentLayoutClassName?: string | undefined;
    leadingClassName?: string | undefined;
    chevronClassName?: string | undefined;
    titleClassName?: string | undefined;
  }

  export const DisclosureRow: MemoExoticComponent<
    (props: DisclosureRowProps) => JSX.Element
  >;

  export interface DropZoneRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  }

  export interface DropZoneProps {
    readonly rect: DropZoneRect;
    readonly icon: ReactNode;
    readonly label: string;
    readonly quiet?: boolean | undefined;
    readonly raised?: boolean | undefined;
    readonly onDrop: () => void;
  }

  export function DropZone(props: DropZoneProps): JSX.Element;

  export function ShortcutKeys(props: {
    keys: readonly string[];
    variant?: "plain" | "tooltip";
    className?: string | undefined;
  }): JSX.Element;

  export type TagTone =
    | "outline"
    | "solid"
    | "neutral"
    | "quiet"
    | "success"
    | "info"
    | "warning"
    | "danger";

  export function Tag(props: {
    tone?: TagTone;
    className?: string | undefined;
    children?: ReactNode;
  }): JSX.Element;

  export type StateDotState = "done" | "warning" | "ongoing" | "error" | "idle";

  export function StateDot(props: {
    state: StateDotState;
    size?: number | undefined;
    className?: string | undefined;
    appearance?: "dot" | "step";
  }): JSX.Element;

  export type DshIconProps = SVGAttributes<SVGSVGElement> & {
    size?: number | string;
  };

  export const IconCopyOutlineRegular: ComponentType<DshIconProps>;
  export const IconCheckOutlineRegular: ComponentType<DshIconProps>;
  export const IconLinkOutlineRegular: ComponentType<DshIconProps>;
  export const IconShieldOutlineRegular: ComponentType<DshIconProps>;
}

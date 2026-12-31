declare module "@deepseek-ai/dsh-client-ui-primitives/client" {
  import type {
    ButtonHTMLAttributes,
    ComponentType,
    ForwardRefExoticComponent,
    InputHTMLAttributes,
    JSX,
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

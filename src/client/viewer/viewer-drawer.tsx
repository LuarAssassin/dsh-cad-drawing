import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import { UiSegmentedControl } from "../shell/ui-kit.tsx";

export interface DrawerProps {
  t: LocaleBundle;
  onClose: () => void;
}

export function Drawer({
  name,
  title,
  t,
  onClose,
  children,
  extra,
}: DrawerProps & {
  name: string;
  title: string;
  children: React.ReactNode;
  extra?: React.ReactNode;
}) {
  return (
    <section
      className={`mt-drawer mt-panel mt-${name}`}
      data-testid={`miaotu-${name}-drawer`}
      aria-label={title}
    >
      <div className="mt-line mt-drawer-head">
        <strong>{title}</strong>
        <span
          className="mt-number mt-secondary mt-grow"
          style={{ justifyContent: "flex-end", display: "flex" }}
        >
          {extra}
        </span>
        <button type="button" aria-label={t.sidebar.close} onClick={onClose}>
          ×
        </button>
      </div>
      {children}
    </section>
  );
}

export function Segments<K extends string>({
  id,
  values,
  label,
  current,
  labels,
  onSelect,
  disabled,
}: {
  id?: string;
  values: readonly K[];
  label: string;
  current: K;
  labels: Record<K, string>;
  onSelect: (value: K) => void;
  disabled?: K;
}) {
  const autoId = React.useId();
  return (
    <UiSegmentedControl<K>
      id={id ?? `mt-seg-${autoId}`}
      label={label}
      value={current}
      onChange={onSelect}
      options={values.map((v) => ({
        value: v,
        label: labels[v],
        disabled: disabled === v,
      }))}
    />
  );
}

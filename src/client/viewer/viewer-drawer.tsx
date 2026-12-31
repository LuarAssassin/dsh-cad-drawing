import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";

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
        <span className="mt-number mt-secondary mt-grow">{extra}</span>
        <button type="button" aria-label={t.sidebar.close} onClick={onClose}>
          ×
        </button>
      </div>
      {children}
    </section>
  );
}

export function Segments<K extends string>({
  values,
  label,
  current,
  labels,
  onSelect,
  disabled,
}: {
  values: readonly K[];
  label: string;
  current: K;
  labels: Record<K, string>;
  onSelect: (value: K) => void;
  disabled?: K;
}) {
  return (
    <div role="group" className="mt-segment" aria-label={label}>
      {values.map((item) => (
        <button
          type="button"
          className="mt-grow"
          key={item}
          disabled={disabled === item}
          data-mode={item}
          aria-pressed={item === current}
          onClick={() => onSelect(item)}
        >
          {labels[item]}
        </button>
      ))}
    </div>
  );
}

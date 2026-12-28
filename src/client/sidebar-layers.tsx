import type { PreviewArtifact } from "../shared/types.ts";
import type { LocaleBundle } from "./i18n.ts";
import * as React from "react";
import { Drawer } from "./viewer-drawer.tsx";

interface LayerProps {
  artifact: PreviewArtifact;
  t: LocaleBundle;
  onClose: () => void;
  onApply: (hidden: string[], dimmed: string[]) => void;
}
const states = ["visible", "dimmed", "hidden"] as const;
type State = (typeof states)[number];
export function MiaotuSidebarLayers({
  artifact,
  t,
  onClose,
  onApply,
}: LayerProps) {
  const [filter, setFilter] = React.useState("");
  const [changes, setChanges] = React.useState(() => {
    const entries = new Map<string, State>();
    for (const name of artifact.dimmedLayers ?? []) entries.set(name, "dimmed");
    for (const name of artifact.hiddenLayers ?? []) entries.set(name, "hidden");
    return entries;
  });
  const layers = artifact.layers ?? [];
  const matching = layers.filter(({ name }) =>
    name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const labels = t.sidebar;
  function selected(state: State) {
    return [...changes].filter(([, v]) => v === state).map(([name]) => name);
  }
  return (
    <Drawer
      name="layer"
      title={labels.layers}
      t={t}
      onClose={onClose}
      extra={`${matching.length} / ${artifact.layerCount ?? layers.length}`}
    >
      <input
        type="search"
        placeholder={labels.filterLayers}
        aria-label={labels.filterLayers}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="mt-layer-list">
        {!matching.length && <p>{labels.noLayers}</p>}
        {matching.map(({ name, visible, entityCount }) => {
          const state = visible ? (changes.get(name) ?? "visible") : "hidden";
          return (
            <div
              className="mt-line mt-layer"
              key={name}
              data-layer-state={state}
              data-layer-name={name}
              title={visible ? name : labels.hiddenInDrawing}
            >
              <div className="mt-truncate mt-grow">{name}</div>
              <span className="mt-number mt-secondary">
                {entityCount.toLocaleString()}
              </span>
              <div className="mt-segment" role="group" aria-label={name}>
                {states.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-state={value}
                    aria-pressed={state === value}
                    disabled={!visible}
                    onClick={() =>
                      setChanges(new Map(changes).set(name, value))
                    }
                  >
                    {labels[value]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-line">
        <button type="button" onClick={() => setChanges(new Map())}>
          {labels.resetLayers}
        </button>
        <button
          type="button"
          className="mt-primary mt-grow"
          data-testid="miaotu-apply-layers"
          onClick={() => onApply(selected("hidden"), selected("dimmed"))}
        >
          {labels.apply}
        </button>
      </div>
    </Drawer>
  );
}

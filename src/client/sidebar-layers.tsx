import type { PreviewArtifact } from "../shared/types.ts";
import type { LocaleBundle } from "./i18n.ts";
import * as React from "react";

interface LayerProps {
  artifact: PreviewArtifact;
  t: LocaleBundle;
  onClose: () => void;
  onApply: (layers: string[]) => void;
}

export function MiaotuSidebarLayers({
  artifact,
  t,
  onClose,
  onApply,
}: LayerProps) {
  const [filter, setFilter] = React.useState("");
  const [hidden, setHidden] = React.useState(
    () => new Set(artifact.hiddenLayers),
  );
  const layers = artifact.layers ?? [];
  const matching = layers.filter((layer) =>
    layer.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const labels = t.sidebar;
  return (
    <section
      className="mt-layers mt-panel"
      aria-label={labels.layers}
      data-testid="miaotu-layer-drawer"
    >
      <div className="mt-line">
        <strong>{labels.layers}</strong>
        <span className="mt-number mt-secondary" style={{ flex: 1 }}>
          {matching.length} / {artifact.layerCount ?? layers.length}
        </span>
        <button type="button" onClick={onClose} aria-label={labels.close}>
          ×
        </button>
      </div>
      <input
        type="search"
        placeholder={labels.filterLayers}
        aria-label={labels.filterLayers}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <div className="mt-layer-list">
        {matching.length === 0 && <p>{labels.noLayers}</p>}
        {matching.map(({ name, visible, entityCount }) => (
          <label
            key={name}
            className="mt-line"
            title={visible ? name : labels.hiddenInDrawing}
          >
            <input
              type="checkbox"
              checked={visible && !hidden.has(name)}
              disabled={!visible}
              onChange={(event) => {
                const next = new Set(hidden);
                if (event.target.checked) next.delete(name);
                else next.add(name);
                setHidden(next);
              }}
            />
            <span className="mt-truncate" style={{ flex: 1 }}>
              {name}
            </span>
            <span className="mt-number mt-secondary">
              {entityCount.toLocaleString()}
            </span>
          </label>
        ))}
      </div>
      <button
        type="button"
        className="mt-apply"
        data-testid="miaotu-apply-layers"
        onClick={() => onApply([...hidden])}
      >
        {labels.apply}
      </button>
    </section>
  );
}

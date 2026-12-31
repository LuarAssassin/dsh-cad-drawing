import type { PreviewArtifact } from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import { Drawer } from "./viewer-drawer.tsx";

export interface LayerLiveChanges {
  hideLayers: string[];
  dimLayers: string[];
  unlockLayers: string[];
}

interface LayerProps {
  artifact: PreviewArtifact;
  soloLayer?: string | null;
  t: LocaleBundle;
  onClose: () => void;
  onLiveChange: (next: LayerLiveChanges) => void;
  onSoloLayer: (layer: string | null) => void;
}

const states = ["visible", "dimmed", "hidden"] as const;
type State = (typeof states)[number];

function SoloCrosshairIcon(): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <circle cx="8" cy="8" r="5" />
      <circle cx="8" cy="8" r="1.6" fill="currentColor" />
    </svg>
  );
}

export function PanelLayers({
  artifact,
  soloLayer,
  t,
  onClose,
  onLiveChange,
  onSoloLayer,
}: LayerProps) {
  const [filter, setFilter] = React.useState("");
  const layers = artifact.layers ?? [];
  const hiddenSet = React.useMemo(
    () => new Set(artifact.hiddenLayers ?? []),
    [artifact.hiddenLayers],
  );
  const dimmedSet = React.useMemo(
    () => new Set(artifact.dimmedLayers ?? []),
    [artifact.dimmedLayers],
  );
  const unlockedSet = React.useMemo(
    () => new Set(artifact.unlockedLayers ?? []),
    [artifact.unlockedLayers],
  );

  const matching = layers.filter(({ name }) =>
    name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const labels = t.sidebar;

  const setLayerState = (
    layerName: string,
    sourceVisible: boolean,
    targetState: State,
  ) => {
    const nextHidden = new Set(hiddenSet);
    const nextDimmed = new Set(dimmedSet);
    const nextUnlocked = new Set(unlockedSet);

    if (targetState === "hidden") {
      nextHidden.add(layerName);
      nextDimmed.delete(layerName);
      nextUnlocked.delete(layerName);
    } else if (targetState === "dimmed") {
      nextHidden.delete(layerName);
      nextDimmed.add(layerName);
      if (!sourceVisible) nextUnlocked.add(layerName);
    } else {
      nextHidden.delete(layerName);
      nextDimmed.delete(layerName);
      if (!sourceVisible) nextUnlocked.add(layerName);
    }

    onLiveChange({
      hideLayers: [...nextHidden],
      dimLayers: [...nextDimmed],
      unlockLayers: [...nextUnlocked],
    });
  };

  const hasOverrides =
    hiddenSet.size > 0 ||
    dimmedSet.size > 0 ||
    unlockedSet.size > 0 ||
    Boolean(soloLayer);

  return (
    <Drawer
      name="layers"
      title={labels.layers}
      t={t}
      onClose={onClose}
      extra={`${matching.length} / ${artifact.layerCount ?? layers.length}`}
    >
      {soloLayer ? (
        <div
          className="mt-line"
          data-testid="miaotu-solo-banner"
          style={{
            justifyContent: "space-between",
            padding: "4px 8px",
            borderRadius: "7px",
            background: "var(--mt-accent-soft)",
            color: "var(--mt-accent)",
            fontSize: "11.5px",
          }}
        >
          <span className="mt-truncate">
            {labels.soloingBanner}:{" "}
            <strong className="mt-number">{soloLayer}</strong>
          </span>
          <button
            type="button"
            className="mt-outline-btn"
            data-testid="miaotu-layers-restore-solo"
            onClick={() => onSoloLayer(null)}
            style={{ height: "22px", minHeight: "22px", fontSize: "11px" }}
          >
            {labels.restoreSolo}
          </button>
        </div>
      ) : null}

      <input
        type="search"
        placeholder={labels.filterLayers}
        aria-label={labels.filterLayers}
        data-testid="miaotu-layers-filter"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />

      <div className="mt-layer-list">
        {!matching.length && <p className="mt-secondary">{labels.noLayers}</p>}
        {matching.map(({ name, visible, entityCount }) => {
          const isUnlocked = !visible && unlockedSet.has(name);
          const state: State = hiddenSet.has(name)
            ? "hidden"
            : !visible && !isUnlocked
              ? "hidden"
              : dimmedSet.has(name)
                ? "dimmed"
                : "visible";
          const isSoloed = soloLayer === name;
          return (
            <div
              className="mt-line mt-layer"
              key={name}
              data-layer-state={state}
              data-layer-name={name}
            >
              <div className="mt-truncate mt-grow" title={name}>
                <span>{name}</span>
                {!visible ? (
                  <em
                    className="mt-secondary"
                    style={{ marginLeft: "5px", fontSize: "10.5px" }}
                  >
                    ({labels.hiddenInDrawing})
                  </em>
                ) : null}
              </div>
              <span className="mt-number mt-secondary">
                {entityCount.toLocaleString()}
              </span>
              <button
                type="button"
                aria-label={`${labels.soloLayer} ${name}`}
                title={labels.soloLayer}
                aria-pressed={isSoloed}
                data-testid={`miaotu-solo-${name}`}
                onClick={() => onSoloLayer(isSoloed ? null : name)}
                style={{
                  minWidth: "24px",
                  height: "24px",
                  minHeight: "24px",
                  padding: 0,
                }}
              >
                <SoloCrosshairIcon />
              </button>
              <div className="mt-segment" role="group" aria-label={name}>
                {states.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-state={value}
                    aria-pressed={state === value}
                    onClick={() => setLayerState(name, visible, value)}
                  >
                    {labels[value]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {hasOverrides ? (
        <button
          type="button"
          className="mt-outline-btn"
          data-testid="miaotu-reset-layers"
          onClick={() => {
            onSoloLayer(null);
            onLiveChange({ hideLayers: [], dimLayers: [], unlockLayers: [] });
          }}
        >
          {labels.resetLayers}
        </button>
      ) : null}
    </Drawer>
  );
}

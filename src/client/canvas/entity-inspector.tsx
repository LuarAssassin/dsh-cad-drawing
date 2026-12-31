import type { PickedEntitySummary } from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import { copyTextToClipboard } from "../shell/styles.ts";

function formatMetric(val: number, suffix: string): string {
  const clean = val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return suffix ? `${clean} ${suffix}` : clean;
}

function summarizeSelectedEntities(
  entities: readonly PickedEntitySummary[],
  prefix: string,
): string {
  if (entities.length === 1) {
    const only = entities[0]!;
    return `${prefix} 1 · #${only.handle} (${only.layer})`;
  }
  const byKind = new Map<string, number>();
  for (const ent of entities) {
    byKind.set(ent.kind, (byKind.get(ent.kind) ?? 0) + 1);
  }
  const top = [...byKind.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([k, count]) => `${k} ×${count}`)
    .join(" · ");
  return top
    ? `${prefix} ${entities.length} (${top})`
    : `${prefix} ${entities.length}`;
}

export function SelectionSummaryPill(props: {
  entities: readonly PickedEntitySummary[];
  t: LocaleBundle;
  onClear?: () => void;
}): React.ReactElement | null {
  if (props.entities.length === 0) return null;
  const summary = summarizeSelectedEntities(
    props.entities,
    props.t.sidebar.selectedPrefix,
  );
  return (
    <button
      type="button"
      className="mt-selection-pill mt-panel mt-number"
      data-testid="miaotu-selected-pill"
      onClick={props.onClear}
    >
      <span className="mt-cobalt-dot" aria-hidden="true" />
      <span className="mt-truncate">{summary}</span>
      <span aria-hidden="true" style={{ opacity: 0.7 }}>
        ×
      </span>
    </button>
  );
}

export function EntityInspectorCard(props: {
  entity: PickedEntitySummary | null | undefined;
  units?: string;
  soloLayer?: string | null;
  t: LocaleBundle;
  onClose?: () => void;
  onSoloLayer?: (layer: string) => void;
  onHideLayer?: (layer: string) => void;
}): React.ReactElement | null {
  const { entity } = props;
  const [copiedHandle, setCopiedHandle] = React.useState(false);

  React.useEffect(() => {
    setCopiedHandle(false);
  }, [entity?.handle]);

  if (!entity) return null;
  const l = props.t.sidebar;
  const u = (props.units ?? "").trim();
  const areaSuffix = u ? `${u}²` : "";
  const isSolo = props.soloLayer === entity.layer;

  return (
    <aside
      className="mt-entity-card mt-panel"
      data-testid="miaotu-entity-inspector"
      aria-label={entity.kind}
    >
      <div className="mt-entity-head">
        <strong className="mt-truncate" style={{ color: "var(--mt-accent)" }}>
          {entity.kind}
        </strong>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            className="mt-handle-chip mt-number"
            data-testid="miaotu-entity-copy-handle"
            title={l.copyPath}
            onClick={() => {
              void copyTextToClipboard(entity.handle).then((ok) => {
                if (ok) setCopiedHandle(true);
              });
            }}
          >
            {copiedHandle ? l.copied : `#${entity.handle}`}
          </button>
          <button
            type="button"
            className="mt-icon-close"
            data-testid="miaotu-entity-close"
            aria-label={l.close}
            onClick={props.onClose}
          >
            ×
          </button>
        </span>
      </div>

      <div className="mt-kv-row">
        <span>{l.entityLayer}</span>
        <span className="mt-number mt-truncate">{entity.layer}</span>
      </div>

      {entity.closedArea > 0 ? (
        <div className="mt-kv-row">
          <span>{l.entityArea}</span>
          <span className="mt-number">
            {formatMetric(entity.closedArea, areaSuffix)}
          </span>
        </div>
      ) : null}

      {entity.length > 0 ? (
        <div className="mt-kv-row">
          <span>{l.entityLength}</span>
          <span className="mt-number">{formatMetric(entity.length, u)}</span>
        </div>
      ) : null}

      {entity.width > 0 || entity.height > 0 ? (
        <div className="mt-kv-row">
          <span>{l.entityBounds}</span>
          <span className="mt-number">
            {formatMetric(entity.width, "")} × {formatMetric(entity.height, u)}
          </span>
        </div>
      ) : null}

      {entity.nearbyTexts.length > 0 ? (
        <div className="mt-kv-row">
          <span>{l.entityText}</span>
          <span className="mt-number mt-truncate">
            {entity.nearbyTexts.slice(0, 3).join(" · ")}
          </span>
        </div>
      ) : null}

      {props.onSoloLayer || props.onHideLayer ? (
        <div className="mt-entity-actions">
          {props.onSoloLayer ? (
            <button
              type="button"
              className="mt-outline-btn"
              aria-pressed={isSolo}
              data-testid="miaotu-entity-solo-layer"
              onClick={() => props.onSoloLayer?.(entity.layer)}
            >
              {isSolo ? l.restoreSolo : l.soloLayer}
            </button>
          ) : null}
          {props.onHideLayer ? (
            <button
              type="button"
              className="mt-outline-btn"
              data-testid="miaotu-entity-hide-layer"
              onClick={() => props.onHideLayer?.(entity.layer)}
            >
              {l.hideLayer}
            </button>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}

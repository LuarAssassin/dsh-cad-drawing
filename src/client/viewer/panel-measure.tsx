import type {
  LedgerTakeoffItem,
  MeasurementRecord,
  MiaotuRpcApi,
} from "../../shared/types.ts";
import type { ViewerTools } from "./use-viewer-tools.ts";
import type { DrawerProps } from "./viewer-drawer.tsx";
import * as React from "react";
import { measurementTotals } from "../../shared/viewer-tools.ts";
import { ActionMorphButton, InlineConfirmButton } from "../shell/ui-kit.tsx";
import { useViewerExport } from "./panel-export.tsx";
import { TakeoffLedgerSection } from "./panel-takeoff-list.tsx";
import { Drawer, Segments } from "./viewer-drawer.tsx";

interface Props extends DrawerProps {
  tools: ViewerTools;
  api: MiaotuRpcApi;
  path: string;
  sessionId?: string;
  units?: string;
  takeoffItems?: readonly LedgerTakeoffItem[];
  activeTakeoffId?: string | null;
  onSelectTakeoff?: (item: LedgerTakeoffItem | null) => void;
  onToggleVerifyTakeoff?: (item: LedgerTakeoffItem) => void;
}

export function PanelMeasure({
  tools,
  api,
  path,
  sessionId,
  units = "",
  takeoffItems = [],
  activeTakeoffId,
  onSelectTakeoff,
  onToggleVerifyTakeoff,
  t,
  onClose,
}: Props) {
  const l = t.sidebar;
  const {
    kind,
    setKind,
    snap,
    setSnap,
    canSnap,
    scaleFactor,
    setScaleFactor,
    points,
    undo,
    records,
    setRecords,
    activeRecordIndex,
    focusMeasurementRecord,
    category,
    setCategory,
    reading,
    measured,
    done,
    finish,
    clear,
    record,
  } = tools;

  const [showCalibrate, setShowCalibrate] = React.useState(false);
  const [realLengthText, setRealLengthText] = React.useState("");

  const totals = React.useMemo(
    () => Object.entries(measurementTotals(records)),
    [records],
  );
  const { run, status, busy } = useViewerExport(api, t);

  const scaledValue = (val: number, k: MeasurementRecord["kind"]) =>
    k === "count"
      ? val
      : k === "area"
        ? val * scaleFactor * scaleFactor
        : val * scaleFactor;

  const formatAmount = (value: number, k: MeasurementRecord["kind"]) => {
    if (k === "count") {
      return `${Math.round(value)} ${l.pointsUnit}`;
    }
    const u = units ? ` ${units}${k === "area" ? "²" : ""}` : "";
    return `${value.toLocaleString(undefined, { maximumFractionDigits: 3 })}${u}`;
  };

  const segmentCount =
    kind === "count"
      ? tools.points.length
      : kind === "area"
        ? reading
          ? tools.livePoints.length
          : 0
        : (reading?.segments.length ?? 0);

  const rawTwoPointDist =
    points.length >= 2
      ? Math.hypot(points[1]![0] - points[0]![0], points[1]![1] - points[0]![1])
      : 0;

  const hasExportSection = records.length > 0 || takeoffItems.length > 0;
  const scaleBadge =
    Math.abs(scaleFactor - 1) < 1e-4 ? "1:1" : `×${scaleFactor.toFixed(2)}`;

  return (
    <Drawer
      name="measure"
      title={l.measureDrawerTitle}
      t={t}
      onClose={onClose}
      extra={
        <span className="mt-line" style={{ gap: 3 }}>
          <button
            type="button"
            disabled={!canSnap}
            aria-pressed={canSnap && snap}
            onClick={() => setSnap(!snap)}
            style={{
              height: 22,
              minHeight: 22,
              padding: "0 6px",
              fontSize: 11,
            }}
          >
            {l.snap}
          </button>
          <button
            type="button"
            data-testid="miaotu-scale-calibrate-btn"
            aria-pressed={showCalibrate || Math.abs(scaleFactor - 1) >= 1e-4}
            onClick={() => setShowCalibrate((prev) => !prev)}
            className="mt-number"
            style={{
              height: 22,
              minHeight: 22,
              padding: "0 6px",
              fontSize: 11,
            }}
          >
            {l.scaleLabel} {scaleBadge}
          </button>
        </span>
      }
    >
      {showCalibrate ? (
        <div
          data-testid="miaotu-scale-calibrate-panel"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 5,
            padding: "7px 8px",
            borderRadius: 7,
            background: "var(--mt-slot)",
          }}
        >
          <span className="mt-secondary">{l.calibrateHint}</span>
          <div className="mt-line">
            <input
              type="number"
              min="0"
              step="any"
              aria-label={l.calibrateInputPlaceholder}
              placeholder={l.calibrateInputPlaceholder}
              data-testid="miaotu-calibrate-input"
              value={realLengthText}
              onChange={(e) => setRealLengthText(e.target.value)}
            />
            <button
              type="button"
              className="mt-outline-btn"
              data-testid="miaotu-calibrate-apply"
              disabled={
                rawTwoPointDist <= 0 ||
                !Number.isFinite(Number(realLengthText)) ||
                Number(realLengthText) <= 0
              }
              onClick={() => {
                const target = Number(realLengthText);
                if (
                  rawTwoPointDist > 0 &&
                  Number.isFinite(target) &&
                  target > 0
                ) {
                  setScaleFactor(target / rawTwoPointDist);
                  setShowCalibrate(false);
                }
              }}
            >
              {l.calibrateApply}
            </button>
            {Math.abs(scaleFactor - 1) >= 1e-4 ? (
              <button
                type="button"
                className="mt-outline-btn"
                data-testid="miaotu-calibrate-reset"
                onClick={() => {
                  setScaleFactor(1);
                  setRealLengthText("");
                }}
              >
                {l.calibrateReset}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <Segments
        id="miaotu-measure-mode"
        label={l.measure}
        values={["distance", "polyline", "area", "count"]}
        current={kind}
        labels={l}
        onSelect={(value) => {
          setKind(value);
          clear();
        }}
      />
      <span className="mt-secondary">
        {canSnap ? l.measureHint : l.snapUnavailable}
      </span>

      <div className="mt-line mt-number">
        <output
          className="mt-grow"
          data-testid="miaotu-measure-reading"
          data-value={scaledValue(reading?.value ?? 0, kind)}
        >
          {formatAmount(scaledValue(reading?.value ?? 0, kind), kind)}
        </output>
        {kind !== "distance" && kind !== "count" && segmentCount > 0 ? (
          <span className="mt-secondary">
            {segmentCount} {l.segments}
          </span>
        ) : null}
      </div>

      {points.length > 0 && (
        <div className="mt-line">
          <button
            type="button"
            className="mt-grow mt-outline-btn"
            onClick={undo}
          >
            {l.undoPoint}
          </button>
          {kind !== "distance" && !done && measured ? (
            <button
              type="button"
              className="mt-grow mt-outline-btn"
              onClick={finish}
            >
              {l.finish}
            </button>
          ) : null}
          <button
            type="button"
            className="mt-grow mt-outline-btn"
            onClick={clear}
          >
            {l.clearCurrent}
          </button>
        </div>
      )}

      {measured && (
        <div className="mt-line">
          <input
            type="text"
            aria-label={l.category}
            placeholder={l.category}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
          <button
            type="button"
            className={hasExportSection ? "mt-outline-btn" : "mt-primary"}
            data-testid="miaotu-measure-record"
            disabled={!category.trim()}
            onClick={record}
          >
            {l.record}
          </button>
        </div>
      )}

      <TakeoffLedgerSection
        takeoffItems={takeoffItems}
        activeTakeoffId={activeTakeoffId}
        t={t}
        onSelectTakeoff={onSelectTakeoff}
        onToggleVerifyTakeoff={onToggleVerifyTakeoff}
      />

      {records.length > 0 && (
        <>
          <div className="mt-line mt-notebook">
            <strong style={{ fontSize: "12px" }}>{l.records}</strong>
            <span className="mt-number mt-grow">{records.length}</span>
            <InlineConfirmButton
              idleLabel={l.clear}
              confirmLabel={l.confirmAgain}
              testId="miaotu-measure-clear-btn"
              onConfirm={() => setRecords([])}
            />
          </div>
          <div className="mt-layer-list">
            {records.map((r, i) => (
              <div
                className="mt-line mt-ledger-row"
                key={i}
                data-testid={`miaotu-measure-row-${i}`}
                data-active={activeRecordIndex === i ? "true" : "false"}
                style={{ flexDirection: "row", padding: "4px 6px" }}
                onClick={() => focusMeasurementRecord(i)}
              >
                <span className="mt-truncate mt-grow">
                  {r.category} · {l[r.kind]}
                </span>
                <span className="mt-number">
                  {formatAmount(r.value, r.kind)}
                </span>
                <button
                  type="button"
                  aria-label={l.remove}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRecords(records.filter((_, n) => n !== i));
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <span className="mt-secondary">{l.totals}</span>
          {totals.map(([name, group]) => (
            <div
              key={name}
              className="mt-number"
              data-testid="miaotu-measure-total"
            >
              {name} × {group.count}
              {group.length || group.area ? " · " : ""}
              {[
                group.length ? formatAmount(group.length, "distance") : "",
                group.area ? formatAmount(group.area, "area") : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          ))}
        </>
      )}

      {hasExportSection ? (
        <div className="mt-line">
          <ActionMorphButton
            primary
            className="mt-grow"
            testId="miaotu-export-xlsx"
            idleLabel={l.xlsx}
            doneLabel={l.xlsxDone}
            disabled={busy}
            onAction={() =>
              run(() =>
                api.exportFromViewer({
                  kind: "table",
                  path,
                  ...(sessionId ? { sessionId } : {}),
                  format: "xlsx",
                  ...(takeoffItems.length > 0 ? { includeTakeoff: true } : {}),
                  ...(records.length > 0 ? { records } : {}),
                }),
              )
            }
          />
          <button
            type="button"
            className="mt-outline-btn"
            data-testid="miaotu-export-csv"
            disabled={busy}
            onClick={() =>
              void run(() =>
                api.exportFromViewer({
                  kind: "table",
                  path,
                  ...(sessionId ? { sessionId } : {}),
                  format: "csv",
                  ...(takeoffItems.length > 0 ? { includeTakeoff: true } : {}),
                  ...(records.length > 0 ? { records } : {}),
                }),
              ).catch(() => {})
            }
          >
            {l.csv}
          </button>
        </div>
      ) : null}

      {status}
    </Drawer>
  );
}

import type {
  MiaotuRpcApi,
  WorkspaceDrawingSummary,
} from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import {
  isCadDrawingPath,
  parseDshFileResourceAddress,
} from "../../shared/file-resource.ts";
import { EchoMark } from "../shell/styles.ts";
import {
  DeepDiveShimmer,
  UiDisclosureRow,
  UiDropZone,
  UiPathLabel,
} from "../shell/ui-kit.tsx";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extractDroppedDrawingPath(dt: DataTransfer | null): string | null {
  if (!dt) return null;
  for (const file of Array.from(dt.files ?? [])) {
    const nativePath = (file as File & { path?: unknown }).path;
    if (typeof nativePath === "string" && isCadDrawingPath(nativePath)) {
      return nativePath.trim();
    }
  }
  for (const mime of ["text/uri-list", "text/plain"]) {
    const raw = dt.getData?.(mime)?.trim();
    if (!raw) continue;
    const firstLine = raw.split(/\r?\n/)[0]?.trim() ?? "";
    if (!firstLine) continue;
    if (firstLine.startsWith("dsh-resource://")) {
      const parsed = parseDshFileResourceAddress(firstLine);
      if (parsed && !parsed.isRemoteHost && isCadDrawingPath(parsed.path)) {
        return parsed.path;
      }
    }
    if (firstLine.startsWith("file://")) {
      try {
        const decoded = decodeURIComponent(new URL(firstLine).pathname);
        if (isCadDrawingPath(decoded)) return decoded;
      } catch {}
    }
    if (isCadDrawingPath(firstLine)) return firstLine;
  }
  return null;
}

export interface EmptyStageProps {
  api?: MiaotuRpcApi | null;
  sessionId?: string;
  path: string;
  busy: boolean;
  showBusyShimmer: boolean;
  t: LocaleBundle;
  onChangePath: (next: string) => void;
  onOpenPath: (targetPath: string) => void;
}

export function SilentDepthsEmptyStage({
  api,
  sessionId,
  path,
  busy,
  showBusyShimmer,
  t,
  onChangePath,
  onOpenPath,
}: EmptyStageProps): React.ReactElement {
  const labels = t.sidebar;
  const zoneRef = React.useRef<HTMLDivElement>(null);
  const [drawings, setDrawings] = React.useState<WorkspaceDrawingSummary[]>([]);
  const [filter, setFilter] = React.useState("");
  const [manualOpen, setManualOpen] = React.useState(true);
  const [userToggledManual, setUserToggledManual] = React.useState(false);
  const [dragActive, setDragActive] = React.useState(false);
  const [dropRect, setDropRect] = React.useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  React.useEffect(() => {
    if (!api) return;
    let active = true;
    void api
      .viewerQuery({
        kind: "listWorkspaceDrawings",
        ...(sessionId ? { sessionId } : {}),
        limit: 24,
      })
      .then((res) => {
        if (!active || res.kind !== "listWorkspaceDrawings") return;
        setDrawings(res.drawings);
        if (!userToggledManual && res.drawings.length > 0 && !path.trim()) {
          setManualOpen(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [api, sessionId, userToggledManual, path]);

  const filtered = React.useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const list = needle
      ? drawings.filter(
          (d) =>
            d.name.toLowerCase().includes(needle) ||
            d.displayPath.toLowerCase().includes(needle),
        )
      : drawings;
    return list.slice(0, 8);
  }, [drawings, filter]);

  const lastDropDataRef = React.useRef<string | null>(null);

  return (
    <div className="mt-empty-stage" data-testid="miaotu-empty-stage">
      <svg
        width="380"
        height="380"
        viewBox="0 0 380 380"
        fill="none"
        aria-hidden="true"
        className="mt-sonar-backdrop"
      >
        <circle
          cx="190"
          cy="190"
          r="64"
          stroke="var(--dsw-alias-state-business-primary, #539CFA)"
          strokeWidth="0.8"
        />
        <circle
          cx="190"
          cy="190"
          r="122"
          stroke="var(--dsw-alias-state-business-primary, #539CFA)"
          strokeWidth="0.8"
          strokeDasharray="4 4"
        />
        <circle
          cx="190"
          cy="190"
          r="178"
          stroke="var(--dsw-alias-state-business-primary, #539CFA)"
          strokeWidth="0.8"
        />
        <line
          x1="12"
          y1="190"
          x2="368"
          y2="190"
          stroke="var(--dsw-alias-label-tertiary, #81858C)"
          strokeWidth="0.6"
        />
        <line
          x1="190"
          y1="12"
          x2="190"
          y2="368"
          stroke="var(--dsw-alias-label-tertiary, #81858C)"
          strokeWidth="0.6"
        />
      </svg>

      <div
        ref={zoneRef}
        className="mt-sonar-dropzone"
        data-testid="miaotu-empty-dropzone"
        data-drag-active={dragActive ? "true" : "false"}
        onDragEnter={(event) => {
          event.preventDefault();
          setDragActive(true);
          const r = zoneRef.current?.getBoundingClientRect();
          if (r && r.width > 0 && r.height > 0) {
            setDropRect({
              left: r.left,
              top: r.top,
              width: r.width,
              height: r.height,
            });
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          lastDropDataRef.current = extractDroppedDrawingPath(
            event.dataTransfer,
          );
        }}
        onDragLeave={(event) => {
          if (!zoneRef.current?.contains(event.relatedTarget as Node)) {
            setDragActive(false);
            setDropRect(null);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          setDropRect(null);
          const dropped =
            extractDroppedDrawingPath(event.dataTransfer) ??
            lastDropDataRef.current;
          if (dropped && api && !busy) {
            onChangePath(dropped);
            onOpenPath(dropped);
          }
        }}
      >
        <EchoMark size={38} tone="artwork" />
        <strong className="mt-empty-title" data-testid="miaotu-empty-headline">
          {showBusyShimmer ? (
            <DeepDiveShimmer active>{labels.rendering}</DeepDiveShimmer>
          ) : (
            labels.emptyTitle
          )}
        </strong>
        <p className="mt-secondary" style={{ margin: 0 }}>
          {api ? labels.emptyHint : labels.noRpc}
        </p>
      </div>

      {dragActive && dropRect && api ? (
        <UiDropZone
          rect={dropRect}
          icon={<EchoMark size={24} tone="artwork" />}
          label={labels.dropHint}
          quiet
          onDrop={() => {
            setDragActive(false);
            setDropRect(null);
            if (lastDropDataRef.current && !busy) {
              onChangePath(lastDropDataRef.current);
              onOpenPath(lastDropDataRef.current);
            }
          }}
        />
      ) : null}

      {api && drawings.length > 0 ? (
        <div className="mt-quick-files" data-testid="miaotu-workspace-drawings">
          <div className="mt-line" style={{ justifyContent: "space-between" }}>
            <span className="mt-secondary">{labels.workspaceFiles}</span>
            <span className="mt-number mt-secondary">{drawings.length}</span>
          </div>
          {drawings.length > 4 ? (
            <input
              type="search"
              aria-label={labels.filterWorkspace}
              placeholder={labels.filterWorkspace}
              value={filter}
              data-testid="miaotu-workspace-filter"
              onChange={(e) => setFilter(e.target.value)}
            />
          ) : null}
          {filtered.map((item) => {
            const hasActivity =
              item.takeoffCount > 0 ||
              item.openAuditIssueCount > 0 ||
              item.hasOriginalBackup;
            return (
              <button
                key={item.path}
                type="button"
                className="mt-quick-file-btn"
                data-testid={`miaotu-quick-file-${item.name}`}
                disabled={busy}
                onClick={() => {
                  onChangePath(item.path);
                  onOpenPath(item.path);
                }}
              >
                <span className="mt-quick-file-main">
                  <EchoMark size={14} tone="mono" />
                  <UiPathLabel path={item.displayPath} />
                  {item.takeoffCount > 0 ? (
                    <span className="mt-count-pip">
                      {labels.hasTakeoffBadge} {item.takeoffCount}
                    </span>
                  ) : item.openAuditIssueCount > 0 ? (
                    <span className="mt-count-pip warn">
                      {labels.hasAuditBadge} {item.openAuditIssueCount}
                    </span>
                  ) : hasActivity ? (
                    <span className="mt-count-pip">
                      {labels.hasBackupBadge}
                    </span>
                  ) : null}
                </span>
                <span className="mt-number mt-secondary">
                  {formatFileSize(item.bytes)}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {api ? (
        <div className="mt-quick-files">
          <UiDisclosureRow
            testId="miaotu-manual-path-disclosure"
            icon={<EchoMark size={13} tone="mono" />}
            title={labels.manualPathToggle}
            open={manualOpen}
            expandable
            onToggle={() => {
              setUserToggledManual(true);
              setManualOpen((prev) => !prev);
            }}
          >
            <form
              className="mt-line"
              onSubmit={(event) => {
                event.preventDefault();
                if (path.trim() && !busy) onOpenPath(path.trim());
              }}
            >
              <input
                type="text"
                aria-label={labels.pathPlaceholder}
                placeholder={labels.pathPlaceholder}
                value={path}
                data-testid="miaotu-drawing-path"
                onChange={(e) => onChangePath(e.target.value)}
              />
              <button
                type="submit"
                className="mt-primary"
                disabled={busy || !path.trim()}
              >
                {labels.open}
              </button>
            </form>
          </UiDisclosureRow>
        </div>
      ) : null}
    </div>
  );
}

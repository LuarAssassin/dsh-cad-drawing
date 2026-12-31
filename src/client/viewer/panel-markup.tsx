import type {
  AuditIssueStatus,
  LedgerAnnotation,
  LedgerAuditIssue,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { ViewerTools } from "./use-viewer-tools.ts";
import type { DrawerProps } from "./viewer-drawer.tsx";
import * as React from "react";
import { InlineConfirmButton } from "../shell/ui-kit.tsx";
import { Drawer, Segments } from "./viewer-drawer.tsx";

function markSummaryText(mark: ViewerMarkup): string {
  if (mark.kind === "text") return mark.text;
  return `[${Math.round(mark.a[0])}, ${Math.round(mark.a[1])}]`;
}

function resolveMarkAuthor(
  mark: ViewerMarkup,
  ledgerAnnotations: readonly LedgerAnnotation[],
): "human" | "agent" {
  for (const ann of ledgerAnnotations) {
    if (ann.kind !== mark.kind) continue;
    const p0 = ann.points[0];
    if (!p0) continue;
    if (
      Math.abs(p0[0] - mark.a[0]) < 1e-3 &&
      Math.abs(p0[1] - mark.a[1]) < 1e-3
    ) {
      return ann.author;
    }
  }
  return "human";
}

export function PanelMarkup({
  tools,
  auditIssues = [],
  ledgerAnnotations = [],
  activeAuditId,
  onSelectAuditIssue,
  onRuleAuditIssue,
  onFocusMark,
  t,
  onClose,
  onReduceMarks,
  onExport,
}: DrawerProps & {
  tools: ViewerTools;
  auditIssues?: readonly LedgerAuditIssue[];
  ledgerAnnotations?: readonly LedgerAnnotation[];
  activeAuditId?: string | null;
  onSelectAuditIssue?: (issue: LedgerAuditIssue | null, index: number) => void;
  onRuleAuditIssue?: (
    issue: LedgerAuditIssue,
    status: AuditIssueStatus,
  ) => void;
  onFocusMark?: (mark: ViewerMarkup) => void;
  onReduceMarks?: () => void;
  onExport: () => void;
}) {
  const l = t.sidebar;
  const { mark, setMark, marks, setMarks, text, setText } = tools;
  const openIssueCount = auditIssues.filter((i) => i.status === "open").length;

  return (
    <Drawer
      name="markup"
      title={l.markupDrawerTitle}
      t={t}
      onClose={onClose}
      extra={
        marks.length > 0 ? (
          <span data-testid="miaotu-mark-count">{marks.length}</span>
        ) : undefined
      }
    >
      <Segments
        id="miaotu-markup-mode"
        label={l.markup}
        values={["cloud", "arrow", "text"]}
        current={mark}
        labels={l}
        onSelect={setMark}
      />
      {mark === "text" ? (
        <input
          type="text"
          data-testid="miaotu-mark-text"
          placeholder={l.textHint}
          aria-label={l.textHint}
          maxLength={256}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <span className="mt-secondary">{l.dragHint}</span>
      )}

      {auditIssues.length > 0 ? (
        <>
          <div
            className="mt-line mt-notebook"
            style={{ justifyContent: "space-between" }}
          >
            <strong style={{ fontSize: "12px" }}>{l.auditLedger}</strong>
            <span
              className="mt-number mt-secondary"
              data-testid="miaotu-audit-count"
            >
              {openIssueCount}/{auditIssues.length}
            </span>
          </div>
          <div className="mt-layer-list" data-testid="miaotu-audit-list">
            {auditIssues.map((issue, idx) => {
              const isActive = activeAuditId === issue.id;
              const dotColor =
                issue.severity === "error"
                  ? "#FF5C6B"
                  : issue.severity === "warning"
                    ? "#FBBF24"
                    : "#38BDF8";
              return (
                <div
                  key={issue.id}
                  className="mt-ledger-row"
                  data-testid={`miaotu-audit-row-${issue.id}`}
                  data-active={isActive ? "true" : "false"}
                  style={{ opacity: issue.status === "dismissed" ? 0.55 : 1 }}
                  onClick={() =>
                    onSelectAuditIssue?.(isActive ? null : issue, idx + 1)
                  }
                >
                  <div
                    className="mt-line"
                    style={{ justifyContent: "space-between" }}
                  >
                    <span className="mt-line mt-truncate" style={{ flex: 1 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: "50%",
                          background: dotColor,
                          flexShrink: 0,
                        }}
                      />
                      <span className="mt-number" style={{ fontWeight: 600 }}>
                        #{idx + 1}
                      </span>
                      <span className="mt-truncate" style={{ fontWeight: 500 }}>
                        {issue.kind}
                      </span>
                    </span>
                    <span
                      className="mt-line"
                      style={{ gap: 3 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="mt-outline-btn"
                        aria-pressed={issue.status === "confirmed"}
                        data-testid={`miaotu-audit-confirm-${issue.id}`}
                        onClick={() =>
                          onRuleAuditIssue?.(
                            issue,
                            issue.status === "confirmed" ? "open" : "confirmed",
                          )
                        }
                        style={{
                          height: 21,
                          minHeight: 21,
                          padding: "0 6px",
                          fontSize: 10.5,
                        }}
                      >
                        {issue.status === "confirmed"
                          ? l.issueConfirmed
                          : l.confirmIssue}
                      </button>
                      <button
                        type="button"
                        className="mt-outline-btn"
                        aria-pressed={issue.status === "dismissed"}
                        data-testid={`miaotu-audit-dismiss-${issue.id}`}
                        onClick={() =>
                          onRuleAuditIssue?.(
                            issue,
                            issue.status === "dismissed" ? "open" : "dismissed",
                          )
                        }
                        style={{
                          height: 21,
                          minHeight: 21,
                          padding: "0 6px",
                          fontSize: 10.5,
                        }}
                      >
                        {issue.status === "dismissed"
                          ? l.issueDismissed
                          : l.dismissIssue}
                      </button>
                    </span>
                  </div>
                  <div className="mt-secondary" style={{ fontSize: "11px" }}>
                    {issue.summary}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      {marks.length > 0 ? (
        <>
          <div
            className="mt-line mt-notebook"
            style={{ justifyContent: "space-between" }}
          >
            <strong style={{ fontSize: "12px" }}>{l.redlineList}</strong>
            <div className="mt-line" style={{ gap: 4 }}>
              <button
                type="button"
                className="mt-outline-btn"
                onClick={() => {
                  setMarks(marks.slice(0, -1));
                  onReduceMarks?.();
                }}
                style={{
                  height: 22,
                  minHeight: 22,
                  padding: "0 7px",
                  fontSize: 11,
                }}
              >
                {l.undo}
              </button>
              <InlineConfirmButton
                idleLabel={l.clear}
                confirmLabel={l.confirmAgain}
                testId="miaotu-markup-clear-btn"
                onConfirm={() => {
                  setMarks([]);
                  onReduceMarks?.();
                }}
              />
            </div>
          </div>

          <div className="mt-layer-list" data-testid="miaotu-redline-list">
            {marks.map((item, i) => {
              const author = resolveMarkAuthor(item, ledgerAnnotations);
              return (
                <div
                  key={i}
                  className="mt-line mt-ledger-row"
                  data-testid={`miaotu-mark-row-${i}`}
                  style={{ flexDirection: "row", padding: "4px 6px" }}
                  onClick={() => onFocusMark?.(item)}
                >
                  <span className="mt-count-pip">
                    {author === "agent" ? l.authorAgent : l.authorHuman}
                  </span>
                  <span className="mt-truncate mt-grow">
                    {l[item.kind]} · {markSummaryText(item)}
                  </span>
                  <button
                    type="button"
                    aria-label={`${l.remove} #${i + 1}`}
                    data-testid={`miaotu-mark-remove-${i}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = marks.filter((_, idx) => idx !== i);
                      setMarks(next);
                      if (next.length === 0) onReduceMarks?.();
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      {marks.length > 0 || auditIssues.length > 0 ? (
        <button type="button" className="mt-primary" onClick={onExport}>
          {l.markedPdf}
        </button>
      ) : null}
    </Drawer>
  );
}

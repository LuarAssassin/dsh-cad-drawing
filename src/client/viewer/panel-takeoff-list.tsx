import type { LedgerTakeoffItem } from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import { IceCobaltCheckIcon } from "../shell/ui-kit.tsx";

function AmberPendingIcon(): React.ReactElement {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <circle
        cx="8"
        cy="8"
        r="6.2"
        stroke="#FBBF24"
        strokeWidth="1.4"
        strokeDasharray="2.5 2"
      />
      <circle cx="8" cy="8" r="2.1" fill="#FBBF24" />
    </svg>
  );
}

export function TakeoffLedgerSection(props: {
  takeoffItems: readonly LedgerTakeoffItem[];
  activeTakeoffId?: string | null;
  t: LocaleBundle;
  onSelectTakeoff?: (item: LedgerTakeoffItem | null) => void;
  onToggleVerifyTakeoff?: (item: LedgerTakeoffItem) => void;
}): React.ReactElement | null {
  const {
    takeoffItems,
    activeTakeoffId,
    t,
    onSelectTakeoff,
    onToggleVerifyTakeoff,
  } = props;
  if (takeoffItems.length === 0) return null;
  const l = t.sidebar;
  const verifiedCount = takeoffItems.filter((i) => i.verifiedByHuman).length;

  return (
    <>
      <div
        className="mt-line mt-notebook"
        style={{ justifyContent: "space-between" }}
      >
        <strong style={{ fontSize: "12px" }}>{l.takeoffLedger}</strong>
        <span
          className="mt-number mt-secondary"
          data-testid="miaotu-takeoff-progress"
        >
          {l.verifiedProgress} {verifiedCount}/{takeoffItems.length}
        </span>
      </div>
      <div className="mt-layer-list" data-testid="miaotu-takeoff-list">
        {takeoffItems.map((item) => {
          const isActive = activeTakeoffId === item.id;
          return (
            <div
              key={item.id}
              className="mt-ledger-row"
              data-testid={`miaotu-takeoff-row-${item.id}`}
              data-active={isActive ? "true" : "false"}
              onClick={() => onSelectTakeoff?.(isActive ? null : item)}
            >
              <div
                className="mt-line"
                style={{ justifyContent: "space-between" }}
              >
                <span className="mt-line mt-truncate" style={{ flex: 1 }}>
                  {item.verifiedByHuman ? (
                    <IceCobaltCheckIcon size={13} />
                  ) : (
                    <AmberPendingIcon />
                  )}
                  <span className="mt-truncate" style={{ fontWeight: 500 }}>
                    {item.name}
                  </span>
                </span>
                <strong
                  className="mt-number"
                  style={{
                    color: item.verifiedByHuman
                      ? "var(--mt-accent)"
                      : "var(--dsw-alias-label-primary, currentColor)",
                  }}
                >
                  {item.quantity.toLocaleString()} {item.unit}
                </strong>
              </div>
              {isActive ? (
                <div
                  className="mt-formula-box"
                  data-testid={`miaotu-takeoff-formula-${item.id}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="mt-truncate" title={item.formula}>
                    {item.formula} ({item.sourceHandles.length})
                  </span>
                  <button
                    type="button"
                    className="mt-outline-btn"
                    data-testid={`miaotu-takeoff-verify-${item.id}`}
                    onClick={() => onToggleVerifyTakeoff?.(item)}
                    style={{
                      height: 22,
                      minHeight: 22,
                      padding: "0 7px",
                      fontSize: 11,
                    }}
                  >
                    {item.verifiedByHuman ? l.verifiedDone : l.markVerified}
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

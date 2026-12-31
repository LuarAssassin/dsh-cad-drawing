import type { ViewerTools } from "./use-viewer-tools.ts";
import type { DrawerProps } from "./viewer-drawer.tsx";
import * as React from "react";
import { Drawer, Segments } from "./viewer-drawer.tsx";

export function SidebarMarkup({
  tools,
  t,
  onClose,
  onReduceMarks,
  onExport,
}: DrawerProps & {
  tools: ViewerTools;
  onReduceMarks?: () => void;
  onExport: () => void;
}) {
  const l = t.sidebar;
  const { mark, setMark, marks, setMarks, text, setText } = tools;
  return (
    <Drawer
      name="markup"
      title={l.markup}
      t={t}
      onClose={onClose}
      extra={
        marks.length > 0 ? (
          <span data-testid="miaotu-mark-count">{marks.length}</span>
        ) : undefined
      }
    >
      <Segments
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
      {marks.length > 0 ? (
        <>
          <div className="mt-line">
            <button
              type="button"
              className="mt-grow"
              onClick={() => {
                setMarks(marks.slice(0, -1));
                onReduceMarks?.();
              }}
            >
              {l.undo}
            </button>
            <button
              type="button"
              className="mt-grow"
              onClick={() => {
                setMarks([]);
                onReduceMarks?.();
              }}
            >
              {l.clear}
            </button>
          </div>
          <button type="button" className="mt-primary" onClick={onExport}>
            {l.markedPdf}
          </button>
        </>
      ) : null}
    </Drawer>
  );
}

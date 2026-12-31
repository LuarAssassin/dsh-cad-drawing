import type { MiaotuRpcApi, SearchMatch } from "../../shared/types.ts";
import type { DrawerProps } from "./viewer-drawer.tsx";
import * as React from "react";
import { DeepDiveShimmer } from "../shell/ui-kit.tsx";
import { Drawer } from "./viewer-drawer.tsx";

interface Props extends DrawerProps {
  path: string;
  layout?: string;
  api: MiaotuRpcApi;
  onFocus: (match: SearchMatch | undefined) => void;
}

const limit = 100;

export function PanelSearch({ path, layout, api, t, onClose, onFocus }: Props) {
  const l = t.sidebar;
  const [query, setQuery] = React.useState("");
  const [matches, setMatches] = React.useState<SearchMatch[]>([]);
  const [total, setTotal] = React.useState(0);
  const [index, setIndex] = React.useState(0);
  const [offset, setOffset] = React.useState(0);
  const [attempt, setAttempt] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const selected = React.useRef<HTMLButtonElement>(null);
  const focus = React.useRef(onFocus);
  React.useLayoutEffect(() => {
    focus.current = onFocus;
  });
  React.useEffect(() => {
    if (!query.trim()) return;
    setError("");
    let current = true;
    const timer = setTimeout(
      async () => {
        try {
          const result = await api.viewerQuery({
            kind: "search",
            path,
            layout,
            query: query.trim(),
            offset,
            limit,
          });
          if (!current || result.kind !== "search") return;
          setMatches(result.matches);
          setTotal(result.totalMatches);
        } catch (err) {
          if (current)
            setError(err instanceof Error ? err.message : String(err));
        } finally {
          if (current) setBusy(false);
        }
      },
      offset ? 0 : 220,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, path, layout, offset, attempt, api]);

  const hit = matches[index - offset];
  React.useEffect(() => {
    focus.current(hit);
    selected.current?.scrollIntoView({ block: "nearest" });
  }, [hit]);

  function jump(next: number) {
    if (!total || busy) return;
    const i = (next + total) % total;
    if (i === index) {
      onFocus(hit);
      return;
    }
    if (i < offset || i >= offset + matches.length) {
      setBusy(true);
      setMatches([]);
      const nextOffset = Math.floor(i / limit) * limit;
      if (nextOffset === offset) setAttempt((value) => value + 1);
      else setOffset(nextOffset);
    }
    setIndex(i);
  }

  return (
    <Drawer
      name="search"
      title={l.search}
      t={t}
      onClose={onClose}
      extra={
        <span className="mt-line" style={{ gap: 4 }}>
          <span data-testid="miaotu-search-count">
            {total ? index + 1 : 0} / {total}
          </span>
          {total > 0 ? <span>{l.searchEchoes}</span> : null}
        </span>
      }
    >
      <input
        type="search"
        data-testid="miaotu-search-input"
        aria-label={l.searchHint}
        placeholder={l.searchHint}
        value={query}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setQuery(next);
          setBusy(Boolean(next.trim()));
          setIndex(0);
          setOffset(0);
          setMatches([]);
          setTotal(0);
          setError("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing)
            jump(index + (event.shiftKey ? -1 : 1));
        }}
      />
      <div className="mt-line">
        {(["prev", "next"] as const).map((key, i) => (
          <button
            className="mt-grow mt-outline-btn"
            key={key}
            type="button"
            data-testid={`miaotu-search-${key}`}
            disabled={busy || !total}
            onClick={() => jump(index + (i ? 1 : -1))}
          >
            {l[key]}
          </button>
        ))}
      </div>
      {error ? (
        <div role="alert">{error}</div>
      ) : busy ? (
        <span style={{ fontSize: "11.5px" }}>
          <DeepDiveShimmer active>{l.searching}</DeepDiveShimmer>
        </span>
      ) : query.trim() && !total ? (
        <span className="mt-secondary">{l.emptySearch}</span>
      ) : null}
      <div className="mt-layer-list">
        {matches.map(({ text, layer, sheetIndex }, i) => (
          <button
            key={i + offset}
            type="button"
            className="mt-hit"
            ref={index === offset + i ? selected : null}
            aria-pressed={index === offset + i}
            onClick={() => jump(i + offset)}
          >
            <span className="mt-number mt-secondary">{offset + i + 1}</span>
            <span className="mt-grow mt-truncate" title={text}>
              {text}
              <small className="mt-secondary mt-truncate">{layer}</small>
            </span>
            <span className="mt-number">
              {sheetIndex === null ? l.all : `#${sheetIndex}`}
            </span>
          </button>
        ))}
      </div>
    </Drawer>
  );
}

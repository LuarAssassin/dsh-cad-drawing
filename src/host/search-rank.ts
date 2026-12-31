import type { CliSearchMatch, CliSearchResult } from "../shared/cli-types.ts";
import type { CliRunner } from "./cli-runner.ts";

const CLI_SEARCH_PAGE_SIZE = 500;
const MAX_BROAD_RANK_WINDOW = 2000;

const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/u;
const ENG_SIGNAL_RE = /[Φ±°⌀×÷=:/：、，。；]|GB\/?T|ISO|DIN|JIS/iu;
const PURE_PUNCT_RE = /^[\s.,;:!?'"()[\]{}<>/\\|+\-*=_~`@#$%^&]+$/u;
const SINGLE_ASCII_RE = /^[A-Z0-9]$/i;
const SHORT_GRID_INT_RE = /^\d{1,2}$/;
const BARE_NUMBER_RE = /^[+-]?\d+(?:\.\d+)?$/;
const BORDER_LAYER_RE = /图框|border|frame/iu;

export function isBroadScanQuery(query: string, isRegex: boolean): boolean {
  if (!isRegex) return false;
  try {
    const re = new RegExp(query, "i");
    return re.test("10") && re.test("AB") && re.test("技术要求");
  } catch {
    return false;
  }
}

export function classifySearchMatchTier(match: CliSearchMatch): 0 | 1 | 2 | 3 {
  const trimmed = match.text.trim();
  if (!trimmed || PURE_PUNCT_RE.test(trimmed)) return 3;
  const charCount = Array.from(trimmed).length;
  if (SINGLE_ASCII_RE.test(trimmed) || SHORT_GRID_INT_RE.test(trimmed)) {
    return 3;
  }
  if (BORDER_LAYER_RE.test(match.layer) && charCount <= 2) {
    return 3;
  }
  if (BARE_NUMBER_RE.test(trimmed)) {
    return 2;
  }
  if (
    CJK_RE.test(trimmed) ||
    ENG_SIGNAL_RE.test(trimmed) ||
    (charCount >= 6 && /[A-Z]/i.test(trimmed) && /\d/.test(trimmed))
  ) {
    return 0;
  }
  return 1;
}

export function rankBroadSearchMatches(
  matches: readonly CliSearchMatch[],
): CliSearchMatch[] {
  return matches
    .map((item, idx) => ({
      item,
      idx,
      tier: classifySearchMatchTier(item),
      charLen: Array.from(item.text.trim()).length,
    }))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.charLen !== b.charLen) return a.charLen - b.charLen;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export interface SearchWithNextOffset extends CliSearchResult {
  next_offset: number | null;
  source_file: string;
}

function buildSearchArgs(
  file: string,
  input: {
    query: string;
    regex?: boolean;
    layers?: string[];
    sheet?: number;
    offset?: number;
    limit?: number;
    layout?: string;
  },
): string[] {
  const args = ["search", file, "--query", input.query];
  if (input.regex) args.push("--regex");
  for (const layer of input.layers ?? []) args.push("--layer", layer);
  if (input.sheet !== undefined) args.push("--sheet", String(input.sheet));
  if (input.offset !== undefined) args.push("--offset", String(input.offset));
  if (input.limit !== undefined) args.push("--limit", String(input.limit));
  if (input.layout) args.push("--layout", input.layout);
  return args;
}

export async function executeRankedCadSearch(
  cliRunner: CliRunner,
  file: string,
  input: {
    query: string;
    regex?: boolean;
    layers?: string[];
    sheet?: number;
    offset?: number;
    limit?: number;
    layout?: string;
  },
  options: { signal?: AbortSignal; cwd?: string },
): Promise<SearchWithNextOffset> {
  const requestedOffset = input.offset ?? 0;
  const requestedLimit = input.limit ?? 50;

  if (
    !isBroadScanQuery(input.query, Boolean(input.regex)) ||
    requestedOffset >= MAX_BROAD_RANK_WINDOW
  ) {
    const res = await cliRunner.runJson<CliSearchResult>(
      buildSearchArgs(file, input),
      options,
    );
    const nextOffset = res.offset + res.matches.length;
    return {
      ...res,
      next_offset: nextOffset < res.total_matches ? nextOffset : null,
      source_file: file,
    };
  }

  const firstPage = await cliRunner.runJson<CliSearchResult>(
    buildSearchArgs(file, {
      ...input,
      offset: 0,
      limit: CLI_SEARCH_PAGE_SIZE,
    }),
    options,
  );

  const collected: CliSearchMatch[] = [...firstPage.matches];
  let totalElapsedMs = firstPage.elapsed_ms;
  const cap = Math.min(firstPage.total_matches, MAX_BROAD_RANK_WINDOW);

  while (
    collected.length < cap &&
    firstPage.matches.length === CLI_SEARCH_PAGE_SIZE
  ) {
    const page = await cliRunner.runJson<CliSearchResult>(
      buildSearchArgs(file, {
        ...input,
        offset: collected.length,
        limit: Math.min(CLI_SEARCH_PAGE_SIZE, cap - collected.length),
      }),
      options,
    );
    totalElapsedMs += page.elapsed_ms;
    if (page.matches.length === 0) break;
    collected.push(...page.matches);
    if (page.matches.length < CLI_SEARCH_PAGE_SIZE) break;
  }

  const ranked = rankBroadSearchMatches(collected);
  const sliced = ranked.slice(
    requestedOffset,
    requestedOffset + requestedLimit,
  );
  const nextOffset = requestedOffset + sliced.length;

  return {
    ...firstPage,
    elapsed_ms: Number(totalElapsedMs.toFixed(2)),
    offset: requestedOffset,
    limit: requestedLimit,
    matches: sliced,
    next_offset:
      sliced.length > 0 && nextOffset < firstPage.total_matches
        ? nextOffset
        : null,
    source_file: file,
  };
}

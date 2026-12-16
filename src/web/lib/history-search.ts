import { scopeKey } from '../../shared/workspace-scope';
import type { HistoryPreview, ThreadSummary } from '../../shared/types';
import { api, HttpError } from './api';

export interface HistoryHit {
  thread: ThreadSummary;
  before: string;
  match: string;
  after: string;
  turnId?: string;
  cursor?: string;
  query: string;
}

export function turnText(turn: HistoryPreview['turns'][number]) {
  return turn.items
    .flatMap((item) => [
      item.text,
      item.command,
      item.error,
      ...(item.changes ?? []).map((change) => change.path),
    ])
    .concat(turn.error)
    .filter(Boolean)
    .join('\n');
}

export function matchingExcerpt(text: string, query: string, surrounding = 42) {
  if (!query) return;
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(literal, 'iu').exec(text);
  if (!found) return;
  const start = found.index;
  const end = start + found[0].length;
  return {
    before: (start > surrounding ? '…' : '') + text.slice(Math.max(0, start - surrounding), start),
    match: found[0],
    after:
      text.slice(end, end + surrounding * 2) + (text.length > end + surrounding * 2 ? '…' : ''),
  };
}

// Run one request at a time and keep no persistent index.
export async function searchHistory(
  scopes: string[],
  query: string,
  signal: AbortSignal,
  progress: (hits: HistoryHit[], scanned: number) => void,
) {
  const results: HistoryHit[] = [];
  const seen = new Set<string>();
  let partial = false;
  const requestSignal = () => AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  function failed(error: unknown) {
    signal.throwIfAborted();
    if (error instanceof HttpError && error.authenticationRequired) throw error;
    partial = true;
  }
  function publish() {
    signal.throwIfAborted();
    progress([...results], seen.size);
  }
  for (const scope of scopes) {
    let next: string | undefined;
    const pages = new Set<string>();
    do {
      signal.throwIfAborted();
      if (next && pages.has(next)) {
        partial = true;
        break;
      }
      if (next) pages.add(next);
      try {
        const list = await api.threads(scope, next, false, requestSignal());
        signal.throwIfAborted();
        next = list.nextCursor ?? undefined;
        for (const thread of list.data) {
          if (
            scopeKey(thread.projectId) !== scope ||
            seen.has(thread.id) ||
            thread.archived ||
            thread.historyVisible === false
          )
            continue;
          seen.add(thread.id);
          let cursor: string | undefined;
          const cursors = new Set<string>();
          const turns = new Set<string>();
          try {
            do {
              signal.throwIfAborted();
              if (cursor && cursors.has(cursor)) {
                partial = true;
                break;
              }
              if (cursor) cursors.add(cursor);
              const page = await api.historyPreview(thread.id, cursor, requestSignal());
              signal.throwIfAborted();
              if (page.id !== thread.id || page.projectId !== thread.projectId || page.archived) {
                partial = true;
                break;
              }
              if (page.historyTruncated) partial = true;
              if (!cursor) {
                const title = matchingExcerpt(thread.title, query);
                if (title) results.push({ thread, ...title, query });
              }
              for (const turn of [...page.turns].reverse()) {
                if (results.length >= 100) break;
                if (turns.has(turn.id)) continue;
                turns.add(turn.id);
                const found = matchingExcerpt(turnText(turn), query);
                if (found) results.push({ thread, ...found, turnId: turn.id, cursor, query });
              }
              publish();
              if (results.length >= 100) return true;
              cursor = page.history?.olderCursor ?? undefined;
            } while (cursor);
          } catch (error) {
            failed(error);
            publish();
          }
        }
      } catch (error) {
        failed(error);
        break;
      }
    } while (next);
  }
  return partial;
}

import { useEffect, useRef, useState } from 'react';
import { Columns2, Check, Search } from 'lucide-react';
import type { ThreadSummary, ThreadView, Project, HistoryPreview } from '../../shared/types';
import { UNASSIGNED_SCOPE } from '../../shared/workspace-scope';
import { t } from '../i18n';
import { api, HttpError } from '../lib/api';
import { matchingExcerpt, searchHistory, turnText, type HistoryHit } from '../lib/history-search';
import { Button } from './ui/button';
import { Status } from './Status';
import { formatTurnDuration } from '../lib/turn-timing';
import { formatTokenCount } from '../lib/context-usage';
import './task-board.css';

export interface BoardProps {
  threads: ThreadSummary[];
  current?: ThreadView;
  projects: Project[];
  offline: boolean;
  onSelect: (thread: ThreadSummary) => void;
}
function state(thread: ThreadSummary) {
  if (thread.pendingApprovalCount || thread.status === 'waitingApproval') return 'waitingApproval';
  if (thread.pendingQuestionCount || thread.pendingActionCount) return 'waitingInput';
  return thread.status === 'idle' ? (thread.lastTurnStatus ?? 'idle') : thread.status;
}
function category(thread: ThreadSummary) {
  switch (state(thread)) {
    case 'waitingApproval':
    case 'waitingInput':
      return 'attention';
    case 'running':
      return 'running';
    case 'failed':
    case 'interrupted':
    case 'unknown':
      return 'problem';
    default:
      return 'recent';
  }
}
function RunMetrics({ thread }: { thread: ThreadView }) {
  const closed = thread.turns.filter((turn) =>
    ['failed', 'interrupted', 'completed'].includes(turn.status),
  );
  const totals = (
    field: 'durationMs' | 'totalTokens' | 'outputTokens',
    format: (value: number) => string | undefined,
  ) => {
    const values = closed
      .map((turn) => turn[field])
      .filter((v): v is number => v !== undefined && Number.isSafeInteger(v) && v >= 0);
    return values.length
      ? format(values.reduce((a, b) => a + b, 0)) +
          ' · ' +
          t('sidebar:reportCount', { n: values.length })
      : t('common:not_reported');
  };
  const model = thread.tokenUsage?.model;
  return (
    <details className="run-metrics">
      <summary>{t('sidebar:metrics', { n: thread.turns.length })}</summary>
      <div>
        <span>
          {t('common:completed')} {closed.filter((turn) => turn.status === 'completed').length}
        </span>
        <span>
          {t('common:failed')} {closed.filter((turn) => turn.status === 'failed').length}
        </span>
        <span>
          {t('common:interrupted')} {closed.filter((turn) => turn.status === 'interrupted').length}
        </span>
      </div>
      <dl>
        <dt>{t('sidebar:lastModel')}</dt>
        <dd>{model || t('common:not_reported')}</dd>
        <dt>{t('sidebar:runTime')}</dt>
        <dd>{totals('durationMs', formatTurnDuration)}</dd>
        <dt>{t('sidebar:runTokens')}</dt>
        <dd>{totals('totalTokens', formatTokenCount)}</dd>
        <dt>{t('sidebar:outputTokens')}</dt>
        <dd>{totals('outputTokens', formatTokenCount)}</dd>
      </dl>
    </details>
  );
}
function Excerpt({ text, query }: { text: string; query?: string }) {
  const match = query && matchingExcerpt(text, query, 240);
  return (
    <pre>
      {match ? (
        <>
          {match.before}
          <mark>{match.match}</mark>
          {match.after}
        </>
      ) : (
        text.slice(0, 16000) + (text.length > 16000 ? '…' : '')
      )}
    </pre>
  );
}
function stats(turn: HistoryPreview['turns'][number]) {
  return [
    formatTurnDuration(turn.durationMs),
    turn.totalTokens === undefined ? undefined : formatTokenCount(turn.totalTokens) + ' tokens',
  ]
    .filter(Boolean)
    .join(' · ');
}
function SessionPane({
  thread,
  onSelect,
  hit,
  onAccessLost,
}: {
  thread: ThreadSummary;
  onSelect: BoardProps['onSelect'];
  hit?: HistoryHit;
  onAccessLost: () => void;
}) {
  const [view, setView] = useState<HistoryPreview | ThreadView>();
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  useEffect(() => {
    const control = new AbortController();
    let timer: number | undefined;
    async function update() {
      const signal = AbortSignal.any([control.signal, AbortSignal.timeout(20000)]);
      try {
        const result = hit
          ? await api.historyPreview(thread.id, hit.cursor, signal)
          : await api.thread(thread.id, signal);
        if (control.signal.aborted) return;
        if (
          result.id !== thread.id ||
          result.projectId !== thread.projectId ||
          Boolean(result.archived) !== Boolean(thread.archived)
        )
          throw new Error('scope');
        setView(result);
        setError(false);
        if (!hit && (result.turns.at(-1)?.status === 'running' || state(thread) === 'running'))
          timer = window.setTimeout(update, 5000);
      } catch (failure) {
        if (!control.signal.aborted) {
          if (failure instanceof HttpError && failure.authenticationRequired) {
            onAccessLost();
            return;
          }
          setError(true);
          setView(undefined);
        }
      }
    }
    void update();
    return () => {
      control.abort();
      window.clearTimeout(timer);
    };
  }, [thread.id, thread.projectId, thread.status, thread.archived, hit, refresh]);
  const turns = hit?.turnId
    ? view?.turns.filter((turn) => turn.id === hit.turnId)
    : view?.turns.slice(-3);
  const active = Boolean(
    view &&
    'managed' in view &&
    view.managed &&
    (['running', 'waitingApproval', 'waitingInput', 'unknown'].includes(view.status) ||
      view.turns.some((turn) =>
        ['running', 'waitingApproval', 'waitingInput', 'unknown'].includes(turn.status),
      )),
  );
  async function send() {
    if (!view || !('managed' in view) || !view.managed || view.archived || active) return;
    const text = message.trim();
    if (!text || sending) return;
    setSending(true);
    setSendError(false);
    try {
      const receipt = await api.submit(`/api/threads/${encodeURIComponent(thread.id)}/turns`, {
        clientOperationId: crypto.randomUUID(),
        text,
      });
      if (receipt.status !== 'acknowledged') throw new Error('unconfirmed');
      setMessage('');
      setRefresh((value) => value + 1);
    } catch {
      setSendError(true);
    } finally {
      setSending(false);
    }
  }
  return (
    <section className="compare-pane">
      <header>
        <strong>{thread.title || t('sidebar:untitled_session')}</strong>
        <Button size="sm" variant="secondary" onClick={() => onSelect(thread)}>
          {t('sidebar:openSession')}
        </Button>
      </header>
      {error ? (
        <Button variant="secondary" onClick={() => setRefresh(refresh + 1)}>
          {t('sidebar:load_failed_retry')}
        </Button>
      ) : !turns ? (
        <p>{t('common:loading_2')}</p>
      ) : !turns.length ? (
        <p>{t('sidebar:noExcerpt')}</p>
      ) : (
        turns.map((turn) => (
          <article key={turn.id} className="turn-excerpt">
            <div>
              <Status status={turn.status} />
              <small>{stats(turn)}</small>
            </div>
            <Excerpt text={turnText(turn)} query={hit?.turnId ? hit.query : undefined} />
          </article>
        ))
      )}
      {!hit && view && 'managed' in view && view.managed && !view.archived && (
        <form
          className="compare-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <textarea
            className="text-input"
            rows={2}
            maxLength={100_000}
            aria-label={t('workspace:sessionMessage')}
            placeholder={t('workspace:sessionMessagePlaceholder')}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              setSendError(false);
            }}
          />
          <Button type="submit" size="sm" disabled={active || sending || !message.trim()}>
            {sending ? t('common:sending') : t('workspace:sendToSession')}
          </Button>
          {sendError && <p role="alert">{t('workspace:sendFailed')}</p>}
        </form>
      )}
    </section>
  );
}

function HistorySearch({ projects, onSelect }: Pick<BoardProps, 'projects' | 'onSelect'>) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<HistoryHit[]>([]);
  const [selected, setSelected] = useState<HistoryHit>();
  const [status, setStatus] = useState<
    'searchHint' | 'scanning' | 'partialSearch' | 'searchDone' | 'searchFailed'
  >('searchHint');
  const [scanned, setScanned] = useState(0);
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  function stop() {
    active.current?.abort();
    setStatus('partialSearch');
  }
  async function search() {
    if (!query.trim()) return;
    active.current?.abort();
    const controller = (active.current = new AbortController());
    setStatus('scanning');
    setScanned(0);
    setHits([]);
    setSelected(undefined);
    try {
      const scopes = [...projects.filter((p) => p.available).map((p) => p.id), UNASSIGNED_SCOPE];
      const partial = await searchHistory(scopes, query.trim(), controller.signal, (results, n) => {
        if (!controller.signal.aborted) {
          setHits(results);
          setScanned(n);
        }
      });
      if (!controller.signal.aborted) setStatus(partial ? 'partialSearch' : 'searchDone');
    } catch {
      if (!controller.signal.aborted) {
        setHits([]);
        setSelected(undefined);
        setStatus('searchFailed');
      }
    }
  }
  return (
    <>
      <form
        className="board-search"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input
          className="text-input"
          type="search"
          maxLength={240}
          value={query}
          onChange={(e) => {
            active.current?.abort();
            setQuery(e.target.value);
            setHits([]);
            setSelected(undefined);
            setStatus('searchHint');
          }}
          placeholder={t('sidebar:searchHint')}
          aria-label={t('sidebar:searchHistory')}
        />
        <Button type="submit" disabled={!query.trim()}>
          <Search size={16} />
          {t('sidebar:searchHistory')}
        </Button>
        {status === 'scanning' && (
          <Button type="button" variant="ghost" onClick={stop}>
            {t('common:cancel')}
          </Button>
        )}
      </form>
      <p role="status" className="subtle">
        {t('sidebar:' + status, { n: scanned, m: hits.length })}
      </p>
      {selected ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => setSelected(undefined)}>
            ← {t('sidebar:backResults')}
          </Button>
          <SessionPane
            thread={selected.thread}
            hit={selected}
            onSelect={onSelect}
            onAccessLost={() => {
              setSelected(undefined);
              setHits([]);
              setStatus('searchFailed');
            }}
          />
        </>
      ) : (
        <div className="board-list">
          {hits.map((hit, i) => (
            <button
              className="history-hit"
              key={i}
              onClick={() => {
                if (status === 'scanning') stop();
                setSelected(hit);
              }}
            >
              <strong>
                {projects.find((p) => p.id === hit.thread.projectId)?.name ??
                  t('common:unassigned')}{' '}
                · {hit.thread.title}
              </strong>
              <span>
                {hit.before}
                <mark>{hit.match}</mark>
                {hit.after}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function TaskBoard({ threads, projects, offline, onSelect, current }: BoardProps) {
  const [picked, setPicked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const [search, setSearch] = useState(false);
  const chosen = picked.flatMap((id) => threads.find((row) => row.id === id) ?? []);
  const categories = ['attention', 'running', 'problem', 'recent'];
  return (
    <div className="task-board">
      <div className="board-tools">
        <Button
          variant="secondary"
          disabled={offline}
          size="sm"
          onClick={() => {
            setCompare(false);
            setSearch(!search);
          }}
        >
          {search ? '← ' + t('sidebar:board') : t('sidebar:searchHistory')}
        </Button>
        {!search && (
          <Button
            variant={compare ? 'secondary' : 'default'}
            size="sm"
            disabled={offline || (!compare && chosen.length !== 2)}
            onClick={() => setCompare(!compare)}
          >
            <Columns2 size={15} />
            {compare ? t('sidebar:board') : t('sidebar:compare')}
          </Button>
        )}
      </div>
      {search && !offline ? (
        <HistorySearch projects={projects} onSelect={onSelect} />
      ) : compare && !offline && chosen.length === 2 ? (
        <div className="board-split">
          {chosen.map((thread) => (
            <SessionPane
              key={thread.id}
              thread={thread}
              onSelect={onSelect}
              onAccessLost={() => {
                setCompare(false);
                setPicked([]);
              }}
            />
          ))}
        </div>
      ) : (
        <>
          {current && current.turns.length > 0 && <RunMetrics thread={current} />}
          <p className="subtle">{t('sidebar:boardHint')}</p>
          <div className="board-list">
            {categories.map((key) => {
              const rows = threads.filter((row) => category(row) === key);
              return (
                rows.length > 0 && (
                  <section key={key}>
                    <h3>
                      {t('sidebar:group_' + key)} · {rows.length}
                    </h3>
                    {rows.map((thread) => {
                      const checked = picked.includes(thread.id);
                      return (
                        <div key={thread.id} className="board-card">
                          <button onClick={() => onSelect(thread)}>
                            <small>
                              {projects.find((p) => p.id === thread.projectId)?.name ??
                                t('common:unassigned')}
                            </small>
                            <strong>{thread.title || t('sidebar:untitled_session')}</strong>
                          </button>
                          <Status status={state(thread)} offline={offline} />
                          <Button
                            variant={checked ? 'secondary' : 'ghost'}
                            size="icon"
                            aria-pressed={checked}
                            disabled={!checked && chosen.length === 2}
                            aria-label={t(checked ? 'sidebar:removeCompare' : 'sidebar:addCompare')}
                            onClick={() =>
                              setPicked(
                                checked
                                  ? picked.filter((id) => id !== thread.id)
                                  : [...chosen.map((item) => item.id), thread.id],
                              )
                            }
                          >
                            {checked ? <Check size={16} /> : <Columns2 size={16} />}
                          </Button>
                        </div>
                      );
                    })}
                  </section>
                )
              );
            })}
            {!threads.length && <p>{t('sidebar:no_sessions_yet')}</p>}
          </div>
        </>
      )}
    </div>
  );
}

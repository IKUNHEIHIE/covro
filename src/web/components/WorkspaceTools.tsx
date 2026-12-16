import { useEffect, useState } from 'react';
import type { ModelStats, TextTarget, WorkspaceText } from '../../shared/workspace-tools';
import { HttpError, request } from '../lib/api';
import { t } from '../i18n';
import { formatTurnDuration } from '../lib/turn-timing';
import { formatTokenCount } from '../lib/context-usage';
import { Button } from './ui/button';
import './workspace-tools.css';

export interface ToolProps {
  projectId: string | null;
  projectName: string;
  threadId?: string;
  getText: () => string;
  insert: (text: string) => void;
  limit: number;
  setLimit: (limit: number) => void;
}
function SharedText({
  target,
  getText,
  insert,
}: {
  target: TextTarget;
  getText: ToolProps['getText'];
  insert: ToolProps['insert'];
}) {
  const [remote, setRemote] = useState<WorkspaceText>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState('');
  const [enabled, setEnabled] = useState(false);
  const memory = target.kind === 'memory';
  async function update(text?: string, signal?: AbortSignal) {
    setBusy(true);
    setStatus('');
    try {
      const saving = text !== undefined;
      const result = await request<WorkspaceText>(
        saving ? '/api/workspace/text/save' : '/api/workspace/text/read',
        saving ? { ...target, text, enabled, revision: remote?.revision ?? 0 } : target,
        signal,
      );
      if (signal?.aborted) return;
      setRemote(result);
      if (saving || !editing) {
        setBody(result.text);
        setEnabled(result.enabled);
        setEditing(false);
      }
      if (saving) setStatus('synced');
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof HttpError && error.authenticationRequired) {
        setRemote(undefined);
        setBody('');
      }
      setStatus(error instanceof HttpError && error.status === 409 ? 'syncConflict' : 'syncError');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const control = new AbortController();
    void update(undefined, control.signal);
    return () => control.abort();
  }, []);
  return (
    <section className={memory ? 'project-memory' : 'shared-draft'}>
      <h3>{t(memory ? 'workspace:memory' : 'workspace:draft')}</h3>
      <p>{t(memory ? 'workspace:memoryHint' : 'workspace:draftHint')}</p>
      {memory ? (
        <>
          <textarea
            className="text-input"
            disabled={!remote || busy}
            maxLength={12000}
            rows={4}
            aria-label={t('workspace:memory')}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setEditing(true);
              setStatus('');
            }}
          />
          <label>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!remote || busy}
              onChange={(e) => {
                setEnabled(e.target.checked);
                setEditing(true);
                setStatus('');
              }}
            />
            {t('workspace:useMemory')}
          </label>
        </>
      ) : (
        remote?.text && <pre>{remote.text}</pre>
      )}
      {memory && editing && remote && remote.text !== body && (
        <details>
          <summary>{t('workspace:reloadMemory')}</summary>
          <pre>{remote.text}</pre>
        </details>
      )}
      <div className="tools-row">
        <Button
          size="sm"
          disabled={busy || !remote || (!memory && !getText().trim())}
          onClick={() => void update(memory ? body : getText())}
        >
          {t(memory ? 'workspace:saveMemory' : 'workspace:uploadDraft')}
        </Button>
        {(!memory || !remote || status === 'syncConflict') && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void update()}>
            {t(memory ? 'workspace:reloadMemory' : 'workspace:loadDraft')}
          </Button>
        )}
        {!memory && remote?.text && (
          <>
            <Button size="sm" variant="secondary" onClick={() => insert(remote.text)}>
              {t('workspace:useDraft')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void update('')}>
              {t('workspace:clearDraft')}
            </Button>
          </>
        )}
      </div>
      {status && <p role="status">{t('workspace:' + status)}</p>}
    </section>
  );
}

function Metrics({ projectId }: { projectId: string | null }) {
  const [days, setDays] = useState('7');
  const [rows, setRows] = useState<ModelStats[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams({ days, ...(projectId ? { projectId } : {}) });
    setRows(undefined);
    setError(false);
    void request<ModelStats[]>('/api/workspace/metrics?' + params, undefined, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [projectId, days]);
  const reported = (text: string | undefined, n: number) =>
    n ? text + ' · ' + t('sidebar:reportCount', { n }) : t('common:not_reported');
  return (
    <section className="model-stats">
      <div className="tools-row">
        <h3>{t('workspace:modelStats')}</h3>
        <select
          aria-label={t('workspace:period')}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        >
          {['1', '7', '30', 'all'].map((d) => (
            <option key={d} value={d}>
              {d === 'all' ? t('workspace:allRuns') : t('workspace:days', { n: d })}
            </option>
          ))}
        </select>
      </div>
      <p>{t('workspace:metricsHint')}</p>
      {error ? (
        <p role="alert">{t('workspace:syncError')}</p>
      ) : !rows ? (
        <p>{t('common:loading_2')}</p>
      ) : !rows.length ? (
        <p>{t('workspace:noRuns')}</p>
      ) : (
        rows.map((row) => (
          <article key={JSON.stringify(row.model)}>
            <strong>{row.model || t('common:not_reported')}</strong>
            <p>
              {t('common:completed')} {row.completed} · {t('common:failed')} {row.failed} ·{' '}
              {t('common:interrupted')} {row.interrupted}
            </p>
            <dl>
              <dt>{t('sidebar:runTime')}</dt>
              <dd>{reported(formatTurnDuration(row.durationMs), row.durationReports)}</dd>
              <dt>{t('sidebar:runTokens')}</dt>
              <dd>{reported(formatTokenCount(row.totalTokens), row.tokenReports)}</dd>
              <dt>{t('sidebar:outputTokens')}</dt>
              <dd>{reported(formatTokenCount(row.outputTokens), row.outputReports)}</dd>
            </dl>
          </article>
        ))
      )}
    </section>
  );
}
export function WorkspaceTools(props: ToolProps) {
  const { projectId, threadId, getText, insert, limit, setLimit } = props;
  const [target, setTarget] = useState(String(limit));
  const [saved, setSaved] = useState(false);
  return (
    <div className="workspace-tools">
      <strong>{props.projectName}</strong>
      <div className="tools-grid">
        {projectId && (
          <SharedText target={{ kind: 'memory', projectId }} getText={getText} insert={insert} />
        )}
        <SharedText
          target={{ kind: 'draft', projectId, threadId }}
          getText={getText}
          insert={insert}
        />
        <Metrics projectId={projectId} />
        <section>
          <h3>{t('workspace:turnTarget')}</h3>
          <p>{t('workspace:targetHint')}</p>
          <form
            className="tools-row"
            onSubmit={(e) => {
              e.preventDefault();
              setLimit(Number(target));
              setSaved(true);
            }}
          >
            <input
              className="text-input"
              type="number"
              required
              min={0}
              max={100000}
              aria-label={t('workspace:turnTarget')}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setSaved(false);
              }}
            />
            <Button type="submit" size="sm">
              {t('workspace:saveTarget')}
            </Button>
            {saved && <span role="status">{t('workspace:synced')}</span>}
          </form>
        </section>
      </div>
    </div>
  );
}

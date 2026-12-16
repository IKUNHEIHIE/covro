import { useEffect, useState } from 'react';
import type { WorkspaceDiff } from '../../shared/workspace-diff';
import { t, formatDate } from '../i18n';
import { displayMessage } from '../i18n/messages';
import { request } from '../lib/api';
import { readableError } from '../lib/utils';
import { CommandDialog } from './CommandDialog';
import { DiffContent } from './DiffPreview';
import { Button } from './ui/button';

export function WorkspaceDiffDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const [value, setValue] = useState<WorkspaceDiff>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [section, setSection] = useState<'staged' | 'unstaged' | 'untracked' | 'history'>(
    'unstaged',
  );
  useEffect(() => {
    const controller = new AbortController();
    setValue(undefined);
    setError(undefined);
    void request<WorkspaceDiff>(path, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setValue(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(readableError(failure));
      });
    return () => controller.abort();
  }, [path, attempt]);
  return (
    <CommandDialog open title={t('commands:workspaceDiff')} onClose={onClose} wide>
      <div className="diff-list-toolbar">
        <div role="group" aria-label={t('commands:diffSection')}>
          {(['staged', 'unstaged', 'untracked', 'history'] as const).map((kind) => (
            <Button
              key={kind}
              size="sm"
              variant={kind === section ? 'secondary' : 'ghost'}
              aria-pressed={kind === section}
              onClick={() => setSection(kind)}
            >
              {t(`commands:diff_${kind}`)}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          {t('common:reload')}
        </Button>
      </div>
      {error ? (
        <p role="alert">{displayMessage(error)}</p>
      ) : value ? (
        <>
          <p className="file-preview-path">
            {value.cwd} ·{' '}
            {formatDate(new Date(value.readAt), { dateStyle: 'short', timeStyle: 'medium' })}
          </p>
          {value.truncated && (
            <p className="diff-warning" role="status">
              {t('commands:diffPartial')}
            </p>
          )}
          {section === 'history' ? (
            <section className="git-history" aria-label={t('commands:gitHistory')}>
              <div className="git-branches">
                <h3>{t('commands:gitBranches')}</h3>
                <p>
                  {t('commands:gitCurrentBranch')}{' '}
                  <strong>{value.repository.branch ?? t('common:not_reported')}</strong>
                </p>
                {value.repository.branches.map((branch) => (
                  <span key={branch.name} data-current={branch.name === value.repository.branch}>
                    <code>{branch.name}</code> <small>{branch.commit.slice(0, 8)}</small>
                  </span>
                ))}
              </div>
              <h3>{t('commands:gitCommits')}</h3>
              <ol>
                {value.repository.commits.map((commit) => (
                  <li key={commit.id}>
                    <code>{commit.shortId}</code>
                    <span>{commit.subject || t('commands:gitEmptySubject')}</span>
                    <time dateTime={commit.date}>
                      {formatDate(new Date(commit.date), { dateStyle: 'medium' })}
                    </time>
                  </li>
                ))}
              </ol>
              {!value.repository.commits.length && <p>{t('commands:gitNoCommits')}</p>}
            </section>
          ) : (
            <DiffContent
              key={`${attempt}:${section}`}
              showScope={false}
              target={{
                scope: t(`commands:diff_${section}`),
                ...(section === 'untracked'
                  ? { changes: value.untracked }
                  : { text: value[section] }),
              }}
            />
          )}
        </>
      ) : (
        <p role="status">{t('preview:loading_changes')}</p>
      )}
    </CommandDialog>
  );
}

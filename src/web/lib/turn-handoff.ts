import type { ThreadView, TurnView } from '../../shared/types';
import { t } from '../i18n';

export function quoteMarkdown(text: string) {
  return text.trim().replace(/^/gm, '> ');
}

export function handoffReason(turn: TurnView) {
  if (turn.status !== 'failed') return;
  const error = [
    turn.errorCode,
    turn.error,
    turn.errorDetails,
    turn.reconnect?.message,
    turn.reconnect?.errorDetails,
  ].join(' ');
  if (/\bsession_turn_limit_exceeded\b/i.test(error)) return 'turnLimit';
  if (
    /function_call_output requires call_id|no tool output found for function call|no tool call found for function call output|missing (?:required )?call_id/i.test(
      error,
    )
  )
    return 'missingCall';
  if (
    /context(?:WindowExceeded|_length_exceeded)|maximum context length|context window (?:is )?(?:full|exceeded)|too many input tokens/i.test(
      error,
    )
  )
    return 'contextFull';
  if (
    /usageLimitExceeded|insufficient_quota|exceeded your current quota|usage limit reached/i.test(
      error,
    )
  )
    return 'quota';
  if (/rate_limit_exceeded|rate limit reached|too many requests|HTTP 429/i.test(error))
    return 'rateLimited';
  if (/invalid_api_key|token_expired|authentication_error|unauthorized|HTTP 401/i.test(error))
    return 'authentication';
  if (/stream disconnected|connection reset|timed out|network error|HTTP 50[234]/i.test(error))
    return 'networkFailure';
}

// Use only visible conversation text. Do not transfer tool logs, attachments or pending drafts.
export function handoffDraft(
  thread: ThreadView,
  reason: NonNullable<ReturnType<typeof handoffReason>> | 'turnReminder',
) {
  const lines = [t('conversation:handoffIntro', { id: thread.id }), t(`conversation:${reason}`)];
  for (const turn of thread.turns.slice(-3)) {
    const prompt = turn.items.findLast(
      (item) => item.type === 'userMessage' && !item.sessionMessage && item.text?.trim(),
    );
    const reply = turn.items.findLast(
      (item) => item.type === 'agentMessage' && !item.sessionMessage && item.text?.trim(),
    );
    for (const item of [prompt, reply]) {
      if (!item?.text) continue;
      const excerpt = item.text.length > 1600 ? item.text.slice(0, 1600) + '…' : item.text;
      lines.push(
        t(item === prompt ? 'conversation:requestExcerpt' : 'conversation:replyExcerpt') +
          '\n' +
          quoteMarkdown(excerpt),
      );
    }
  }
  return lines.join('\n\n');
}

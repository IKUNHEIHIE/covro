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
  if (/function_call_output requires call_id/i.test(error)) return 'missingCall';
}

// Use only visible conversation text. Do not transfer tool logs, attachments or pending drafts.
export function handoffDraft(thread: ThreadView, reason: 'turnLimit' | 'missingCall') {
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

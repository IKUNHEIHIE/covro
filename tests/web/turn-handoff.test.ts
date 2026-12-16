import { expect, it } from 'vitest';
import { handoffReason } from '../../src/web/lib/turn-handoff';
import type { TurnView } from '../../src/shared/types';
it.each([
  ['context_length_exceeded', 'contextFull'],
  ['contextWindowExceeded', 'contextFull'],
  ['No tool output found for function call call_test', 'missingCall'],
  ['session_turn_limit_exceeded', 'turnLimit'],
  ['usageLimitExceeded', 'quota'],
  ['rate_limit_exceeded', 'rateLimited'],
  ['invalid_api_key', 'authentication'],
  ['stream disconnected before completion', 'networkFailure'],
  ['unrelated test failure', undefined],
])('classifies %s only for terminal failures', (error, reason) => {
  const turn = { status: 'failed', error } as TurnView;
  expect(handoffReason(turn)).toBe(reason);
  expect(handoffReason({ ...turn, status: 'running' })).toBeUndefined();
});

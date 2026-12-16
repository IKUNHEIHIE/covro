import { afterEach, expect, it } from 'vitest';
import { harness, operationId } from './domain-helpers.js';
import { captureLogger } from '../fixtures/logging.js';
import { GatewayService } from '../../src/server/service.js';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanups.splice(0)) close();
});
async function setup() {
  const log = captureLogger();
  const resource = harness(log.logger);
  cleanups.push(resource.close);
  const { service } = resource;
  const create = async () =>
    (
      (await service.createThread('project', { clientOperationId: operationId() })).result as {
        threadId: string;
      }
    ).threadId;
  return { ...resource, ...log, id: await create(), create };
}
it('synchronizes drafts across clients, rejects stale writes and keeps tombstones', async () => {
  const { service, id, create, records, store, projects, codex } = await setup();
  const other = await create();
  const target = { projectId: 'project', threadId: id, kind: 'draft' as const };
  const first = service.workspaceText(target);
  const saved = service.saveWorkspaceText({
    ...target,
    revision: first.revision,
    text: 'private example',
  });
  expect(service.workspaceText({ ...target, threadId: other }).text).toBe('');
  expect(() =>
    service.saveWorkspaceText({ ...target, revision: first.revision, text: 'oops' }),
  ).toThrow();
  const restarted = new GatewayService({ store, projects, codex });
  expect(restarted.workspaceText(target)).toEqual(saved);
  restarted.saveWorkspaceText({ ...target, revision: saved.revision, text: '' });
  expect(service.workspaceText(target).revision).not.toEqual(first.revision);
  expect(() => service.workspaceText({ ...target, projectId: null })).toThrow();
  expect(JSON.stringify(records)).not.toContain('private example');
  expect(records.some((r) => r.event === 'workspace.text_saved')).toBe(true);
});
it('applies project memory only on opted-in new prompts and separates drafts', async () => {
  const { service, id, codex, records } = await setup();
  const target = { projectId: 'project', kind: 'memory' as const };
  const note = service.saveWorkspaceText({
    ...target,
    revision: 0,
    text: 'private conventions',
    enabled: false,
  });
  const run = async () => {
    const op = await service.startTurn(id, {
      clientOperationId: operationId(),
      text: 'please test',
    });
    codex.complete(id, (op.result as { turnId: string }).turnId);
    return codex.threads.get(id)?.turns.at(-1)?.items[0]?.text;
  };
  expect(await run()).toBe('please test');
  service.saveWorkspaceText({ ...target, revision: note.revision, text: note.text, enabled: true });
  expect(await run()).toContain('private conventions');
  expect(JSON.stringify(records)).not.toContain('private conventions');
  expect(service.workspaceText({ ...target, kind: 'draft' }).text).toBe('');
});
it('aggregates confirmed model reports across sessions without counting duplicate events or missing counters', async () => {
  const { service, id, create, codex } = await setup();
  for (const target of [id, await create()]) {
    const op = await service.startTurn(target, { clientOperationId: operationId(), text: 'one' });
    const turnId = (op.result as { turnId: string }).turnId;
    const turn = codex.threads.get(target)!.turns.at(-1)!;
    Object.assign(turn, { durationMs: 600, totalTokens: target === id ? 0 : undefined });
    codex.emit({
      type: 'tokenUsage',
      threadId: target,
      usage: { turnId, model: 'model-A', reportedAt: Date.now() },
    });
    codex.complete(target, turnId);
    codex.complete(target, turnId);
  }
  expect(service.modelMetrics('project')).toMatchObject([
    { model: 'model-A', completed: 2, turns: 2, durationMs: 1200, totalTokens: 0, tokenReports: 1 },
  ]);
});

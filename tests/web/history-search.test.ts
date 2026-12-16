import { afterEach, expect, it, vi } from 'vitest';
import type { ThreadSummary, HistoryPreview, TurnView } from '../../src/shared/types';
import { api, HttpError } from '../../src/web/lib/api';
import { matchingExcerpt, searchHistory } from '../../src/web/lib/history-search';

const thread = { id: 'session', projectId: 'project', title: 'Title' } as ThreadSummary;
const turn = (id: string, text: string) =>
  ({ id, items: [{ type: 'agentMessage', text }] }) as TurnView;
const view = (turns: TurnView[], olderCursor: string | null) =>
  ({ ...thread, turns, history: { olderCursor } }) as HistoryPreview;

afterEach(() => vi.restoreAllMocks());

it('reads older pages once and reports an incomplete scan on a repeated cursor', async () => {
  vi.spyOn(api, 'threads').mockResolvedValue({
    data: [thread],
    nextCursor: null,
    cursor: { serverEpoch: 'test', seq: 0 },
  });
  const read = vi
    .spyOn(api, 'historyPreview')
    .mockImplementation(async (_, cursor) =>
      cursor
        ? view([turn('old', 'first Needle in the project')], 'repeat')
        : view([turn('new', 'other text')], 'repeat'),
    );
  const progress = vi.fn();
  expect(await searchHistory(['project'], 'needle', new AbortController().signal, progress)).toBe(
    true,
  );
  expect(progress.mock.lastCall?.[0]).toEqual([
    expect.objectContaining({ turnId: 'old', cursor: 'repeat', match: 'Needle' }),
  ]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('stops after cancellation and cannot publish a late response', async () => {
  const control = new AbortController();
  vi.spyOn(api, 'threads').mockImplementation(async () => {
    control.abort();
    return { data: [thread], nextCursor: null, cursor: { serverEpoch: 'test', seq: 0 } };
  });
  const progress = vi.fn();
  await expect(searchHistory(['project'], 'title', control.signal, progress)).rejects.toMatchObject(
    {
      name: 'AbortError',
    },
  );
  expect(progress).not.toHaveBeenCalled();
});

it('propagates permission failures', async () => {
  vi.spyOn(api, 'threads').mockResolvedValue({
    data: [thread],
    nextCursor: null,
    cursor: { serverEpoch: 'test', seq: 0 },
  });
  vi.spyOn(api, 'historyPreview').mockRejectedValue(
    new HttpError(403, { code: 'AUTH_REQUIRED', message: 'Forbidden' }),
  );
  await expect(
    searchHistory(['project'], 'text', new AbortController().signal, vi.fn()),
  ).rejects.toMatchObject({
    status: 403,
  });
});

it('caps title matches even when the threads have no text', async () => {
  vi.spyOn(api, 'threads').mockResolvedValue({
    data: Array.from({ length: 105 }, (_, id) => ({ ...thread, id: String(id) })),
    nextCursor: null,
    cursor: { serverEpoch: 'test', seq: 0 },
  });
  vi.spyOn(api, 'historyPreview').mockImplementation(async (id) => ({ ...view([], null), id }));
  const progress = vi.fn();
  expect(await searchHistory(['project'], 'title', new AbortController().signal, progress)).toBe(
    true,
  );
  expect(progress.mock.lastCall?.[0]).toHaveLength(100);
});

it('retains the original matched text beyond the usual preview length', () => {
  expect(matchingExcerpt('İ' + 'x'.repeat(25000) + 'NeedLE here', 'needle')).toMatchObject({
    match: 'NeedLE',
    after: ' here',
  });
});

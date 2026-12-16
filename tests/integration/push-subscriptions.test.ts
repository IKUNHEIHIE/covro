import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'web-push';
import { afterEach, expect, it, vi } from 'vitest';
import { PushSubscriptions } from '../../src/server/db/push-subscriptions';
import { nullLogger } from '../../src/logging/logger';
import { databaseHarness } from './domain-db-helpers';

const close: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const done of close.splice(0)) done();
});

function subscriptionKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
}

it('persists a VAPID key and scoped push subscription without accepting arbitrary endpoints', () => {
  const ctx = databaseHarness();
  close.push(ctx.close);
  const store = new PushSubscriptions(ctx.db.database, nullLogger);
  const publicKey = store.publicKey();
  expect(publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  expect(new PushSubscriptions(ctx.db.database, nullLogger).publicKey()).toBe(publicKey);
  const keys = subscriptionKeys();
  expect(
    store.save({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-subscription', keys }),
  ).toEqual({ enabled: true, publicKey });
  expect(() =>
    store.save({ endpoint: 'https://fcm.googleapis.com.attacker.invalid/subscription', keys }),
  ).toThrow();
  expect(() => store.save({ endpoint: 'http://fcm.googleapis.com/subscription', keys })).toThrow();
  expect(store.remove('https://fcm.googleapis.com/fcm/send/test-subscription')).toEqual(true);
  expect(store.remove('https://fcm.googleapis.com/fcm/send/test-subscription')).toEqual(false);
});

it('encrypts generic alert payloads and deletes expired provider subscriptions', async () => {
  const ctx = databaseHarness();
  close.push(ctx.close);
  const store = new PushSubscriptions(ctx.db.database, nullLogger);
  const keys = subscriptionKeys();
  store.save({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-subscription', keys });
  const delivery = vi
    .spyOn(webpush, 'sendNotification')
    .mockResolvedValue({ statusCode: 201 } as never);
  await store.send({ threadId: 'thread-123', projectId: 'project-123' }, 'completion');
  const [target, payload] = delivery.mock.calls[0]!;
  expect(target.endpoint).toBe('https://fcm.googleapis.com/fcm/send/test-subscription');
  expect(payload).not.toContain('Task completed');
  const request = webpush.generateRequestDetails(target, String(payload), {
    vapidDetails: {
      subject: 'mailto:covro@localhost',
      publicKey: store.publicKey(),
      privateKey: (
        ctx.db.database
          .select()
          .from((await import('../../src/server/db/schema')).preferences)
          .get()!.value as { privateKey: string }
      ).privateKey,
    },
    contentEncoding: 'aes128gcm',
  });
  const encrypted = request as unknown as { body: Buffer };
  expect(encrypted.body).toBeInstanceOf(Buffer);
  expect(encrypted.body.includes(Buffer.from('thread-123'))).toBe(false);
  delivery.mockRejectedValueOnce({ statusCode: 410, message: 'provider detail' });
  await store.send({ threadId: 'thread-123', projectId: 'project-123' }, 'attention');
  expect(
    ctx.db.database
      .select()
      .from((await import('../../src/server/db/schema')).pushSubscriptions)
      .all(),
  ).toHaveLength(0);
});

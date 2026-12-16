import { eq, lt } from 'drizzle-orm';
import webpush from 'web-push';
import { AppError } from '../../shared/errors.js';
import type { Logger } from '../../logging/logger.js';
import { errorFields } from '../../logging/fields.js';
import type { NotificationDestination } from '../../shared/notification-destination.js';
import type { AppDatabase } from './index.js';
import { preferences, pushSubscriptions } from './schema.js';

const keyName = 'webpush.vapid.keys';
const maxAgeMs = 120 * 24 * 60 * 60 * 1000;
const maxSubscriptions = 20;
const allowedHost = (host: string) =>
  host === 'fcm.googleapis.com' ||
  host === 'web.push.apple.com' ||
  host.endsWith('.push.services.mozilla.com') ||
  host.endsWith('.notify.windows.com');

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export class PushSubscriptions {
  constructor(
    private readonly db: AppDatabase,
    private readonly logger: Logger,
  ) {}

  private keys() {
    const stored = this.db.select().from(preferences).where(eq(preferences.key, keyName)).get();
    if (stored?.value && typeof stored.value === 'object')
      return stored.value as { publicKey: string; privateKey: string };
    const generated = webpush.generateVAPIDKeys();
    this.db
      .insert(preferences)
      .values({ key: keyName, value: generated })
      .onConflictDoNothing()
      .run();
    const winner = this.db.select().from(preferences).where(eq(preferences.key, keyName)).get();
    return winner!.value as { publicKey: string; privateKey: string };
  }

  publicKey() {
    return this.keys().publicKey;
  }

  save(input: PushSubscriptionInput, now = Date.now()) {
    let endpoint: URL;
    try {
      endpoint = new URL(input.endpoint);
    } catch {
      throw new AppError('PUSH_ENDPOINT_INVALID', 'Push subscription is invalid', 400);
    }
    if (
      endpoint.protocol !== 'https:' ||
      endpoint.username ||
      endpoint.password ||
      endpoint.port ||
      endpoint.hash ||
      !allowedHost(endpoint.hostname)
    )
      throw new AppError('PUSH_ENDPOINT_UNSUPPORTED', 'Push service is not supported', 400);
    const exists = this.db
      .select({ endpoint: pushSubscriptions.endpoint })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint.href))
      .get();
    const count = this.db
      .select({ endpoint: pushSubscriptions.endpoint })
      .from(pushSubscriptions)
      .all().length;
    if (!exists && count >= maxSubscriptions)
      throw new AppError('PUSH_SUBSCRIPTIONS_FULL', 'Too many push subscriptions', 409);
    const keys = this.keys();
    this.db
      .insert(pushSubscriptions)
      .values({
        endpoint: endpoint.href,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: { p256dh: input.keys.p256dh, auth: input.keys.auth, updatedAt: now },
      })
      .run();
    return { enabled: true, publicKey: keys.publicKey };
  }

  remove(endpointValue: string) {
    let endpoint: URL;
    try {
      endpoint = new URL(endpointValue);
    } catch {
      return false;
    }
    if (endpoint.protocol !== 'https:' || !allowedHost(endpoint.hostname)) return false;
    return (
      this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint.href)).run()
        .changes > 0
    );
  }

  async send(
    destination: NotificationDestination,
    kind: 'completion' | 'attention',
    now = Date.now(),
  ) {
    const keys = this.keys();
    webpush.setVapidDetails('mailto:covro@localhost', keys.publicKey, keys.privateKey);
    this.db
      .delete(pushSubscriptions)
      .where(lt(pushSubscriptions.updatedAt, now - maxAgeMs))
      .run();
    const subscriptions = this.db.select().from(pushSubscriptions).all();
    const payload = JSON.stringify({
      type: 'covro-push',
      kind,
      destination,
      createdAt: now,
    });
    let delivered = 0;
    await Promise.all(
      subscriptions.map(async (row) => {
        try {
          await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            payload,
            { TTL: 60 * 60, urgency: kind === 'attention' ? 'high' : 'normal' },
          );
          this.db
            .update(pushSubscriptions)
            .set({ updatedAt: now })
            .where(eq(pushSubscriptions.endpoint, row.endpoint))
            .run();
          delivered++;
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410)
            this.db
              .delete(pushSubscriptions)
              .where(eq(pushSubscriptions.endpoint, row.endpoint))
              .run();
          this.logger.warn('web_push.delivery_failed', {
            kind,
            status,
            reason: status === 404 || status === 410 ? 'expired' : 'delivery_failed',
            ...errorFields(error),
          });
        }
      }),
    );
    if (delivered) this.logger.info('web_push.delivered', { kind, count: delivered });
    return delivered;
  }
}

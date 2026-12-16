import { Switch } from './ui/switch';
import { displayMessage } from '../i18n/messages';
import { t } from '../i18n';

import { Bell, Download, Smartphone } from 'lucide-react';
import type { BrowserNotifications } from '../hooks/useBrowserNotifications';
import type { PwaInstallState } from '../hooks/usePwaInstall';
import { Button } from './ui/button';

export function NotificationSettings({
  notifications,
  pwaInstall,
}: {
  notifications: BrowserNotifications;
  pwaInstall: PwaInstallState;
}) {
  const {
    enabled,
    access,
    requesting,
    error,
    ready,
    initializing,
    testing,
    testResult,
    pushReady,
    pushBusy,
    pushSupported,
    enablePush,
  } = notifications;
  const active = enabled && access === 'granted';
  const status = {
    default: t('notifications:permission_not_granted'),
    granted: t('notifications:permission_granted'),
    denied: t('notifications:blocked_by_browser'),
    unsupported: t('notifications:unsupported_browser'),
    insecure: t('notifications:secure_connection_required'),
  }[access];
  const unavailable = !['default', 'granted'].includes(access);
  return (
    <section
      className="notification-dialog settings-section"
      aria-labelledby="notification-dialog-title"
    >
      <div className="notification-control">
        <div>
          <strong id="notification-dialog-title">
            <Bell size={16} aria-hidden />
            {t('notifications:browser_notifications')}
          </strong>
          <span role="status">
            {requesting ? t('notifications:waiting_for_permission') : status} ·{' '}
            {active
              ? error || (!ready && !initializing)
                ? t('notifications:delivery_unavailable')
                : initializing
                  ? t('notifications:preparing_delivery')
                  : t('common:on')
              : t('common:off')}
          </span>
        </div>
        <Switch
          aria-labelledby="notification-dialog-title"
          checked={active}
          aria-describedby="notification-permission-help"
          disabled={requesting || pushBusy || (unavailable && !enabled)}
          onCheckedChange={() => void notifications.toggle()}
        />
      </div>
      <p>{t('notifications:events_description')}</p>
      {enabled && access === 'granted' && (
        <section className="push-control" aria-labelledby="push-control-title">
          <div>
            <strong id="push-control-title">{t('notifications:web_push')}</strong>
            <p>{t('notifications:web_push_description')}</p>
          </div>
          {!pushSupported ? (
            <p role="status">{t('notifications:web_push_unsupported')}</p>
          ) : (
            <Button
              size="sm"
              variant={pushReady ? 'secondary' : 'default'}
              disabled={pushBusy || !ready}
              onClick={() => {
                if (pushReady) void notifications.disablePush();
                else void enablePush();
              }}
            >
              {pushBusy
                ? t('notifications:web_push_waiting')
                : t(pushReady ? 'notifications:web_push_disable' : 'notifications:web_push_enable')}
            </Button>
          )}
        </section>
      )}
      <section className="pwa-install" aria-labelledby="pwa-install-title">
        <h3 id="pwa-install-title">
          <Smartphone size={16} aria-hidden />
          {t('notifications:install_title')}
        </h3>
        {pwaInstall.installed ? (
          <p role="status">{t('notifications:installed')}</p>
        ) : pwaInstall.available ? (
          <Button size="sm" variant="secondary" onClick={() => void pwaInstall.install()}>
            <Download size={15} aria-hidden />
            {t('notifications:install_button')}
          </Button>
        ) : /iPad|iPhone|iPod/.test(navigator.userAgent) ? (
          <p>{t('notifications:install_ios')}</p>
        ) : (
          <p>{t('notifications:install_menu')}</p>
        )}
      </section>
      <p id="notification-permission-help" className="notification-help">
        {access === 'denied'
          ? t('notifications:allow_notifications_in_the_browser_s_site_settings')
          : access === 'insecure'
            ? t('notifications:use_https_localhost_or_127_0_0_1')
            : access === 'unsupported'
              ? t('notifications:use_a_desktop_browser_that_supports_system_notifications')
              : t('notifications:permission_is_requested_only_when_you_click_enable')}
      </p>
      {enabled && access === 'granted' && (
        <Button
          variant="secondary"
          size="sm"
          disabled={!ready || initializing || testing}
          onClick={() => void notifications.test()}
        >
          {t('notifications:send_test_notification')}
        </Button>
      )}
      {testResult && !error && (
        <p className="notification-help" role="status">
          {displayMessage(testResult)}
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {displayMessage(error)}
        </p>
      )}
      <section className="notification-background" aria-labelledby="notification-background-title">
        <h3 id="notification-background-title">
          {t('notifications:background_notifications_and_sleeping_tabs')}
        </h3>
        <p>{t('notifications:keep_this_page_and_browser_open_background_tabs')}</p>
        <details>
          <summary>{t('notifications:keep_this_site_active')}</summary>
          <ul>
            <li>
              {t('notifications:chrome_settings_performance_always_keep_these_sites_active')}
              <a
                href="https://support.google.com/chrome/answer/12929150?hl=zh-Hans"
                target="_blank"
                rel="noreferrer"
              >
                {t('notifications:settings_instructions')}
              </a>
            </li>
            <li>
              {t('notifications:edge_settings_system_and_performance_performance_always_keep')}
              <a
                href="https://support.microsoft.com/edge/learn-about-performance-features-in-microsoft-edge"
                target="_blank"
                rel="noreferrer"
              >
                {t('notifications:settings_instructions')}
              </a>
            </li>
          </ul>
          <p>{t('notifications:configure_this_manually_in_the_browser_names_may')}</p>
        </details>
      </section>
    </section>
  );
}

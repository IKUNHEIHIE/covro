import { test, expect, type Page } from '@playwright/test';
import {
  confirmCompatibility,
  controlRuntime,
  openSidebarSettings,
  saveConversationHistory,
  trackOperationPosts,
} from './helpers';
async function tasks(page: Page) {
  await page.getByRole('button', { name: '后台任务', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '后台任务' });
  await dialog.getByRole('button', { name: '会话看板' }).click({ timeout: 2400 });
  return dialog;
}
test.beforeEach(async ({ page, request }) => {
  await controlRuntime(request, { reset: true });
  await page.goto('/');
  await confirmCompatibility(page);
});
test('searches message bodies across projects and displays the matched turn without sending', async ({
  page,
}, info) => {
  await saveConversationHistory(page);
  const posts = trackOperationPosts(page);
  const dialog = await tasks(page);
  await dialog.getByRole('button', { name: '搜索历史' }).click();
  await dialog.getByRole('searchbox').fill('已有会话历史');
  await dialog.getByRole('searchbox').press('Enter');
  await expect(dialog.locator('mark').first()).toHaveText('已有会话历史');
  await dialog.locator('.history-hit').last().click();
  await expect(dialog.locator('.turn-excerpt')).toContainText('已有会话历史');
  await page.screenshot({ path: info.outputPath('search.png') });
  await dialog.getByRole('button', { name: '打开会话' }).click();
  await expect(dialog).not.toBeVisible();
  expect(posts).toEqual([]);
});
test('board groups active requests, compares two sessions and stacks on mobile', async ({
  page,
}, info) => {
  await saveConversationHistory(page);
  await page.locator('.sidebar-new-session').click();
  await page.locator('.composer-box textarea').fill('检查第二个任务 [approval]');
  await page.getByRole('button', { name: '发送任务', exact: true }).click();
  await expect(page.locator('.action-card')).toBeVisible();
  const dialog = await tasks(page);
  await expect(dialog.locator('.board-card')).toHaveCount(2);
  await expect(dialog.locator('.board-card').first()).toContainText('等待审批');
  await page.screenshot({ path: info.outputPath('board.png') });
  await dialog.getByRole('button', { name: '加入对照' }).first().click();
  await dialog.getByRole('button', { name: '加入对照' }).first().click();
  await dialog.getByRole('button', { name: '并排查看' }).click();
  await expect(dialog.locator('.compare-pane')).toHaveCount(2);
  await expect(dialog).toContainText('检查第二个任务');
  await expect(dialog).toContainText('已有会话历史');
  const firstPane = dialog.locator('.compare-pane').filter({ hasText: '已有会话历史' });
  await firstPane.getByRole('textbox', { name: '向此会话发送消息' }).fill('从看板追加的独立指令');
  await firstPane.getByRole('button', { name: '发送到会话' }).click();
  await expect(firstPane).toContainText('从看板追加的独立指令');
  await expect(page.locator('.composer-box textarea')).not.toHaveValue('从看板追加的独立指令');
  await page.screenshot({ path: info.outputPath('split.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('split-mobile.png') });
});
test('home screen manifest references valid icons', async ({ page, request }) => {
  const manifest = page.locator('link[rel=manifest]');
  await expect(manifest).toHaveCount(1, { timeout: 1600 });
  const data = await (await request.get((await manifest.getAttribute('href'))!)).json();
  expect(data.display).toBe('standalone');
  for (const size of [192, 512]) {
    const icon = data.icons.find((entry: { sizes: string }) => entry.sizes === size + 'x' + size);
    const response = await request.get(icon.src);
    expect(response.headers()['content-type']).toContain('image/png');
    expect((await response.body()).readUInt32BE(16)).toBe(size);
  }
});

test('offers browser installation after the user asks and confirms the prompt', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted'; platform: string }>;
    };
    event.prompt = async () => {
      (window as Window & { installPromptCalls?: number }).installPromptCalls =
        ((window as Window & { installPromptCalls?: number }).installPromptCalls ?? 0) + 1;
    };
    event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'test' });
    window.dispatchEvent(event);
  });
  const dialog = await openSidebarSettings(page);
  await dialog.getByRole('button', { name: '安装应用' }).click();
  await expect(dialog).toContainText('Covro 已安装到此设备');
  expect(
    await page.evaluate(
      () => (window as Window & { installPromptCalls?: number }).installPromptCalls,
    ),
  ).toBe(1);
  await page.screenshot({ path: info.outputPath('pwa-install.png') });
});

test('reports coverage and token totals for the current session', async ({ page }, info) => {
  await page.locator('.composer-box textarea').fill('[context-usage:high] 运行统计样例');
  await page.getByRole('button', { name: '发送任务', exact: true }).click();
  await expect(page.locator('.turn-tokens')).toContainText('500K');
  const dialog = await tasks(page);
  await dialog.getByText('当前会话统计', { exact: false }).click({ timeout: 2000 });
  await expect(dialog.locator('.run-metrics')).toContainText('已完成 1');
  await expect(dialog.locator('.run-metrics')).toContainText('500K');
  await page.screenshot({ path: info.outputPath('metrics.png') });
});

test('removes search previews if access expires after a scan', async ({ page }) => {
  await saveConversationHistory(page);
  const dialog = await tasks(page);
  await dialog.getByRole('button', { name: '搜索历史' }).click();
  await dialog.getByRole('searchbox').fill('已有会话历史');
  await dialog.getByRole('searchbox').press('Enter');
  await expect(dialog.locator('.history-hit')).toHaveCount(2);
  await page.route('**/api/threads/*/history-preview', (route) =>
    route.fulfill({ status: 403, json: { error: { code: 'AUTH_REQUIRED', message: 'Expired' } } }),
  );
  await dialog.locator('.history-hit').last().click();
  await expect(dialog.getByRole('status')).toContainText('搜索中断', { timeout: 2000 });
  await expect(dialog).not.toContainText('已有会话历史 [title-fail]');
});

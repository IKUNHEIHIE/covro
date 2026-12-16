import { test, expect, type Page } from '@playwright/test';
import { confirmCompatibility, controlRuntime } from './helpers';
async function open(page: Page) {
  await page.getByRole('button', { name: '后台任务', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '后台任务' });
  await dialog.getByRole('button', { name: '项目工具', exact: true }).click({ timeout: 2200 });
  return dialog;
}
test.beforeEach(async ({ page, request }) => {
  await controlRuntime(request, { reset: true });
  await page.goto('/');
  await confirmCompatibility(page);
});
test('project memory is opt-in and project statistics cover this model', async ({ page }, info) => {
  const dialog = await open(page);
  const note = dialog.getByRole('textbox', { name: '项目记忆' });
  await note.fill('使用 pnpm 验证改动');
  await dialog.getByRole('checkbox', { name: '发送时附带项目记忆' }).check();
  await dialog.getByRole('button', { name: '保存项目记忆' }).click();
  await expect(dialog.getByText('已保存', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.composer-box textarea').fill('[context-usage:full] 第一次');
  await page.getByRole('button', { name: '发送任务', exact: true }).click();
  await expect(page.locator('.turn-tokens')).toContainText('500K');
  await open(page);
  await expect(note).toHaveValue('使用 pnpm 验证改动');
  await expect(dialog.locator('.model-stats')).toContainText('500K');
  await page.screenshot({ path: info.outputPath('project-tools.png') });
});
test('draft sync is opt-in across browser contexts and protects concurrent local changes', async ({
  page,
  browser,
}, info) => {
  const input = page.locator('.composer-box textarea');
  await input.fill('仅本地草稿');
  const other = await browser.newPage({ locale: 'zh-CN', baseURL: new URL(page.url()).origin });
  await other.goto('/');
  const dialog = await open(page);
  const second = await open(other);
  await expect(second.locator('.shared-draft pre')).toHaveCount(0);
  await dialog.getByRole('button', { name: '同步当前草稿' }).click();
  await expect(dialog.locator('.shared-draft pre')).toContainText('仅本地草稿');
  await second.getByRole('button', { name: '读取最新草稿' }).click();
  await expect(second.locator('.shared-draft pre')).toContainText('仅本地草稿');
  await other.screenshot({ path: info.outputPath('draft-sync.png') });
  await second.getByRole('button', { name: '加入输入框' }).click();
  await expect(other.locator('.composer-box textarea')).toHaveValue(/仅本地草稿/);
  await expect(other.locator('.turn')).toHaveCount(0);
  await other.close();
});
test('turn reminder uses a user threshold, offers handoff without a failed turn', async ({
  page,
}, info) => {
  const dialog = await open(page);
  await dialog.getByRole('spinbutton', { name: '轮次提醒' }).fill('2');
  await dialog.getByRole('button', { name: '保存提醒' }).click();
  await page.keyboard.press('Escape');
  await page.locator('.composer-box textarea').fill('检查提醒');
  await page.getByRole('button', { name: '发送任务', exact: true }).click();
  await expect(page.locator('.turn-reminder')).toContainText('已进行 1 轮');
  await page.screenshot({ path: info.outputPath('turn-reminder.png') });
  await page.locator('.turn-reminder button').click();
  await expect(page.locator('.composer-box textarea')).toHaveValue(/检查提醒/);
});

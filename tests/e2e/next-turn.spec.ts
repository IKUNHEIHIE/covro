import { expect, test } from '@playwright/test';
import { confirmCompatibility, controlRuntime, trackOperationPosts } from './helpers';

test.beforeEach(async ({ page, request }) => {
  await controlRuntime(request, { reset: true });
  await page.goto('/');
  await confirmCompatibility(page);
  const input = page.locator('.composer-box textarea');
  await input.fill('先完成第一项检查 [activity-pause]');
  await page.getByRole('button', { name: '发送任务', exact: true }).click();
  await expect(page.locator('.activity-group > summary').last()).toContainText('已完成');
  await input.fill('接下来整理测试报告');
  await page.getByRole('button', { name: '本轮完成后发送', exact: true }).click({ timeout: 1800 });
});
test('dispatches one new turn only after successful completion', async ({ page }, info) => {
  const posts = trackOperationPosts(page);
  await expect(page.getByRole('button', { name: '取消排队' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('queued.png') });
  expect(posts).toHaveLength(0);
  await expect(page.locator('.turn')).toHaveCount(2, { timeout: 15000 });
  await expect(page.locator('.user-text').last()).toContainText('接下来整理测试报告');
  await expect(page.locator('.composer-box textarea')).toHaveValue('');
  expect(posts.filter((url) => url.endsWith('/turns'))).toHaveLength(1);
  expect(posts.filter((url) => url.endsWith('/steer'))).toHaveLength(0);
});
test('changing or cancelling a queued draft disarms it', async ({ page }) => {
  const posts = trackOperationPosts(page);
  const input = page.locator('.composer-box textarea');
  const cancel = page.getByRole('button', { name: '取消排队' });
  await cancel.click();
  await expect(input).toHaveValue('接下来整理测试报告');
  await page.getByRole('button', { name: '本轮完成后发送', exact: true }).click();
  await input.fill('新的草稿');
  await expect(cancel).toHaveCount(0);
  await expect(page.locator('.turn-completion')).toBeVisible();
  await expect(input).toHaveValue('新的草稿');
  expect(posts).toEqual([]);
});
test('going offline disarms a queued turn and stops shimmer', async ({ context, page }) => {
  await context.setOffline(true);
  await expect(page.getByRole('button', { name: '取消排队' })).toHaveCount(0);
  await expect(page.locator('.work-shimmer')).toHaveCount(0);
  await expect(page.locator('.composer-box textarea')).toHaveValue('接下来整理测试报告');
});
test('interrupting the current turn leaves the queued text as a draft', async ({ page }) => {
  const posts = trackOperationPosts(page);
  await page.getByRole('button', { name: '中断', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消排队' })).toHaveCount(0);
  await expect(page.locator('.turn-heading .status').last()).toHaveText('已中断');
  await expect(page.locator('.composer-box textarea')).toHaveValue('接下来整理测试报告');
  expect(posts.filter((url) => url.endsWith('/turns'))).toHaveLength(0);
});
test('switching sessions clears the queue without moving the draft', async ({ page }) => {
  const posts = trackOperationPosts(page);
  const id = await page.evaluate(() => localStorage.getItem('codex-web.selected:fixture'));
  await page.locator('.sidebar-new-session').click();
  await expect(page.locator('.composer-box textarea')).toHaveValue('');
  await page.locator(`[data-thread-id="${id}"]`).click();
  await expect(page.getByRole('button', { name: '取消排队' })).toHaveCount(0);
  await expect(page.locator('.composer-box textarea')).toHaveValue('接下来整理测试报告');
  await expect(page.locator('.turn-completion')).toBeVisible();
  expect(posts.filter((url) => url.endsWith('/turns'))).toHaveLength(0);
});

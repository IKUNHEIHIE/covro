import { test, expect, type Page } from '@playwright/test';
import {
  confirmCompatibility,
  controlRuntime,
  saveConversationHistory,
  trackOperationPosts,
} from './helpers';

const input = (page: Page) => page.locator('.composer-box textarea');
async function submit(page: Page, text: string) {
  await input(page).fill(text);
  await page.getByRole('button', { name: '发送任务', exact: true }).click();
}
test.beforeEach(async ({ page, request }) => {
  await controlRuntime(request, { reset: true });
  await page.goto('/');
  await confirmCompatibility(page);
});

test('mobile activity shows the active command and elapsed time until completion', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await submit(page, '请检查前端构建 [activity-stream]');
  const summary = page.locator('.activity-group > summary').first();
  await expect(summary.locator('.command-summary')).toBeVisible({ timeout: 3500 });
  const timer = page.getByRole('timer');
  await expect(timer).toBeVisible();
  const first = await timer.innerText();
  await expect(timer).not.toHaveText(first);
  await page.screenshot({ path: info.outputPath('running.png') });
  await expect(page.locator('.turn-completion')).toBeVisible();
  await expect(timer).toHaveCount(0);
  await expect(summary.locator('.command-summary')).toBeHidden();
});

test('only the narrow approval is primary and phone actions are easy to tap', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await submit(page, '批准前检查命令 [approval]');
  const card = page.locator('.action-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.button-primary')).toHaveText(['允许本次'], { timeout: 1500 });
  for (const button of await card.locator('.action-options button').all())
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const cancel = card.getByRole('button', { name: '取消当前任务' });
  await expect(cancel).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({ path: info.outputPath('approval.png') });
});

test('pins survive reload, running filter follows activity and clears', async ({ page }, info) => {
  await saveConversationHistory(page);
  const row = page.locator('.thread-row').first();
  const threadId = await row.locator('.thread-link').getAttribute('data-thread-id');
  await row.hover();
  await row.locator('.thread-details-trigger').click();
  await page.getByRole('button', { name: '置顶会话', exact: true }).click({ timeout: 2000 });
  await page.reload();
  await page.locator('.sidebar-new-session').click();
  await submit(page, '执行检查 [activity-stream]');
  await expect(page.locator('.thread-row')).toHaveCount(2);
  await expect(row.locator('.thread-link')).toHaveAttribute('data-thread-id', threadId!);
  await page.screenshot({ path: info.outputPath('sidebar.png') });
  const filter = page.getByRole('button', { name: '只看运行中的已加载会话' });
  await filter.click();
  await expect(page.locator('.thread-row')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('filter.png') });
  await expect(row.locator('.thread-link')).not.toHaveAttribute('data-thread-id', threadId!);
  await expect(page.locator('.thread-row')).toHaveCount(0);
  await filter.click();
  await expect(page.locator('.thread-row')).toHaveCount(2);
});

test('quote keeps an existing draft and does not submit', async ({ page }, info) => {
  await saveConversationHistory(page);
  const posts = trackOperationPosts(page);
  await input(page).fill('补充问题');
  await page.getByRole('button', { name: '引用回答' }).click({ timeout: 2000 });
  await expect(input(page)).toHaveValue(/^补充问题\n\n> .+/);
  await expect(input(page)).toBeFocused();
  expect(posts).toEqual([]);
  await page.screenshot({ path: info.outputPath('quote.png') });
});

for (const [tag, label] of [
  ['turn-limit', '会话已达到轮次上限'],
  ['call-id', '工具调用记录不完整'],
] as const)
  test('handoff keeps drafts and never resends after ' + tag, async ({ page }, info) => {
    await submit(page, '继续检查构建 [' + tag + ']');
    await expect(page.getByText(label, { exact: true })).toBeVisible({ timeout: 3500 });
    await input(page).fill('原会话保留');
    const posts = trackOperationPosts(page);
    await page.screenshot({ path: info.outputPath('recovery.png') });
    await page.getByRole('button', { name: '在新会话中续接' }).click();
    await expect(input(page)).toHaveValue(/> 继续检查构建/);
    await expect(input(page)).not.toHaveValue(/原会话保留/);
    await expect(page.locator('.turn')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('draft.png') });
    await page.locator('.thread-link').first().click();
    await expect(input(page)).toHaveValue('原会话保留');
    expect(posts).toEqual([]);
  });

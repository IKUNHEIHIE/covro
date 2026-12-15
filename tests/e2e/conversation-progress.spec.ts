import { expect, test } from '@playwright/test';
import { confirmCompatibility, controlRuntime } from './helpers';

test('shows progress from submission through tool execution and stops after completion', async ({
  page,
  request,
}, testInfo) => {
  await controlRuntime(request, { reset: true });
  await page.goto('/');
  await confirmCompatibility(page);
  const progress = page.locator('.conversation-progress');
  const input = page.getByRole('textbox', { name: '任务内容', exact: true });
  const send = page.getByRole('button', { name: '发送任务', exact: true });
  let release!: () => void;
  const created = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/projects/*/threads', async (route) => {
    if (route.request().method() === 'POST') await created;
    await route.continue();
  });
  await input.fill('[delay-start] [activity-stream] 运行测试并检查文件变更');
  await send.click();
  try {
    await expect(progress).toHaveText('正在发送');
  } finally {
    release();
  }
  await expect(progress).toHaveText('正在思考');
  await expect(progress.locator('.work-shimmer')).toHaveCSS('animation-name', 'sweep-label');
  await page
    .locator('.conversation-content')
    .screenshot({ path: testInfo.outputPath('thinking.png') });
  const group = page.locator('.activity-group').first();
  await group.locator(':scope > summary').click();
  await expect(progress).toHaveCount(0);
  const active = group.locator('.activity-command .activity-trace');
  await expect(active).toHaveCSS('animation-name', 'trace-terminal');
  await page
    .locator('.conversation-content')
    .screenshot({ path: testInfo.outputPath('executing.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(active).toHaveCSS('animation-name', 'none');
  await expect(group.locator(':scope > summary .work-shimmer')).toHaveCSS('animation-name', 'none');
  await expect(group.locator(':scope > summary .work-shimmer')).not.toHaveCSS(
    'color',
    'rgba(0, 0, 0, 0)',
  );
  await page
    .locator('.conversation-content')
    .screenshot({ path: testInfo.outputPath('mobile.png') });
  await expect(page.locator('.turn-heading .status').last()).toHaveText('已完成');
  await expect(page.locator('.activity-trace, .work-shimmer, .conversation-progress')).toHaveCount(
    0,
  );
  await expect(group.locator('.activity-command .activity-icon')).toBeVisible();
});

import { expect, test, type Browser, type Page } from '@playwright/test';
import { MOCK_USER_ID, MockSupabaseCloud } from './mock-supabase';

async function addBook(page: Page, title: string, ratingGroup = 'top0'): Promise<void> {
  await page.locator('#topAddBtn').click();
  await page.locator('#title').fill(title);
  await page.locator('#status').selectOption('已完结');
  await page.locator('#ratingGroup').selectOption(ratingGroup);
  await page.locator('#bookForm button[type="submit"]').click();
  await expect(page.locator('#bookModal')).not.toHaveClass(/open/);
}

test.describe('阅屿 · 云同步与规范化表端到端', () => {
  let cloud: MockSupabaseCloud;

  test.beforeEach(() => {
    cloud = new MockSupabaseCloud();
  });

  test('新增书籍自动双写 JSONB 快照与规范化表，并启用 v2 排行榜视图', async ({ browser }) => {
    const context = await browser.newContext();
    await cloud.install(context);
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept());
    await page.goto('/index.html');
    await expect(page.locator('#resultCount')).toBeVisible();

    await addBook(page, '双写验证之书', 'top0');

    // 防抖 1.2s 后应同时写入两张表
    await expect.poll(async () => cloud.getNormalizedBooks().length, { timeout: 10_000 }).toBe(1);
    const legacy = cloud.getLegacyRow();
    expect(legacy).toBeTruthy();
    expect((legacy!.books as Array<Record<string, unknown>>)[0].title).toBe('双写验证之书');
    const row = cloud.getNormalizedBooks()[0];
    expect(row.title).toBe('双写验证之书');
    expect(row.rating_group).toBe('top0');
    expect(row.rev).toBeGreaterThanOrEqual(1);
    expect(row.deleted_at).toBeNull();
    expect(row.protagonists).toEqual([]);
    expect(cloud.getAppearance()?.style).toBe('paper');
    expect(cloud.calls.some((c) => c.table === 'reading_books' && c.op === 'upsert')).toBe(true);
    expect(cloud.calls.some((c) => c.table === 'reading_appearance' && c.op === 'upsert')).toBe(true);

    await page.locator('[data-tab="ranking"]').click();
    await expect(page.locator('#sqlRankingStatus')).toContainText('已连接数据库视图');
    await context.close();
  });

  test('跨设备删除同步：A 设备删除后 B 设备合并不会复活', async ({ browser }: { browser: Browser }) => {
    const ctxA = await browser.newContext();
    await cloud.install(ctxA);
    const pageA = await ctxA.newPage();
    pageA.on('dialog', (d) => d.accept());
    await pageA.goto('/index.html');
    await addBook(pageA, '跨设备同步之书');
    await expect.poll(async () => cloud.getNormalizedBooks().length, { timeout: 10_000 }).toBe(1);

    // 设备 B 首次登录：智能合并云端数据
    const ctxB = await browser.newContext();
    await cloud.install(ctxB);
    const pageB = await ctxB.newPage();
    pageB.on('dialog', (d) => d.accept());
    await pageB.goto('/index.html');
    await expect(pageB.locator('#bookGrid')).toContainText('跨设备同步之书');
    await expect(pageB.locator('#resultCount')).toHaveText('1 本书');

    // 设备 A 删除并同步墓碑
    await pageA.locator('#bookGrid [data-action="detail"]').first().click();
    await pageA.locator('#detailDelete').click();
    await expect(pageA.locator('#resultCount')).toHaveText('0 本书');
    await expect
      .poll(async () => {
        const row = cloud.getNormalizedBooks().find((x) => x.title === '跨设备同步之书');
        return Boolean(row?.deleted_at);
      }, { timeout: 10_000 })
      .toBe(true);

    // 设备 B 手动立即同步：应用墓碑，刷新后不复活
    await pageB.locator('#moreBtn').click();
    await expect(pageB.locator('#moreMenu')).toHaveClass(/open/);
    await pageB.locator('#accountBtn').click();
    await expect(pageB.locator('#accountModal')).toHaveClass(/open/);
    await pageB.locator('#syncNowBtn').click();
    await expect(pageB.locator('#resultCount')).toHaveText('0 本书');
    await pageB.reload();
    await expect(pageB.locator('#resultCount')).toHaveText('0 本书');

    await ctxA.close();
    await ctxB.close();
  });

  test('规范化表未创建时自动降级到 JSONB 快照，功能不中断', async ({ browser }) => {
    cloud.normalizedEnabled = false;
    cloud.seedLegacyRow(MOCK_USER_ID, [
      {
        id: 'legacy0001',
        title: '旧表快照之书',
        status: '已完结',
        rev: 2,
        ratingGroup: '还行吧',
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
    ]);

    const context = await browser.newContext();
    await cloud.install(context);
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept());
    await page.goto('/index.html');
    await expect(page.locator('#bookGrid')).toContainText('旧表快照之书');

    await addBook(page, '降级后新增之书');
    await expect
      .poll(async () => {
        const books = cloud.getLegacyRow()?.books as Array<Record<string, unknown>> | undefined;
        return Boolean(books?.some((b) => b.title === '降级后新增之书'));
      }, { timeout: 10_000 })
      .toBe(true);
    await expect(page.locator('#cloudStatus')).toContainText('已同步到云端');
    expect(cloud.getNormalizedBooks()).toHaveLength(0);
    await context.close();
  });
});

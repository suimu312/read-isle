import { expect, test, type Page } from '@playwright/test';

/** 阻止引导流程访问外部 SDK CDN，本地用例不依赖外网。 */
const stubSdk = () => {
  Object.assign(window, { supabase: { createClient: () => null } });
};

async function openAddBook(page: Page): Promise<void> {
  await page.locator('#topAddBtn').click();
  await expect(page.locator('#bookModal')).toHaveClass(/open/);
}

async function openMore(page: Page): Promise<void> {
  await page.locator('#moreBtn').click();
  await expect(page.locator('#moreMenu')).toHaveClass(/open/);
}

async function addBook(
  page: Page,
  opts: { title: string; author?: string; status?: string; startDate?: string; finishDate?: string; ratingGroup?: string }
): Promise<void> {
  await openAddBook(page);
  await page.locator('#title').fill(opts.title);
  if (opts.author) await page.locator('#author').fill(opts.author);
  if (opts.status) await page.locator('#status').selectOption(opts.status);
  if (opts.startDate) await page.locator('#startDate').fill(opts.startDate);
  if (opts.finishDate) await page.locator('#finishDate').fill(opts.finishDate);
  if (opts.ratingGroup) await page.locator('#ratingGroup').selectOption(opts.ratingGroup);
  await page.locator('#bookForm button[type="submit"]').click();
  await expect(page.locator('#bookModal')).not.toHaveClass(/open/);
}

const storedBooks = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('read-isle-books-v1') || '[]') as Array<Record<string, unknown>>);

test.describe('阅屿 · 本地核心流程', () => {
  test.beforeEach(async ({ page, context }) => {
    await context.route('**/*supabase-js*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
    );
    await context.addInitScript(stubSdk);
    await page.goto('/index.html');
    await expect(page.locator('#resultCount')).toBeVisible();
  });

  test('新增书籍后刷新仍在，并写入逻辑修订号', async ({ page }) => {
    await addBook(page, {
      title: '雾港来信',
      author: '林间风',
      status: '已完结',
      startDate: '2026-04-01',
      finishDate: '2026-04-05',
      ratingGroup: 'top0',
    });
    await expect(page.locator('#bookGrid')).toContainText('雾港来信');
    await expect(page.locator('#bookGrid')).toContainText('top0');
    await expect(page.locator('#resultCount')).toHaveText('1 本书');

    const rows = await storedBooks(page);
    expect(rows).toHaveLength(1);
    expect(rows[0].rev).toBeGreaterThanOrEqual(1);
    expect(rows[0].ratingGroup).toBe('top0');
    expect(rows[0].deletedAt).toBeFalsy();

    await page.reload();
    await expect(page.locator('#bookGrid')).toContainText('雾港来信');
    await expect(page.locator('#resultCount')).toHaveText('1 本书');
  });

  test('编辑与软删除：刷新后已删书籍不会复活', async ({ page }) => {
    await addBook(page, { title: '旧书名', author: '作者甲' });
    await page.locator('#bookGrid [data-action="edit"]').first().click();
    await page.locator('#title').fill('新书名');
    await page.locator('#bookForm button[type="submit"]').click();
    await expect(page.locator('#bookGrid')).toContainText('新书名');

    const beforeDelete = (await storedBooks(page))[0];
    page.on('dialog', (d) => d.accept());
    await page.locator('#bookGrid [data-action="detail"]').first().click();
    await page.locator('#detailDelete').click();
    await expect(page.locator('#resultCount')).toHaveText('0 本书');

    const afterDelete = (await storedBooks(page))[0];
    expect(afterDelete.deletedAt).toBeTruthy();
    expect(Number(afterDelete.rev)).toBeGreaterThan(Number(beforeDelete.rev));

    await page.reload();
    await expect(page.locator('#resultCount')).toHaveText('0 本书');
    await expect(page.locator('#bookGrid')).not.toContainText('新书名');
  });

  test('日历标记读完：从未完结书中选一本并写入完结日期', async ({ page }) => {
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const firstOfMonth = today.slice(0, 8) + '01';
    await addBook(page, { title: '未完结的灯塔', status: '阅读中', startDate: firstOfMonth });

    await page.locator('#calToday').click();
    await expect(page.locator('#selectedDayPanel')).toContainText('未完结的灯塔');
    await page.locator('#selectedDayPanel [data-action="open-finish"]').click();
    await expect(page.locator('#finishModal')).toHaveClass(/open/);
    await page.locator('#finishList [data-action="mark-finish"]').first().click();
    await expect(page.locator('#finishModal')).not.toHaveClass(/open/);
    await expect(page.locator('#selectedDayPanel')).toContainText('完结日');

    const rows = await storedBooks(page);
    expect(rows[0].finishDate).toBe(today);
    expect(rows[0].status).toBe('已完结');
  });

  test('批量导入：解析预览后确认入库', async ({ page }) => {
    page.on('dialog', (d) => d.accept());
    await openMore(page);
    await page.locator('#batchImportBtn').click();
    await page.locator('#batchDates').fill('2026.4.01-4.05《雾港来信》 4月5日20:19');
    await page.locator('#batchParseBtn').click();
    await expect(page.locator('#batchCommitBtn')).toBeEnabled();
    await expect(page.locator('#batchPreview')).toContainText('雾港来信');
    await page.locator('#batchCommitBtn').click();
    await expect(page.locator('#resultCount')).toHaveText('1 本书');
    await expect(page.locator('#bookGrid')).toContainText('雾港来信');
  });

  test('JSON 备份导出与导入可完整恢复书架', async ({ page }) => {
    await addBook(page, { title: '备份测试书', author: '备份作者', ratingGroup: '顶级' });
    await openMore(page);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#exportBtn').click(),
    ]);
    const backupPath = await download.path();
    expect(backupPath).toBeTruthy();

    await page.evaluate(() => localStorage.removeItem('read-isle-books-v1'));
    await page.reload();
    await expect(page.locator('#resultCount')).toHaveText('0 本书');

    page.on('dialog', (d) => d.accept());
    await page.locator('#importFile').setInputFiles(backupPath!);
    await expect(page.locator('#bookGrid')).toContainText('备份测试书');
  });

  test('移动端 390×844 视口无横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    await openAddBook(page);
    const modalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(modalOverflow).toBeLessThanOrEqual(1);
  });
});

import { describe, expect, it } from 'vitest';
import { duration, filteredBooks, quoteEntries, statsFor, totalReadingDays } from '../src/selectors';
import type { Book } from '../src/types';

const b = (over: Partial<Book> = {}): Book => ({
  id: 'x',
  title: '测试书',
  status: '已完结',
  ...over,
});

describe('书籍派生逻辑', () => {
  it('duration 计算含首尾天数且拒绝倒序日期', () => {
    expect(duration(b({ startDate: '2026-04-01', finishDate: '2026-04-05' }))).toBe(5);
    expect(duration(b({ startDate: '2026-04-05', finishDate: '2026-04-01' }))).toBeNull();
    expect(duration(b({ startDate: '2026-04-01' }))).toBeNull();
  });

  it('totalReadingDays 合并重叠阅读区间，同一天只计一次', () => {
    const list = [
      b({ id: '1', startDate: '2026-04-01', finishDate: '2026-04-05' }),
      b({ id: '2', startDate: '2026-04-03', finishDate: '2026-04-08' }),
      b({ id: '3', startDate: '2026-05-10', finishDate: '2026-05-10' }),
    ];
    expect(totalReadingDays(list)).toBe(9);
    expect(totalReadingDays([])).toBe(0);
  });

  it('filteredBooks 默认排序与筛选行为符合书架约定', () => {
    const list = [
      b({ id: '1', title: '甲', author: '林间风', status: '已完结', finishDate: '2026-01-01', startDate: '2025-12-25' }),
      b({ id: '2', title: '乙', author: '苏晚', status: '已完结', finishDate: '2026-03-01', startDate: '2026-02-01' }),
      b({ id: '3', title: '丙', author: '林间风', status: '想读' }),
    ];
    expect(filteredBooks(list, {
      tab: 'shelf', q: '', status: 'all', type: 'all', year: 'all', month: 'all', author: '', sort: 'start',
    }).map((x) => x.id)).toEqual(['2', '1']);
    expect(filteredBooks(list, {
      tab: 'shelf', q: '', status: 'all', type: 'all', year: 'all', month: 'all', author: '林间风', sort: 'title',
    }).map((x) => x.id)).toEqual(['1']);
    expect(filteredBooks(list, {
      tab: 'waiting', q: '', status: 'all', type: 'all', year: 'all', month: 'all', author: '', sort: 'title',
    }).map((x) => x.id)).toEqual(['3']);
  });

  it('statsFor 按年份聚合字数与月份', () => {
    const list = [
      b({ id: '1', words: 100000, finishDate: '2026-01-10', type: '奇幻,冒险' }),
      b({ id: '2', words: 200000, finishDate: '2026-01-20', type: '科幻' }),
      b({ id: '3', words: 300000, finishDate: '2025-07-20', type: '科幻' }),
    ];
    const s = statsFor(list, '2026');
    expect(s.arr).toHaveLength(2);
    expect(s.words).toBe(300000);
    expect(s.monthly[0]).toBe(300000);
    expect(s.typeEntries.find(([k]) => k === '奇幻')?.[1]).toBe(1);
  });

  it('quoteEntries 只返回有摘录的书，并按作者过滤', () => {
    const list = [
      b({ id: '1', quote: ' 海雾散去 ', author: '林间风', finishDate: '2026-01-01' }),
      b({ id: '2', quote: '   ', author: '苏晚' }),
      b({ id: '3', quote: '星河滚烫', author: '苏晚', finishDate: '2026-02-01' }),
    ];
    expect(quoteEntries(list).map((x) => x.id)).toEqual(['3', '1']);
    expect(quoteEntries(list, '林间风').map((x) => x.id)).toEqual(['1']);
  });

  it('软删除墓碑不会进入书架、统计与摘录（UI 回归）', () => {
    const filters = {
      tab: 'shelf' as const, q: '', status: 'all', type: 'all', year: 'all',
      month: 'all', author: '', sort: 'start',
    };
    const list = [
      b({ id: '1', title: '活着', status: '已完结', words: 1000, quote: '摘录', finishDate: '2026-04-05' }),
      b({ id: '2', title: '已删', status: '已完结', words: 9000, quote: '不该出现', finishDate: '2026-04-05', deletedAt: '2026-06-01T00:00:00.000Z' }),
    ];
    expect(filteredBooks(list, filters).map((x) => x.id)).toEqual(['1']);
    expect(statsFor(list, 'all').words).toBe(1000);
    expect(quoteEntries(list).map((x) => x.id)).toEqual(['1']);
  });
});

import { describe, expect, it } from 'vitest';
import {
  contentSignature,
  effectiveRev,
  mergeBooks,
  pruneTombstones,
  softDeleteBook,
  touchBook,
  visibleBooks,
} from '../src/merge';
import type { Book } from '../src/types';

const book = (over: Partial<Book> = {}): Book => ({
  id: 'b1',
  title: '雾港来信',
  status: '已完结',
  rev: 1,
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

describe('逻辑修订号与墓碑合并', () => {
  it('支持旧版无 rev 数据：从 updatedAt 推断有效修订号', () => {
    expect(effectiveRev({ id: 'x', title: '旧书', status: '已完结', updatedAt: '2026-03-01T00:00:00.000Z' })).toBe(1);
    expect(effectiveRev({ id: 'x', title: '旧书', status: '已完结' })).toBe(0);
    expect(effectiveRev(book({ rev: 7 }))).toBe(7);
  });

  it('设备时钟偏差下仍以逻辑修订号裁决，不让旧内容覆盖新内容', () => {
    // A 设备时间快 3 天，但 rev 更低；B 设备时间慢，但 rev 更高
    const staleWithFutureTime = book({ title: '旧标题', rev: 2, updatedAt: '2030-01-01T00:00:00.000Z' });
    const freshWithPastTime = book({ title: '新标题', rev: 5, updatedAt: '2020-01-01T00:00:00.000Z' });
    const m = mergeBooks([freshWithPastTime], [staleWithFutureTime]);
    expect(m.merged).toHaveLength(1);
    expect(m.merged[0].title).toBe('新标题');
    expect(m.fromLocal).toBe(1);
  });

  it('软删除后跨设备同步不再复活', () => {
    const liveOnCloud = book({ title: '雾港来信', rev: 3 });
    const deletedLocally = softDeleteBook(book({ title: '雾港来信', rev: 3 }), '2026-06-01T00:00:00.000Z');
    expect(deletedLocally.rev).toBe(4);
    expect(deletedLocally.deletedAt).toBe('2026-06-01T00:00:00.000Z');

    const m = mergeBooks([deletedLocally], [liveOnCloud]);
    expect(m.merged).toHaveLength(0);
    expect(m.appliedDeletes).toBe(1);

    // 反向：云端删除、本机仍存活
    const m2 = mergeBooks([liveOnCloud], [deletedLocally]);
    expect(m2.merged).toHaveLength(0);
    expect(m2.appliedDeletes).toBe(1);
  });

  it('rev 相等时删除优先于存活，且两端合并结果一致', () => {
    const live = book({ rev: 4 });
    const dead = book({ rev: 4, deletedAt: '2026-06-01T00:00:00.000Z' });
    expect(mergeBooks([dead], [live]).merged).toHaveLength(0);
    expect(mergeBooks([live], [dead]).merged).toHaveLength(0);
  });

  it('rev 相等且内容冲突时确定性收敛：对称换边得到相同胜者', () => {
    const a = book({ rev: 4, title: '版本甲' });
    const b = book({ rev: 4, title: '版本乙' });
    const left = mergeBooks([a], [b]);
    const right = mergeBooks([b], [a]);
    expect(left.merged[0].title).toBe(right.merged[0].title);
    expect(left.conflicts).toBe(1);
    expect(right.conflicts).toBe(1);
  });

  it('内容签名忽略展示与同步元字段，避免假冲突', () => {
    const a = book({ rev: 4, calendarColor: '#123456', sourceFile: 'a.txt' });
    const b = book({ rev: 4, calendarColor: '#abcdef', sourceFile: 'b.txt' });
    expect(contentSignature(a)).toBe(contentSignature(b));
    expect(mergeBooks([a], [b]).conflicts).toBe(0);
  });

  it('touchBook 递增 rev 并保证 updatedAt 单调', () => {
    const b = book({ rev: 10, updatedAt: '2030-01-01T00:00:00.000Z' });
    const next = touchBook(b, { title: '改名' }, '2026-01-01T00:00:00.000Z');
    expect(next.rev).toBe(11);
    expect(next.title).toBe('改名');
    expect(Date.parse(next.updatedAt)).toBeGreaterThan(Date.parse(b.updatedAt!));
  });

  it('visibleBooks 过滤墓碑，pruneTombstones 仅清理过期墓碑', () => {
    const list = [
      book({ id: 'a' }),
      book({ id: 'b', deletedAt: '2026-01-01T00:00:00.000Z' }),
      book({ id: 'c', deletedAt: '2026-06-01T00:00:00.000Z' }),
    ];
    expect(visibleBooks(list).map((x) => x.id)).toEqual(['a']);
    const now = Date.parse('2026-06-10T00:00:00.000Z');
    expect(pruneTombstones(list, now, 30 * 86400000).map((x) => x.id)).toEqual(['a', 'c']);
  });

  it('旧评级在合并输出时自动迁移', () => {
    const m = mergeBooks([book({ ratingGroup: '夯' })], []);
    expect(m.merged[0].ratingGroup).toBe('top0');
  });
});

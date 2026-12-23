import { describe, expect, it, vi } from 'vitest';
import {
  fromAppearanceRow,
  fromBookRow,
  fromBookRows,
  isMissingRelationError,
  loadNormalizedAppearance,
  loadNormalizedBooks,
  toAppearanceRow,
  toBookRow,
  toBookRows,
  writeNormalizedSnapshot,
} from '../src/db-normalized';
import { mergeBookRecords, softDeleteBook } from '../src/merge';
import type { Appearance, Book, SupabaseLike } from '../src/types';
import { DEFAULT_APPEARANCE } from '../src/constants';

const book = (over: Partial<Book> = {}): Book => ({
  id: 'btest001',
  title: '雾港来信',
  status: '已完结',
  rev: 3,
  updatedAt: '2026-05-01T10:00:00.000Z',
  ...over,
});

const makeClient = (handlers: {
  select?: (table: string) => Promise<{ data: unknown; error: { message: string } | null }>;
  upsert?: (table: string, payload: unknown) => Promise<{ error: { message: string } | null }>;
}): SupabaseLike => ({
  auth: {
    getSession: async () => ({ data: { session: null } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    signUp: async () => ({ data: { session: null, user: null }, error: null }),
    signInWithPassword: async () => ({ error: null }),
    signOut: async () => ({ error: null }),
  },
  from: (table: string) => ({
    select: () => {
      const run = () => handlers.select ? handlers.select(table) : Promise.resolve({ data: [], error: null });
      const one = async () => {
        const r = await run();
        const d = Array.isArray(r.data) ? (r.data[0] ?? null) : r.data;
        return { data: d as Record<string, unknown> | null, error: r.error };
      };
      const chain = () => Object.assign(run(), { maybeSingle: one });
      return { eq: chain, maybeSingle: one };
    },
    upsert: (payload: unknown) =>
      handlers.upsert ? handlers.upsert(table, payload) : Promise.resolve({ error: null }),
  }),
  storage: {
    from: () => ({
      upload: async () => ({ error: null }),
      getPublicUrl: () => ({ data: { publicUrl: '' } }),
    }),
  },
  functions: { invoke: async () => ({ data: null, error: null }) },
});

describe('规范化表行映射', () => {
  it('Book 与 reading_books 行双向转换保留墓碑、rev 与全部业务字段', () => {
    const b = book({
      shortName: '雾港',
      author: '林深',
      protagonists: ['阿岚', '沈舟'],
      type: '小说',
      words: 182000,
      chapterCount: 42,
      ratingGroup: '夯',
      rankOrder: 2,
      relationshipTags: '双主角',
      coverColor: 'blue',
      calendarColor: '#456d7a',
      startDate: '2026-01-05',
      finishDate: '2026-01-20',
      finishTime: '21:30',
      dateSource: 'manual',
      source: '朋友推荐',
      quote: '潮水退去后才看见灯塔',
      notes: '结构很稳',
      cover: 'https://example.com/cover.jpg',
      coverRef: 'cov_btest001',
      sourceFile: '雾港来信.txt',
      createdAt: '2026-01-01T00:00:00.000Z',
      ...softDeleteBook(book({}), '2026-06-01T00:00:00.000Z'),
    });
    const row = toBookRow('user-1', b);
    expect(row.user_id).toBe('user-1');
    expect(row.rating_group).toBe('top0');
    expect(row.protagonists).toEqual(['阿岚', '沈舟']);
    expect(row.deleted_at).toBe('2026-06-01T00:00:00.000Z');
    expect(row.rev).toBe(4);

    const back = fromBookRow(row);
    expect(back.id).toBe(b.id);
    expect(back.title).toBe(b.title);
    expect(back.ratingGroup).toBe('top0');
    expect(back.protagonists).toEqual(['阿岚', '沈舟']);
    expect(back.deletedAt).toBe('2026-06-01T00:00:00.000Z');
    expect(back.rev).toBe(4);
    expect(back.words).toBe(182000);
    expect(back.coverRef).toBe('cov_btest001');
    expect(back.startDate).toBe('2026-01-05');
  });

  it('空值与非法旧数据做防御性归一化，不让 CHECK 约束炸掉迁移', () => {
    const row = toBookRow('u1', book({ title: '   ', ratingGroup: '', rev: 0, words: -5 }));
    expect(row.title).toBe('未命名书籍');
    expect(row.rating_group).toBeNull();
    expect(row.rev).toBe(1);
    expect(row.words).toBeNull();
    expect(fromBookRow({ id: 'x', title: '旧书', protagonists: '甲、乙', rating_group: '人上人' }).ratingGroup).toBe('还行吧');
    expect(fromBookRow({ id: 'x', title: '旧书', protagonists: '甲、乙' }).protagonists).toEqual(['甲', '乙']);
  });

  it('批量转换过滤无 id 的脏记录', () => {
    const rows = toBookRows('u1', [book(), { ...book(), id: '' }]);
    expect(rows).toHaveLength(1);
    expect(fromBookRows(rows)[0].id).toBe('btest001');
  });

  it('外观行映射对 opacity/blur 做区间钳制并忽略 null 字段', () => {
    const a: Appearance = { ...DEFAULT_APPEARANCE, opacity: 150, blur: -3, mode: 'invalid', style: 'studio' };
    const row = toAppearanceRow('u1', a);
    expect(row.opacity).toBe(100);
    expect(row.blur).toBe(0);
    expect(row.mode).toBe('light');
    expect(row.style).toBe('studio');
    expect(fromAppearanceRow(row)).toMatchObject({ opacity: 100, blur: 0, style: 'studio' });
    expect(fromAppearanceRow({ theme: null, opacity: null })).toEqual({});
    expect(fromAppearanceRow(null)).toBeNull();
  });
});

describe('规范化表读写与降级', () => {
  const missing = { message: 'Could not find the table public.reading_books in schema public' };

  it('识别各类表/视图缺失错误', () => {
    expect(isMissingRelationError(missing)).toBe(true);
    expect(isMissingRelationError({ message: 'relation "public.reading_books" does not exist' })).toBe(true);
    expect(isMissingRelationError(new Error('PGRST205'))).toBe(true);
    expect(isMissingRelationError({ message: 'new row violates check constraint' })).toBe(false);
  });

  it('表未创建时读取返回 null、双写返回 false，不抛异常', async () => {
    const client = makeClient({
      select: async () => ({ data: null, error: missing }),
      upsert: async () => ({ error: missing }),
    });
    expect(await loadNormalizedBooks(client, 'u1')).toBeNull();
    expect(await loadNormalizedAppearance(client, 'u1')).toBeNull();
    expect(await writeNormalizedSnapshot(client, 'u1', [book()], DEFAULT_APPEARANCE)).toBe(false);
  });

  it('真实约束错误照常上抛，不被当成降级吞掉', async () => {
    const err = { message: 'new row violates check constraint "reading_books_rating_group_check"' };
    const client = makeClient({ upsert: async () => ({ error: err }) });
    await expect(writeNormalizedSnapshot(client, 'u1', [book()], DEFAULT_APPEARANCE)).rejects.toEqual(err);
  });

  it('双写规范化表时写入完整行数组与外观行', async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const client = makeClient({ upsert });
    const ok = await writeNormalizedSnapshot(client, 'u1', [book(), softDeleteBook(book({ id: 'b2' }), '2026-06-01T00:00:00.000Z')], DEFAULT_APPEARANCE);
    expect(ok).toBe(true);
    expect(upsert).toHaveBeenCalledTimes(2);
    const booksPayload = upsert.mock.calls[0][1] as Array<Record<string, unknown>>;
    expect(booksPayload).toHaveLength(2);
    expect(booksPayload[1].deleted_at).toBe('2026-06-01T00:00:00.000Z');
    expect((upsert.mock.calls[1][1] as Record<string, unknown>).user_id).toBe('u1');
  });
});

describe('双表记录收敛', () => {
  it('JSONB 快照与规范化表按 rev 收敛并保留墓碑，对称换边结果一致', () => {
    const live = book({ title: '旧版', rev: 2 });
    const deleted = softDeleteBook(book({ title: '旧版', rev: 2 }), '2026-06-01T00:00:00.000Z');
    const a = mergeBookRecords([live], [deleted]);
    const b = mergeBookRecords([deleted], [live]);
    expect(a).toHaveLength(1);
    expect(a[0].deletedAt).toBe('2026-06-01T00:00:00.000Z');
    expect(a[0].rev).toBe(3);
    expect(b[0].deletedAt).toBe(a[0].deletedAt);
  });
});

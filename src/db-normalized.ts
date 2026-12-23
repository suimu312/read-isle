import type { Appearance, Book, SupabaseLike } from './types';
import { normalizeTier, splitPeople } from './utils';

/** 规范化表名。与 supabase-schema-normalized.sql 保持一致。 */
export const BOOKS_TABLE = 'reading_books';
export const APPEARANCE_TABLE = 'reading_appearance';
export const RANKING_V2_VIEW = 'reading_ranking_v2';

/** 判断错误是否属于「规范化表/视图尚未在云端创建」，用于自动降级到 JSONB 快照。 */
export function isMissingRelationError(error: unknown): boolean {
  const msg = String((error as { message?: string })?.message || error || '');
  return /could not find the table|relation .* does not exist|schema cache|PGRST205|42P01|42703/i.test(msg);
}

const nullable = (v: unknown): string | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  return String(v);
};

const nonNegativeInt = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

/** Book -> reading_books 行：驼峰转蛇形，protagonists 统一存为 jsonb 数组。 */
export function toBookRow(userId: string, b: Book): Record<string, unknown> {
  const title = String(b.title || '').trim().slice(0, 300) || '未命名书籍';
  const rev = Number.isFinite(b.rev) && (b.rev || 0) > 0 ? Math.floor(b.rev!) : 1;
  return {
    user_id: userId,
    id: String(b.id).slice(0, 64),
    title,
    short_name: nullable(b.shortName)?.slice(0, 300) ?? null,
    author: nullable(b.author)?.slice(0, 300) ?? null,
    protagonists: splitPeople(b.protagonists),
    type: nullable(b.type)?.slice(0, 120) ?? null,
    words: nonNegativeInt(b.words) ?? null,
    chapter_count: nonNegativeInt(b.chapterCount) ?? null,
    rating_group: normalizeTier(b.ratingGroup || '') || null,
    rank_order: b.rankOrder === undefined || b.rankOrder === null ? null : Number(b.rankOrder),
    relationship_tags: nullable(b.relationshipTags)?.slice(0, 500) ?? null,
    status: nullable(b.status) || '已完结',
    cover_color: nullable(b.coverColor) ?? null,
    calendar_color: nullable(b.calendarColor) ?? null,
    start_date: nullable(b.startDate) ?? null,
    finish_date: nullable(b.finishDate) ?? null,
    finish_time: nullable(b.finishTime) ?? null,
    date_source: nullable(b.dateSource) ?? null,
    source: nullable(b.source) ?? null,
    quote: nullable(b.quote) ?? null,
    notes: nullable(b.notes) ?? null,
    cover: nullable(b.cover) ?? null,
    cover_ref: nullable(b.coverRef) ?? null,
    source_file: nullable(b.sourceFile) ?? null,
    created_at: nullable(b.createdAt) ?? null,
    updated_at: nullable(b.updatedAt) ?? new Date().toISOString(),
    rev,
    deleted_at: nullable(b.deletedAt) ?? null,
  };
}

export const toBookRows = (userId: string, books: Book[]): Record<string, unknown>[] =>
  books.filter((b) => b && b.id != null && String(b.id)).map((b) => toBookRow(userId, b));

/** reading_books 行 -> Book：保留墓碑与逻辑修订号，直接参与本地合并。 */
export function fromBookRow(row: Record<string, unknown>): Book {
  const b: Book = {
    id: String(row.id),
    title: String(row.title || '未命名书籍'),
    status: String(row.status || '已完结'),
    updatedAt: nullable(row.updated_at),
    rev: Math.max(1, Math.floor(Number(row.rev) || 1)),
    deletedAt: nullable(row.deleted_at) ?? null,
  };
  const strFields: [keyof Book, string][] = [
    ['shortName', 'short_name'], ['author', 'author'], ['type', 'type'],
    ['ratingGroup', 'rating_group'], ['relationshipTags', 'relationship_tags'],
    ['coverColor', 'cover_color'], ['calendarColor', 'calendar_color'],
    ['startDate', 'start_date'], ['finishDate', 'finish_date'],
    ['finishTime', 'finish_time'], ['dateSource', 'date_source'], ['source', 'source'],
    ['quote', 'quote'], ['notes', 'notes'], ['cover', 'cover'],
    ['coverRef', 'cover_ref'], ['sourceFile', 'source_file'], ['createdAt', 'created_at'],
  ];
  for (const [key, col] of strFields) {
    const v = nullable(row[col]);
    if (v !== undefined) (b as unknown as Record<string, unknown>)[key] = v;
  }
  const prot = row.protagonists;
  if (Array.isArray(prot) && prot.length) b.protagonists = prot.map(String);
  else if (typeof prot === 'string' && prot.trim()) b.protagonists = splitPeople(prot);
  const words = nonNegativeInt(row.words);
  if (words !== undefined) b.words = words;
  const chapters = nonNegativeInt(row.chapter_count);
  if (chapters !== undefined) b.chapterCount = chapters;
  if (row.rank_order !== null && row.rank_order !== undefined) b.rankOrder = Number(row.rank_order);
  if (b.ratingGroup) b.ratingGroup = normalizeTier(b.ratingGroup);
  return b;
}

export const fromBookRows = (rows: Record<string, unknown>[]): Book[] => rows.map(fromBookRow);

/** Appearance -> reading_appearance 行 */
export function toAppearanceRow(userId: string, a: Appearance): Record<string, unknown> {
  const clamp = (v: unknown, fallback: number, max: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : fallback;
  };
  return {
    user_id: userId,
    theme: nullable(a.theme) ?? null,
    paper: nullable(a.paper) ?? null,
    opacity: clamp(a.opacity, 94, 100),
    wallpaper: nullable(a.wallpaper) ?? null,
    mode: ['light', 'dark', 'auto'].includes(a.mode) ? a.mode : 'light',
    style: ['paper', 'glass', 'studio'].includes(a.style) ? a.style : 'paper',
    blur: clamp(a.blur, 8, 40),
    g1: nullable(a.g1) ?? null,
    g2: nullable(a.g2) ?? null,
    updated_at: new Date().toISOString(),
  };
}

/** reading_appearance 行 -> Partial<Appearance>（null 字段不覆盖默认值） */
export function fromAppearanceRow(row: Record<string, unknown> | null | undefined): Partial<Appearance> | null {
  if (!row) return null;
  const out: Partial<Appearance> = {};
  const keys: (keyof Appearance)[] = ['theme', 'paper', 'wallpaper', 'mode', 'style', 'g1', 'g2'];
  for (const k of keys) {
    const v = nullable(row[k]);
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  if (row.opacity !== null && row.opacity !== undefined) out.opacity = clampNum(row.opacity, 94, 100);
  if (row.blur !== null && row.blur !== undefined) out.blur = clampNum(row.blur, 8, 40);
  return out;
}

const clampNum = (v: unknown, fallback: number, max: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : fallback;
};

/** 读取规范化书架；返回 null 表示规范化表尚未创建（自动降级信号）。 */
export async function loadNormalizedBooks(client: SupabaseLike, userId: string): Promise<Book[] | null> {
  const { data, error } = await client
    .from(BOOKS_TABLE)
    .select('*')
    .eq('user_id', userId);
  if (error) {
    if (isMissingRelationError(error)) return null;
    throw error;
  }
  return fromBookRows(Array.isArray(data) ? data : []);
}

export async function loadNormalizedAppearance(
  client: SupabaseLike,
  userId: string
): Promise<Partial<Appearance> | null> {
  const { data, error } = await client
    .from(APPEARANCE_TABLE)
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    if (isMissingRelationError(error)) return null;
    throw error;
  }
  return fromAppearanceRow(data);
}

/** 双写规范化表；返回 false 表示表尚未创建，已降级为仅写 JSONB 快照。 */
export async function writeNormalizedSnapshot(
  client: SupabaseLike,
  userId: string,
  books: Book[],
  appearance: Appearance
): Promise<boolean> {
  const rows = toBookRows(userId, books);
  if (rows.length) {
    const { error } = await client.from(BOOKS_TABLE).upsert(rows, { onConflict: 'user_id,id' });
    if (error) {
      if (isMissingRelationError(error)) return false;
      throw error;
    }
  }
  const { error } = await client.from(APPEARANCE_TABLE).upsert(toAppearanceRow(userId, appearance), { onConflict: 'user_id' });
  if (error) {
    if (isMissingRelationError(error)) return false;
    throw error;
  }
  return true;
}

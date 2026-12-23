import type { Book, SqlRankingState } from './types';
import { authorOf, isIsoDate, splitTags } from './utils';

/** 所有派生视图只基于可见书籍：软删除墓碑仅留作同步，不进入 UI 与统计。 */
const live = (list: Book[]): Book[] => list.filter((b) => !b.deletedAt);

export const duration = (b: Book): number | null => {
  if (!b.startDate || !b.finishDate) return null;
  const a = new Date(b.startDate + 'T00:00:00').getTime();
  const z = new Date(b.finishDate + 'T00:00:00').getTime();
  if (z < a) return null;
  return Math.floor((z - a) / 86400000) + 1;
};

export const doneBooks = (list: Book[]): Book[] => live(list).filter((b) => b.status === '已完结');
export const yearOf = (b: Book): string => (b.finishDate || '').slice(0, 4);

export function years(list: Book[]): string[] {
  return [...new Set([String(new Date().getFullYear()), ...live(list).map(yearOf).filter(Boolean)])]
    .sort()
    .reverse();
}

export function types(list: Book[]): string[] {
  const visible = live(list);
  const vals = visible.flatMap((b) => splitTags(b.type));
  if (visible.some((b) => !(b.type || '').trim())) vals.push('未分类');
  return [...new Set(vals)].sort((a, b) => a.localeCompare(b, 'zh'));
}

/** 合并重叠的阅读日期区间：同一天读完多本书只计一个自然日。 */
export function totalReadingDays(list: Book[]): number {
  const intervals: [string, string][] = [];
  for (const b of live(list)) {
    const s = b.startDate;
    const f = b.finishDate;
    if (isIsoDate(s) && isIsoDate(f) && f >= s) intervals.push([s, f]);
    else if (isIsoDate(f)) intervals.push([f, f]);
  }
  intervals.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  let total = 0;
  let start: string | null = null;
  let end: string | null = null;
  const span = (s: string, e: string): number =>
    Math.floor((Date.parse(e + 'T00:00:00Z') - Date.parse(s + 'T00:00:00Z')) / 86400000) + 1;
  for (const [a, z] of intervals) {
    if (start === null || end === null) {
      start = a;
      end = z;
      continue;
    }
    const next = new Date(end + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    if (a <= next.toISOString().slice(0, 10)) {
      if (z > end) end = z;
    } else {
      total += span(start, end);
      start = a;
      end = z;
    }
  }
  if (start !== null && end !== null) total += span(start, end);
  return total;
}

export interface ShelfFilters {
  tab: 'shelf' | 'waiting';
  q: string;
  status: string;
  type: string;
  year: string;
  month: string;
  author: string;
  sort: string;
}

export function filteredBooks(list: Book[], f: ShelfFilters): Book[] {
  const q = f.q.trim().toLowerCase();
  const arr = live(list).filter((b) => {
    if (f.tab === 'waiting' && b.status !== '想读') return false;
    if (f.tab === 'shelf' && b.status === '想读') return false;
    if (f.author && authorOf(b) !== f.author) return false;
    const hay = [b.title, b.author, b.type, b.notes, b.quote, ...(Array.isArray(b.protagonists) ? b.protagonists : [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const noFinishDate = !b.finishDate;
    const matchesYear = f.year === 'all' || (noFinishDate && f.month === 'all') || yearOf(b) === f.year;
    const matchesMonth = f.month === 'all' || (!noFinishDate && (b.finishDate || '').slice(5, 7) === f.month);
    return (
      (!q || hay.includes(q)) &&
      (f.status === 'all' || b.status === f.status) &&
      (f.type === 'all' ||
        (f.type === '未分类' ? !(b.type || '').trim() : splitTags(b.type).includes(f.type))) &&
      matchesYear &&
      matchesMonth
    );
  });
  arr.sort((a, b) =>
    f.sort === 'title'
      ? a.title.localeCompare(b.title, 'zh')
      : f.sort === 'author'
        ? (a.author || '').localeCompare(b.author || '', 'zh')
        : f.sort === 'words'
          ? Number(b.words) - Number(a.words)
          : f.sort === 'start'
            ? (b.startDate || '').localeCompare(a.startDate || '')
            : (b.finishDate || '').localeCompare(a.finishDate || '')
  );
  return arr;
}

export interface StatsSummary {
  arr: Book[];
  dated: Book[];
  words: number;
  avgDays: number;
  avgWords: number;
  monthly: number[];
  typeEntries: [string, number][];
  durations: number[];
}

export function statsFor(list: Book[], yr: string): StatsSummary {
  const arr = doneBooks(list).filter((b) => yr === 'all' || yearOf(b) === yr);
  const dated = arr.filter((b) => isIsoDate(b.finishDate));
  const words = dated.reduce((sum, b) => sum + Math.max(0, Number(b.words) || 0), 0);
  const durations = dated.map(duration).filter((n): n is number => n !== null && n > 0);
  const avgDays = durations.length ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10 : 0;
  const avgWords = dated.length ? Math.round(words / dated.length) : 0;
  const monthly = Array(12).fill(0) as number[];
  const tc: Record<string, number> = {};
  dated.forEach((b) => {
    const mi = Number((b.finishDate || '').slice(5, 7)) - 1;
    if (mi >= 0 && mi < 12) monthly[mi] += Math.max(0, Number(b.words) || 0);
    const labels = splitTags(b.type);
    if (!labels.length) tc['未分类'] = (tc['未分类'] || 0) + 1;
    else labels.forEach((t) => (tc[t] = (tc[t] || 0) + 1));
  });
  const typeEntries = Object.entries(tc).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'));
  return { arr, dated, words, avgDays, avgWords, monthly, typeEntries, durations };
}

export function quoteEntries(list: Book[], authorFilter = 'all'): Book[] {
  return live(list)
    .filter((b) => b.quote && b.quote.trim() && (authorFilter === 'all' || b.author === authorFilter))
    .sort((a, b) => (b.finishDate || '').localeCompare(a.finishDate || ''));
}

export function rankBooksFor(
  list: Book[],
  tier: string,
  sqlRanking: Map<string, number> | null,
  sqlRankingState: SqlRankingState
): Book[] {
  const local = live(list).filter((b) => b.ratingGroup === tier);
  const key = (b: Book) => (Number.isFinite(Number(b.rankOrder)) && b.rankOrder !== undefined ? Number(b.rankOrder) : 1e9);
  if (sqlRanking && sqlRankingState === 'ready' && local.some((b) => sqlRanking.has(String(b.id)))) {
    return local.sort(
      (a, b) =>
        (sqlRanking.get(String(a.id)) || 1e9) - (sqlRanking.get(String(b.id)) || 1e9) || key(a) - key(b)
    );
  }
  return local.sort((a, b) => key(a) - key(b) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

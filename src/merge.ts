import type { Book, MergeStats } from './types';
import { normalizeTier } from './utils';

/**
 * 跨设备合并策略（逻辑修订号 + 墓碑删除）：
 *
 * - 不再把设备墙上时钟 `updatedAt` 当作冲突主判据，避免设备时间偏差导致旧版本覆盖新版本。
 * - 每次本机写入使 `rev = max(本地 rev, 远端 rev) + 1`（Lamport 逻辑时钟思想）。
 * - 删除写 `deletedAt` 墓碑而非物理移除，合并时墓碑按 rev 传播，防止已删书籍被另一台设备复活。
 * - `rev` 相等且内容冲突时，用对称的内容签名做确定性裁决（两端独立合并得到相同结果），
 *   并遵循「删除优先」原则；`updatedAt` 仅作展示，不参与裁决。
 */
export function effectiveRev(b: Book): number {
  if (typeof b.rev === 'number' && Number.isFinite(b.rev) && b.rev > 0) {
    return Math.floor(b.rev);
  }
  const t = Date.parse(b.updatedAt || b.createdAt || '');
  return Number.isFinite(t) ? 1 : 0;
}

export const isTombstone = (b: Book): boolean => Boolean(b.deletedAt);

const SIGNATURE_KEYS = [
  'title',
  'shortName',
  'author',
  'protagonists',
  'type',
  'words',
  'chapterCount',
  'ratingGroup',
  'rankOrder',
  'relationshipTags',
  'status',
  'coverColor',
  'startDate',
  'finishDate',
  'finishTime',
  'quote',
  'notes',
  'cover',
  'coverRef',
  'createdAt',
  'dateSource',
  'source',
] as const;

/** 对称内容签名：排除 calendarColor / updatedAt / rev / __src 等非业务字段，保证两端收敛。 */
export function contentSignature(b: Book): string {
  return SIGNATURE_KEYS.map((k) => {
    const v = b[k];
    return k + '=' + (Array.isArray(v) ? v.join('、') : String(v ?? ''));
  }).join('|');
}

function hashString(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

type Winner = { winner: Book; conflict: boolean };

function pickWinner(local: Book, cloud: Book): Winner {
  const rl = effectiveRev(local);
  const rc = effectiveRev(cloud);
  if (rl !== rc) return { winner: rl > rc ? local : cloud, conflict: false };

  const dl = isTombstone(local);
  const dc = isTombstone(cloud);
  if (dl !== dc) return { winner: dl ? local : cloud, conflict: true };

  const sl = hashString(contentSignature(local));
  const sc = hashString(contentSignature(cloud));
  if (sl !== sc) return { winner: sl > sc ? local : cloud, conflict: true };
  return { winner: local, conflict: false };
}

/**
 * 合并两批书籍记录并保留墓碑（用于规范化表与 JSONB 快照双检）。
 * 与 mergeBooks 共享同一套 rev + 删除优先 + 对称签名裁决规则，保证两端收敛。
 */
export function mergeBookRecords(left: Book[], right: Book[]): Book[] {
  const byId = new Map<string, Book>();
  for (const b of right) if (b && b.id != null) byId.set(String(b.id), { ...b });
  for (const b of left) {
    if (!b || b.id == null) continue;
    const key = String(b.id);
    const cur = byId.get(key);
    byId.set(key, cur ? { ...pickWinner(b, cur).winner } : { ...b });
  }
  return Array.from(byId.values()).map((b) => ({ ...b, ratingGroup: normalizeTier(b.ratingGroup || '') }));
}

/** 合并本机与云端书籍列表，返回可见列表（已排除墓碑）及统计。 */
export function mergeBooks(localArr: Book[], cloudArr: Book[]): MergeStats {
  const byId = new Map<string, { book: Book; origin: 'local' | 'cloud' }>();
  let fromLocal = 0;
  let fromCloud = 0;
  let onlyLocal = 0;
  let onlyCloud = 0;
  let appliedDeletes = 0;
  let conflicts = 0;

  for (const b of cloudArr) {
    if (!b || b.id == null) continue;
    byId.set(String(b.id), { book: { ...b }, origin: 'cloud' });
  }

  for (const b of localArr) {
    if (!b || b.id == null) continue;
    const key = String(b.id);
    const cur = byId.get(key);
    if (!cur) {
      byId.set(key, { book: { ...b }, origin: 'local' });
      if (isTombstone(b)) appliedDeletes++;
      else onlyLocal++;
      continue;
    }
    const { winner, conflict } = pickWinner(b, cur.book);
    if (conflict) conflicts++;
    if (isTombstone(winner)) appliedDeletes++;
    byId.set(key, { book: { ...winner }, origin: winner === b ? 'local' : 'cloud' });
    if (winner === b) fromLocal++;
    else fromCloud++;
  }

  for (const { book, origin } of byId.values()) {
    if (origin === 'cloud' && !localArr.some((b) => String(b.id) === String(book.id))) {
      if (isTombstone(book)) appliedDeletes++;
      else onlyCloud++;
    }
  }

  const merged: Book[] = [];
  for (const { book } of byId.values()) {
    if (isTombstone(book)) continue;
    merged.push({ ...book, ratingGroup: normalizeTier(book.ratingGroup || '') });
  }
  return { merged, fromLocal, fromCloud, onlyLocal, onlyCloud, appliedDeletes, conflicts };
}

/** 只保留可见（未删除）书籍，供 UI 与统计使用。 */
export function visibleBooks(list: Book[]): Book[] {
  return list.filter((b) => !isTombstone(b));
}

/** 生成一次修改后的新版本：递增逻辑修订号并钳制显示时间。 */
export function touchBook(b: Book, patch: Partial<Book>, nowIso: string): Book {
  const nextRev = Math.max(effectiveRev(b), 0) + 1;
  const prev = Date.parse(b.updatedAt || '');
  const cur = Date.parse(nowIso);
  const ts = Number.isFinite(prev) && prev >= cur ? prev + 1 : cur;
  return {
    ...b,
    ...patch,
    rev: nextRev,
    updatedAt: new Date(ts).toISOString(),
  };
}

/** 软删除：写墓碑，递增逻辑修订号。 */
export function softDeleteBook(b: Book, nowIso: string): Book {
  return touchBook(b, { deletedAt: nowIso }, nowIso);
}

/** 物理清理超过 TTL 的墓碑，避免云端 JSON 无限膨胀。 */
export function pruneTombstones(list: Book[], nowMs: number, ttlMs: number): Book[] {
  return list.filter((b) => {
    if (!isTombstone(b)) return true;
    const t = Date.parse(b.deletedAt || '');
    return !Number.isFinite(t) || nowMs - t < ttlMs;
  });
}

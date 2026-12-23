import { APPEARANCE_KEY, BACKUP_THRESHOLD, DEFAULT_APPEARANCE, KEY, bookColors } from './constants';
import { coverCache, putCover } from './cover-db';
import { effectiveRev } from './merge';
import type { AppState, ChangeReason } from './store';
import type { Appearance, Book } from './types';
import { assignCalendarColors, normalizeTier } from './utils';

const $ = (id: string) => document.getElementById(id);

/** 一次性迁移旧版内联 base64 封面到 IndexedDB，并规范化评级与逻辑修订号。 */
async function migrateBooks(list: Book[]): Promise<Book[]> {
  let coverMigrated = false;
  let tierMigrated = false;
  let revMigrated = false;
  const out: Book[] = [];
  for (const b of list) {
    const next: Book = { ...b };
    if (typeof next.cover === 'string' && next.cover.startsWith('data:image/')) {
      const ref = 'cov_' + String(next.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      await putCover(ref, next.cover);
      coverCache.set(ref, next.cover);
      next.coverRef = ref;
      next.cover = undefined;
      coverMigrated = true;
    }
    const nt = normalizeTier(next.ratingGroup || '');
    if (nt !== next.ratingGroup) {
      next.ratingGroup = nt;
      tierMigrated = true;
    }
    if (!effectiveRev(next)) {
      next.rev = 1;
      revMigrated = true;
    }
    out.push(next);
  }
  if (coverMigrated) console.info('阅屿：已将封面迁移到本地图片库，书架存储空间已释放。');
  if (tierMigrated) console.info('阅屿：已把旧评级名（夯/人上人）迁移为 top0 / 还行吧。');
  if (revMigrated || coverMigrated || tierMigrated) {
    try {
      localStorage.setItem(KEY, JSON.stringify(out));
    } catch {
      // 存储受限时仍允许本次会话使用内存数据
    }
  }
  return out;
}

export async function loadBooks(): Promise<Book[]> {
  try {
    let raw = localStorage.getItem(KEY);
    if (raw === null) raw = sessionStorage.getItem(KEY);
    const parsed: unknown = JSON.parse(raw || '[]');
    const list: Book[] = Array.isArray(parsed) ? (parsed as Book[]) : [];
    const migrated = await migrateBooks(list);
    assignCalendarColors(migrated, bookColors);
    return migrated;
  } catch {
    return [];
  }
}

export function loadAppearance(): Appearance {
  try {
    return { ...DEFAULT_APPEARANCE, ...(JSON.parse(localStorage.getItem(APPEARANCE_KEY) || '{}') as Partial<Appearance>) };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export const backupCount = (): number => {
  try {
    return Number(localStorage.getItem('read-isle-saves-since-backup') || 0);
  } catch {
    return 0;
  }
};

export function bumpBackupCount(): void {
  let n = 0;
  try {
    n = backupCount() + 1;
    localStorage.setItem('read-isle-saves-since-backup', String(n));
  } catch {
    return;
  }
  const snooze = Number(localStorage.getItem('read-isle-backup-snooze') || 0);
  const tip = $('backupTip');
  if (tip && n >= Math.max(BACKUP_THRESHOLD, snooze)) tip.classList.remove('hide');
}

export function resetBackupCount(): void {
  try {
    localStorage.setItem('read-isle-saves-since-backup', '0');
  } catch {
    // ignore
  }
  $('backupTip')?.classList.add('hide');
}

export function snoozeBackup(): void {
  try {
    localStorage.setItem('read-isle-backup-snooze', String(backupCount() + BACKUP_THRESHOLD));
  } catch {
    // ignore
  }
  $('backupTip')?.classList.add('hide');
}

/** 持久化钩子：写入 localStorage；失败时退回 sessionStorage 并提示用户。 */
export function persistState(state: AppState, reason: ChangeReason): boolean {
  if (reason !== 'books' && reason !== 'appearance') return true;
  if (reason === 'appearance') {
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(state.appearance));
      return true;
    } catch {
      alert('保存外观失败，可能是壁纸图片过大或浏览器存储空间不足。请换一张更小的图片后重试。');
      return false;
    }
  }
  const raw = JSON.stringify(state.books);
  try {
    localStorage.setItem(KEY, raw);
    bumpBackupCount();
    return true;
  } catch {
    try {
      sessionStorage.setItem(KEY, raw);
      alert('本次更改已暂存在当前浏览器会话中，但未能长期保存。请先导出 JSON 备份，并使用普通浏览器打开。');
      return true;
    } catch {
      alert('保存失败：浏览器存储空间不足或被限制。请先导出已有数据，移除较大的封面图片，或在 Chrome / Safari 中打开。');
      return false;
    }
  }
}

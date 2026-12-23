import { coverCache, putCover, resolveCover } from '../cover-db';
import { commit, getState } from '../store';
import type { Book } from '../types';
import { applyAppearance } from '../appearance';
import { resetBackupCount } from '../storage';

export async function exportBackup(): Promise<void> {
  const out: Book[] = [];
  for (const b of getState().books) {
    if (b.deletedAt) continue;
    const copy: Book = { ...b };
    if (copy.coverRef) {
      const data = await resolveCover({ coverRef: copy.coverRef });
      if (data) {
        copy.cover = data;
        delete copy.coverRef;
      }
    }
    out.push(copy);
  }
  const backup = {
    app: 'Read Isle',
    version: 3,
    exportedAt: new Date().toISOString(),
    books: out,
    appearance: getState().appearance,
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = 'read-isle-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  resetBackupCount();
}

export async function importBackup(file: File): Promise<void> {
  try {
    const data = JSON.parse(await file.text()) as { books?: Book[]; appearance?: Record<string, unknown> } | Book[];
    const arr = Array.isArray(data) ? data : data.books;
    if (!Array.isArray(arr)) throw new Error('format');
    const appearance = !Array.isArray(data) && data.appearance && typeof data.appearance === 'object' ? data.appearance : null;
    if (!confirm(`将导入 ${arr.length} 本书。选择“确定”会用备份内容替换当前书架${appearance ? '，并恢复备份中的外观设置' : ''}。建议先导出当前备份。`)) return;
    const now = new Date().toISOString();
    const books: Book[] = arr.map((b, i) => ({
      ...b,
      id: b.id || 'imp' + Date.now() + i,
      title: String(b.title || '未命名书籍'),
      words: Number(b.words) || 0,
      status: b.status || '已完结',
      coverColor: b.coverColor || 'green',
      deletedAt: null,
      rev: 1,
      updatedAt: now,
    }));
    for (const b of books) {
      if (typeof b.cover === 'string' && b.cover.startsWith('data:image/')) {
        const ref = 'cov_' + String(b.id).replace(/[^a-zA-Z0-9_-]/g, '_') + '_' + Date.now().toString(36);
        await putCover(ref, b.cover);
        coverCache.set(ref, b.cover);
        b.coverRef = ref;
        b.cover = undefined;
      }
    }
    commit((d) => {
      d.books = books;
      if (appearance) d.appearance = { ...d.appearance, ...appearance };
    }, 'books');
    if (appearance) applyAppearance();
    alert(`导入完成：已恢复 ${books.length} 本书${appearance ? '及备份中的外观设置' : ''}。`);
  } catch {
    alert('导入失败：请确认选择的是阅屿导出的 JSON 备份文件。');
  }
}

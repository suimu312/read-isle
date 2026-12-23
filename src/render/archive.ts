import { doneBooks, yearOf } from '../selectors';
import { getState } from '../store';
import { $, esc } from '../utils';
import { card, initFilters } from './common';

export function renderArchive(): void {
  initFilters();
  const mode = ($('archiveMode') as HTMLSelectElement).value;
  const yr = ($('archiveYear') as HTMLSelectElement).value;
  const arr = doneBooks(getState().books).filter((b) => yr === 'all' || yearOf(b) === yr);
  const groups: Record<string, typeof arr> = {};
  arr.forEach((b) => {
    const k = mode === 'author'
      ? b.author || '作者未填写'
      : mode === 'type'
        ? (b.type || '').trim() || '未分类'
        : b.finishDate
          ? b.finishDate.slice(0, 7)
          : '未记录完结日期';
    (groups[k] ??= []).push(b);
  });
  const keys = Object.keys(groups).sort((a, b) => (mode === 'month' ? b.localeCompare(a) : a.localeCompare(b, 'zh')));
  $('archiveContent').innerHTML = keys.length
    ? keys
        .map(
          (k) =>
            `<div class="panel"><h3>${esc(k)} <span class="muted">· ${groups[k].length} 本</span></h3><div class="books" style="grid-template-columns:repeat(auto-fill,minmax(145px,1fr))">${groups[k].map(card).join('')}</div></div>`
        )
        .join('')
    : `<div class="empty"><b>还没有完结记录</b>把已读完的书标记为「已完结」，就能在这里归档。</div>`;
}

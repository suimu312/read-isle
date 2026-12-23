import { palette } from '../constants';
import { coverCache, delCover, imageToDataURL, putCover } from '../cover-db';
import { softDeleteBook, touchBook } from '../merge';
import { duration } from '../selectors';
import { commit, getState } from '../store';
import type { Book } from '../types';
import { view } from '../view';
import { $, dateText, esc, fmt, newId, normalizeTier, splitPeople } from '../utils';
import { setTab } from './index';

function updateNotesCount(): void {
  const el = $('notes');
  if (el && $('notesCount')) $('notesCount').textContent = String(String((el as HTMLTextAreaElement).value || '').length);
}

export function openBookModal(b: Book | null, preset?: { author?: string; startDate?: string; finishDate?: string; status?: string }): void {
  ($('bookForm') as HTMLFormElement).reset();
  $('deleteFromBook').classList.toggle('hide', !b);
  view.uploadedCover = null;
  view.uploadedCoverRef = b?.coverRef || null;
  ($('coverFile') as HTMLInputElement).value = '';
  ($('bookId') as HTMLInputElement).value = b?.id || '';
  $('modalTitle').textContent = b ? '编辑书籍' : '新增书籍';
  ($('title') as HTMLInputElement).value = b?.title || '';
  ($('shortName') as HTMLInputElement).value = b?.shortName || '';
  ($('author') as HTMLInputElement).value = b?.author || '';
  ($('protagonists') as HTMLInputElement).value = splitPeople(b?.protagonists).join('、');
  ($('type') as HTMLInputElement).value = b?.type || '';
  ($('words') as HTMLInputElement).value = String(b?.words || '');
  ($('chapterCount') as HTMLInputElement).value = String(b?.chapterCount || '');
  ($('ratingGroup') as HTMLSelectElement).value = normalizeTier(b?.ratingGroup || '');
  ($('relationshipTags') as HTMLInputElement).value = b?.relationshipTags || '';
  ($('status') as HTMLSelectElement).value = b?.status || '已完结';
  ($('coverColor') as HTMLSelectElement).value = b?.coverColor || 'green';
  ($('startDate') as HTMLInputElement).value = b?.startDate || '';
  ($('finishDate') as HTMLInputElement).value = b?.finishDate || '';
  ($('notes') as HTMLTextAreaElement).value = b?.notes || '';
  ($('quote') as HTMLTextAreaElement).value = b?.quote || '';
  view.uploadedCover = typeof b?.cover === 'string' ? b.cover : null;
  if (preset) {
    if (preset.author) ($('author') as HTMLInputElement).value = preset.author;
    if (preset.startDate) ($('startDate') as HTMLInputElement).value = preset.startDate;
    if (preset.finishDate) ($('finishDate') as HTMLInputElement).value = preset.finishDate;
    if (preset.status) ($('status') as HTMLSelectElement).value = preset.status;
  }
  updateNotesCount();
  $('bookModal').classList.add('open');
}

export function editBook(id: string): void {
  const b = getState().books.find((x) => x.id === id && !x.deletedAt);
  if (b) openBookModal(b);
}

export function showDetail(id: string): void {
  const b = getState().books.find((x) => x.id === id && !x.deletedAt);
  if (!b) return;
  view.detailId = id;
  const cover = b.coverRef
    ? `<img data-cover-ref="${esc(b.coverRef)}" alt="封面" src="${coverCache.get(b.coverRef) || ''}">`
    : b.cover
      ? `<img src="${esc(b.cover)}" alt="封面">`
      : `<div>${esc(b.title)}</div>`;
  const facts: [string, string][] = [
    ['收录字数', fmt(b.words) + ' 字'],
    ['章节数', b.chapterCount ? fmt(b.chapterCount) + ' 章' : '未记录'],
    ['个人评价', b.ratingGroup || '未评价'],
    ['开始阅读', dateText(b.startDate)],
    ['完结日期', dateText(b.finishDate)],
    ['阅读耗时', duration(b) !== null ? duration(b) + ' 天' : '日期不完整'],
  ];
  const tags = [esc(b.author || '作者未填写'), esc(b.type || '未分类'), esc(b.status)];
  if (Array.isArray(b.protagonists) && b.protagonists.length) tags.push('主角：' + esc(b.protagonists.join('、')));
  if (b.relationshipTags) tags.push('标签：' + esc(b.relationshipTags));
  $('detailContent').innerHTML =
    `<div class="detail-hero"><div class="detail-hero-cover" style="background:${palette[b.coverColor || ''] || palette.green}">${cover}</div><div class="detail-hero-copy"><h3>${esc(b.title)}</h3><div class="detail-meta">${tags.map((t) => `<span>${t}</span>`).join('')}</div></div></div><section class="detail-section"><h4 class="detail-section-title">阅读轨迹</h4><div class="detail-facts">${facts.map(([k, v]) => `<div class="detail-fact"><span>${k}</span><b>${v}</b></div>`).join('')}</div></section>${b.quote && b.quote.trim() ? `<section class="detail-section"><h4 class="detail-section-title">一句话摘录</h4><div class="detail-quote">${esc(b.quote.trim())}</div></section>` : ''}<section class="detail-section"><h4 class="detail-section-title">阅读笔记</h4><div class="detail-prose">${esc(b.notes || '还没有写下阅读笔记。')}</div></section>`;
  $('detailModal').classList.add('open');
}

export function removeBook(id: string): void {
  const b = getState().books.find((x) => x.id === id && !x.deletedAt);
  if (!b || !confirm(`确定删除《${b.title}》吗？此操作无法撤销。`)) return;
  const now = new Date().toISOString();
  commit((d) => {
    d.books = d.books.map((x) => (x.id === id ? softDeleteBook(x, now) : x));
  }, 'books');
  $('detailModal').classList.remove('open');
}

function clearFilters(): void {
  view.activeMonth = 'all';
  ($('search') as HTMLInputElement).value = '';
  ($('statusFilter') as HTMLSelectElement).value = 'all';
  ($('typeFilter') as HTMLSelectElement).value = 'all';
  ($('yearFilter') as HTMLSelectElement).value = 'all';
}

export function bindBookForm(): void {
  $('notes').addEventListener('input', updateNotesCount);

  $('deleteFromBook').addEventListener('click', () => {
    const id = ($('bookId') as HTMLInputElement).value;
    if (!id) return;
    const b = getState().books.find((x) => x.id === id && !x.deletedAt);
    if (!b || !confirm(`确定删除《${b.title}》吗？删除后无法恢复。`)) return;
    const now = new Date().toISOString();
    if (commit((d) => { d.books = d.books.map((x) => (x.id === id ? softDeleteBook(x, now) : x)); }, 'books')) {
      $('bookModal').classList.remove('open');
    }
  });

  ($('bookForm') as HTMLFormElement).addEventListener('submit', (e) => {
    e.preventDefault();
    const title = ($('title') as HTMLInputElement).value.trim();
    if (!title) {
      alert('请先填写书名。');
      $('title').focus();
      return;
    }
    const id = ($('bookId') as HTMLInputElement).value || newId();
    const old = getState().books.find((x) => x.id === id && !x.deletedAt);
    const protagonists = splitPeople(($('protagonists') as HTMLInputElement).value);
    const nextTier = ($('ratingGroup') as HTMLSelectElement).value;
    const existingTierOrder = old && old.ratingGroup === nextTier ? old.rankOrder : undefined;
    const tierMax = getState().books
      .filter((x) => !x.deletedAt && x.ratingGroup === nextTier && x.id !== id)
      .reduce((m, x) => Math.max(m, Number(x.rankOrder) || 0), 0);
    const now = new Date().toISOString();
    const patch = {
      title,
      shortName: ($('shortName') as HTMLInputElement).value.trim(),
      calendarColor: old?.calendarColor || '',
      author: ($('author') as HTMLInputElement).value.trim(),
      protagonists,
      type: ($('type') as HTMLInputElement).value.trim(),
      words: Math.max(0, Number(($('words') as HTMLInputElement).value) || 0),
      chapterCount: Math.max(0, Number(($('chapterCount') as HTMLInputElement).value) || 0),
      ratingGroup: nextTier,
      rankOrder: existingTierOrder ?? (nextTier ? tierMax + 1 : undefined),
      relationshipTags: ($('relationshipTags') as HTMLInputElement).value.trim(),
      status: ($('status') as HTMLSelectElement).value,
      coverColor: ($('coverColor') as HTMLSelectElement).value,
      startDate: ($('startDate') as HTMLInputElement).value,
      finishDate: ($('finishDate') as HTMLInputElement).value,
      quote: ($('quote') as HTMLTextAreaElement).value.trim().slice(0, 500),
      notes: ($('notes') as HTMLTextAreaElement).value.trim(),
      coverRef: view.uploadedCoverRef || undefined,
      cover: undefined,
      deletedAt: null,
    };
    const ok = commit((d) => {
      if (old) {
        d.books = d.books.map((x) => (x.id === id ? touchBook(x, patch, now) : x));
      } else {
        const created = { id, createdAt: now, ...patch, rev: 1, updatedAt: now };
        d.books = [created, ...d.books];
      }
    }, 'books');
    if (!ok) return;
    clearFilters();
    setTab(patch.status === '想读' ? 'waiting' : 'shelf');
    $('bookModal').classList.remove('open');
    $('listSub').textContent = '已保存。此书无需填写日期，也会保留在全部藏书中。';
  });

  $('coverFile').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const dataUrl = await imageToDataURL(file, 650, 0.62);
      const ref = 'cov_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      await putCover(ref, dataUrl);
      coverCache.set(ref, dataUrl);
      if (view.uploadedCoverRef && view.uploadedCoverRef !== ref) delCover(view.uploadedCoverRef);
      view.uploadedCoverRef = ref;
      view.uploadedCover = dataUrl;
      alert('封面已载入（存于本地图片库，不占用书架存储空间），点击“保存书籍”完成保存。');
    } catch {
      alert('读取图片失败。请尝试 JPG 或 PNG 图片，并使用浏览器打开网页。');
    }
  });

  $('removeCover').onclick = () => {
    if (view.uploadedCoverRef) delCover(view.uploadedCoverRef);
    coverCache.delete(view.uploadedCoverRef || '');
    view.uploadedCoverRef = null;
    view.uploadedCover = null;
    ($('coverFile') as HTMLInputElement).value = '';
    alert('已移除自定义封面，保存后将使用封面底色。');
  };

  $('detailEdit').onclick = () => {
    const b = getState().books.find((x) => x.id === view.detailId && !x.deletedAt);
    $('detailModal').classList.remove('open');
    if (b) openBookModal(b);
  };
  $('detailDelete').onclick = () => removeBook(view.detailId || '');
  $('topAddBtn').onclick = () => openBookModal(null);
}

import { coverCache } from '../cover-db';
import { TIER_CLASS, palette } from '../constants';
import { visibleBooks } from '../merge';
import { doneBooks, totalReadingDays, types, years } from '../selectors';
import { getState } from '../store';
import type { Book, SyncBadgeState } from '../types';
import { $, dateText, esc, fmt } from '../utils';
export { doneBooks, totalReadingDays };

export function updateSelect(id: string, values: string[], allLabel = '全部年份'): void {
  const el = $(id) as HTMLSelectElement;
  const v = el.value;
  el.innerHTML = `<option value="all">${allLabel}</option>` + values.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  if (Array.from(el.options).some((o) => o.value === v)) el.value = v;
}

export function initFilters(): void {
  const y = years(getState().books);
  const thisYear = String(new Date().getFullYear());
  updateSelect('yearFilter', y);
  updateSelect('archiveYear', y);
  updateSelect('statsYear', y);
  for (const id of ['yearFilter', 'archiveYear', 'statsYear']) {
    const el = $(id) as HTMLSelectElement;
    if (!el.dataset.initialized) {
      el.value = thisYear;
      el.dataset.initialized = '1';
    }
  }
  const tf = $('typeFilter') as HTMLSelectElement;
  const old = tf.value;
  tf.innerHTML = '<option value="all">全部类型</option>' + types(getState().books).map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  if (Array.from(tf.options).some((o) => o.value === old)) tf.value = old;
}

export function renderHero(): void {
  const list = visibleBooks(getState().books);
  $('heroCount').textContent = String(list.length);
  $('heroWords').textContent = fmt(list.reduce((s, b) => s + Number(b.words || 0), 0));
  $('heroDays').textContent = fmt(totalReadingDays(list));
}

export function coverMarkup(b: Book, detail = false): string {
  if (b.coverRef) {
    return `<img data-cover-ref="${esc(b.coverRef)}" alt="${esc(b.title)} 封面" src="${coverCache.get(b.coverRef) || ''}">`;
  }
  if (b.cover) return `<img src="${esc(b.cover)}" alt="封面">`;
  return `<div class="cover-title">${esc(b.title)}${detail ? '' : `<span class="cover-author">${esc(b.author || '')}</span>`}</div>`;
}

export function card(b: Book): string {
  return `<article class="book"><div class="cover" style="background:${palette[b.coverColor || ''] || palette.green}">${coverMarkup(b)}</div><div class="book-body"><div class="book-title" title="${esc(b.title)}">${esc(b.title)}</div><div class="book-author">${esc(b.author || '作者未填写')}</div>${(Array.isArray(b.protagonists) ? b.protagonists : []).length ? `<div class="book-protagonists">主角：${esc((b.protagonists as string[]).join('、'))}</div>` : ''}${b.quote && b.quote.trim() ? `<div class="book-quote" title="${esc(b.quote)}">${esc(b.quote.trim())}</div>` : ''}<div class="chips"><span class="chip ${b.status === '已完结' ? 'done' : ''}">${esc(b.status)}</span><span class="chip">${esc((b.type || '').trim() ? (b.type || '').split(/[，,、/]/)[0] : '未分类')}</span>${b.ratingGroup ? `<span class="chip tier tier-${TIER_CLASS[b.ratingGroup] || 'normal'}">${esc(b.ratingGroup)}</span>` : ''}</div><div class="book-meta"><span>${fmt(b.words)} 字</span><span>${b.finishDate ? dateText(b.finishDate) : b.status === '阅读中' ? '正在阅读' : '未完结'}</span></div><div class="book-actions"><button class="tiny" data-action="detail" data-id="${esc(b.id)}">查看详情</button><button class="tiny" data-action="edit" data-id="${esc(b.id)}">编辑</button></div></div></article>`;
}

export function setSyncBadge(state: SyncBadgeState, text?: string): void {
  const el = $('syncBadge');
  if (!el) return;
  el.className = 'sync-badge' + (state ? ' s-' + state : '');
  const t = $('syncBadgeText');
  const label = text || '仅存本机';
  if (t) t.textContent = label;
  el.title = label;
}

export function setCloudStatus(title: string, hint: string): void {
  $('cloudStatus').textContent = title;
  $('cloudHint').textContent = hint;
}

export function updateAccountUI(): void {
  const user = getState().cloudUser;
  $('accountBtn').textContent = user ? '云同步：' + (user.email || '已登录') : '账号 / 云同步';
  $('signOutBtn').classList.toggle('hide', !user);
  $('signInBtn').classList.toggle('hide', !!user);
  $('signUpBtn').classList.toggle('hide', !!user);
  ($('syncNowBtn') as HTMLButtonElement).disabled = !user;
}

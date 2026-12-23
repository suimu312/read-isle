import { palette } from '../constants';
import { touchBook, visibleBooks } from '../merge';
import { doneBooks, filteredBooks, yearOf } from '../selectors';
import { commit, getState } from '../store';
import { view } from '../view';
import { $, authorOf, dateText, esc, fmt } from '../utils';
import { card, initFilters } from './common';
import { openBookModal } from './detail';
import { setTab } from './index';

function renderMonths(): void {
  const counts: Record<string, number> = {};
  doneBooks(getState().books).forEach((b) => {
    if (($('yearFilter') as HTMLSelectElement).value === 'all' || yearOf(b) === ($('yearFilter') as HTMLSelectElement).value) {
      const m = (b.finishDate || '').slice(5, 7);
      if (m) counts[m] = (counts[m] || 0) + 1;
    }
  });
  $('monthList').innerHTML =
    `<button class="month ${view.activeMonth === 'all' ? 'active' : ''}" data-month="all">全部月份 <small>${Object.values(counts).reduce((a, b) => a + b, 0)}</small></button>` +
    Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))
      .map((m) => `<button class="month ${view.activeMonth === m ? 'active' : ''}" data-month="${m}">${Number(m)} 月 <small>${counts[m] || 0}</small></button>`)
      .join('');
  $('monthList').querySelectorAll<HTMLButtonElement>('[data-month]').forEach((btn) => {
    btn.onclick = () => {
      view.activeMonth = btn.dataset.month || 'all';
      renderShelf();
    };
  });
}

function renderAuthorList(): void {
  const counts: Record<string, number> = {};
  visibleBooks(getState().books).forEach((b) => {
    const a = authorOf(b);
    counts[a] = (counts[a] || 0) + 1;
  });
  const names = Object.keys(counts).sort((a, b) => a.localeCompare(b, 'zh'));
  const list = $('authorList');
  list.innerHTML =
    `<button class="author-new" id="authorNew" type="button" title="新增作者">＋</button>` +
    (names.length
      ? names
          .map(
            (a) =>
              `<div class="author-row"><button class="author-open ${view.activeAuthor === a ? 'active' : ''}" data-author="${esc(a)}" title="查看该作者的书">${esc(a)}<small>${counts[a]}</small></button><button class="author-edit" data-edit="${esc(a)}" type="button" title="修改作者名">改</button><button class="author-add" data-add="${esc(a)}" type="button" title="添加该作者的书">＋</button></div>`
          )
          .join('')
      : '<span class="muted">还没有作者记录。</span>');

  $('authorNew').onclick = () => {
    const name = prompt('输入新作者的名字：');
    if (name && name.trim()) openBookModal(null, { author: name.trim() });
  };
  list.querySelectorAll<HTMLButtonElement>('[data-author]').forEach((btn) => {
    btn.onclick = () => {
      const a = btn.dataset.author || '';
      view.activeAuthor = view.activeAuthor === a ? '' : a;
      view.activeMonth = 'all';
      if (view.activeTab !== 'shelf') setTab('shelf');
      else renderShelf();
    };
  });
  list.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach((btn) => {
    btn.onclick = () => {
      const old = btn.dataset.edit || '';
      const name = prompt(`把「${old}」的所有书改作者为：`, old);
      if (!name || !name.trim() || name.trim() === old) return;
      const next = name.trim();
      const now = new Date().toISOString();
      commit((d) => {
        d.books = d.books.map((b) => (authorOf(b) === old ? touchBook(b, { author: next }, now) : b));
      }, 'books');
      if (view.activeAuthor === old) view.activeAuthor = next;
    };
  });
  list.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((btn) => {
    btn.onclick = () => openBookModal(null, { author: btn.dataset.add || '' });
  });
}

export function renderShelf(): void {
  initFilters();
  renderMonths();
  renderAuthorList();
  const list = getState().books;
  const arr = filteredBooks(list, {
    tab: view.activeTab === 'waiting' ? 'waiting' : 'shelf',
    q: ($('search') as HTMLInputElement).value,
    status: ($('statusFilter') as HTMLSelectElement).value,
    type: ($('typeFilter') as HTMLSelectElement).value,
    year: ($('yearFilter') as HTMLSelectElement).value,
    month: view.activeMonth,
    author: view.activeAuthor,
    sort: ($('sortBy') as HTMLSelectElement).value,
  });
  $('resultCount').textContent = arr.length + ' 本书';
  $('listTitle').textContent = view.activeAuthor
    ? `${view.activeAuthor} 的书`
    : view.activeTab === 'waiting'
      ? '待看书架'
      : view.activeMonth === 'all'
        ? '我的藏书'
        : `${Number(view.activeMonth)} 月完结记录`;
  $('listSub').textContent = view.activeAuthor
    ? '该作者的全部藏书；点击上方「作者 ×」取消筛选'
    : view.activeTab === 'waiting'
      ? '把想读的小说单独收藏，可按作者或类型整理'
      : view.activeMonth === 'all'
        ? '把喜欢的故事收进书架'
        : '根据完结日期筛选';
  $('authorClear').classList.toggle('hide', !view.activeAuthor);
  $('authorClear').textContent = `作者：${view.activeAuthor} ×`;

  if (view.activeTab === 'waiting' && view.waitingMode !== 'none') {
    const groups: Record<string, typeof arr> = {};
    arr.forEach((b) => {
      const k = view.waitingMode === 'author' ? b.author || '作者未填写' : b.type || '未分类';
      (groups[k] ??= []).push(b);
    });
    $('bookGrid').innerHTML = arr.length
      ? Object.keys(groups)
          .sort((a, b) => a.localeCompare(b, 'zh'))
          .map(
            (k) =>
              `<div class="archive-group" style="grid-column:1/-1"><h3>${esc(k)} · ${groups[k].length} 本</h3><div class="books" style="grid-template-columns:repeat(auto-fill,minmax(145px,1fr))">${groups[k].map(card).join('')}</div></div>`
          )
          .join('')
      : `<div class="empty"><b>待看书架还是空的</b>新增书籍时将状态设为「想读」，就会收录在这里。</div>`;
  } else if (view.shelfViewMode === 'timeline' && arr.length) {
    const dated = arr.filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.finishDate || '')).sort((a, b) => (b.finishDate || '').localeCompare(a.finishDate || ''));
    const undated = arr.filter((b) => !/^\d{4}-\d{2}-\d{2}$/.test(b.finishDate || ''));
    const timelineItem = (b: (typeof arr)[number]) =>
      `<div class="timeline-item"><div class="timeline-date">${dateText(b.finishDate)}　·　${esc(b.status)}</div><div class="timeline-card" data-action="detail" data-id="${esc(b.id)}"><div class="timeline-cover" style="background:${palette[b.coverColor || ''] || palette.green}">${b.coverRef ? `<img data-cover-ref="${esc(b.coverRef)}" alt="封面" src="${''}">` : b.cover ? `<img src="${esc(b.cover)}" alt="封面">` : esc(b.title.slice(0, 4))}</div><div><div class="timeline-title">${esc(b.title)}</div><div class="timeline-meta">${esc(b.author || '作者未填写')}${b.type ? ' · ' + esc(b.type) : ''}${b.words ? ' · ' + fmt(b.words) + ' 字' : ''}</div></div></div></div>`;
    $('bookGrid').innerHTML = `<div class="timeline-view">${dated.map(timelineItem).join('')}${undated.length ? `<div class="timeline-item"><div class="timeline-date">未记录完结日期</div>${undated.map(timelineItem).join('')}</div>` : ''}</div>`;
  } else {
    $('bookGrid').innerHTML = arr.length
      ? arr.map(card).join('')
      : `<div class="empty"><b>${view.activeTab === 'waiting' ? '待看书架还是空的' : list.length ? '没有找到符合条件的书' : '书架还是空的'}</b>${list.length ? '试试调整筛选条件，或换个关键词。' : '点击右上角「新增书籍」，开始收藏你的第一本故事。'}</div>`;
  }
}

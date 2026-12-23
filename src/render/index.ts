import { hydrateCovers } from '../cover-db';
import { getState } from '../store';
import { view } from '../view';
import { $ } from '../utils';
import { renderArchive } from './archive';
import { renderCalendar, addBookOnDay, markBookFinished, openFinishPicker, selectCalendarDay } from './calendar';
import { renderHero } from './common';
import { editBook, showDetail } from './detail';
import { renderQuotes } from './quotes';
import { renderRanking } from './ranking';
import { renderShelf } from './shelf';
import { renderStats } from './stats';

export function render(): void {
  renderHero();
  renderCalendar();
  const tab = view.activeTab;
  if (tab === 'shelf' || tab === 'waiting') renderShelf();
  if (tab === 'archive') renderArchive();
  if (tab === 'stats') renderStats();
  if (tab === 'ranking') renderRanking();
  if (tab === 'quotes') renderQuotes();
  void hydrateCovers();
}

export function setTab(tab: typeof view.activeTab): void {
  view.activeTab = tab;
  if (tab !== 'shelf') view.activeAuthor = '';
  if (tab === 'waiting') {
    view.activeMonth = 'all';
    ($('statusFilter') as HTMLSelectElement).value = 'all';
  }
  document.querySelectorAll<HTMLElement>('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('shelfView').classList.toggle('hide', !['shelf', 'waiting'].includes(tab));
  $('waitingModes').classList.toggle('hide', tab !== 'waiting');
  $('shelfLayout').classList.toggle('hide', tab === 'waiting');
  $('bookGrid').classList.toggle('hide', false);
  $('archiveView').classList.toggle('hide', tab !== 'archive');
  $('statsView').classList.toggle('hide', tab !== 'stats');
  $('rankingView').classList.toggle('hide', tab !== 'ranking');
  $('quotesView').classList.toggle('hide', tab !== 'quotes');
  render();
}

/** 统一事件委托，取代模板字符串里的内联 onclick。 */
export function bindRenderActions(): void {
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id || '';
    const iso = el.dataset.iso || '';
    switch (action) {
      case 'detail': showDetail(id); break;
      case 'edit': editBook(id); break;
      case 'select-day': selectCalendarDay(iso); break;
      case 'add-start': addBookOnDay('start', iso); break;
      case 'open-finish': openFinishPicker(iso); break;
      case 'mark-finish': markBookFinished(id); break;
      default: break;
    }
  });
}

export { getState };

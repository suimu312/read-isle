import { bookColors } from '../constants';
import { touchBook } from '../merge';
import { commit, getState } from '../store';
import { view } from '../view';
import { $, dateText, esc } from '../utils';
import { openBookModal } from './detail';

export function selectCalendarDay(iso: string): void {
  view.selectedCalendarDate = iso;
  renderCalendar();
}

export function addBookOnDay(kind: 'start' | 'finish', iso: string): void {
  openBookModal(
    null,
    kind === 'finish' ? { startDate: iso, finishDate: iso, status: '已完结' } : { startDate: iso, status: '阅读中' }
  );
}

export function openFinishPicker(iso: string): void {
  view.finishPickerDate = iso;
  const pending = getState()
    .books.filter((b) => !b.deletedAt && !b.finishDate && b.status !== '弃读')
    .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  $('finishHint').textContent = `${iso.replaceAll('-', '.')}：从下面选一本未完结的书，标记这天读完。`;
  $('finishList').innerHTML = pending.length
    ? pending
        .map(
          (b) =>
            `<div class="finish-row"><button type="button" data-action="mark-finish" data-id="${esc(b.id)}">${esc(b.title)} · ${esc(b.author || '作者未填写')}</button><small>${b.startDate ? dateText(b.startDate) : '未填开始日期'}</small></div>`
        )
        .join('')
    : '<span class="muted">没有待完结的书，可以点下方新增一本。</span>';
  $('finishModal').classList.add('open');
}

export function markBookFinished(id: string): void {
  const b = getState().books.find((x) => x.id === id && !x.deletedAt);
  if (!b) return;
  const iso = view.finishPickerDate;
  const now = new Date().toISOString();
  const patch: { finishDate: string; status: string; startDate?: string } = { finishDate: iso, status: '已完结' };
  if (b.startDate && b.startDate > iso) patch.startDate = iso;
  if (commit((d) => { d.books = d.books.map((x) => (x.id === id ? touchBook(x, patch, now) : x)); }, 'books')) {
    $('finishModal').classList.remove('open');
  }
}

function eventsOn(iso: string, todayIso: string) {
  return getState().books.filter(
    (b) =>
      !b.deletedAt &&
      b.startDate &&
      b.startDate <= iso &&
      (b.finishDate ? iso <= b.finishDate : (b.status === '阅读中' || b.status === '想读') ? iso <= todayIso : false)
  );
}

export function renderCalendar(): void {
  const y = view.calendarDate.getFullYear();
  const m = view.calendarDate.getMonth();
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const first = new Date(y, m, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const prevDays = new Date(y, m, 0).getDate();

  $('calendarMonthLabel').textContent = `${y} 年 ${m + 1} 月`;
  const selected = new Date(view.selectedCalendarDate + 'T00:00:00');
  const isSelectedToday = selected.toDateString() === today.toDateString();
  $('calToday').textContent = isSelectedToday ? '今天' : `${selected.getMonth() + 1}月${selected.getDate()}日`;

  const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
  let cells = weekdays.map((d) => `<div class="cal-weekday">周${d}</div>`).join('');
  let entries = 0;
  for (let i = 0; i < 42; i++) {
    let day: number;
    let dt: Date;
    let other = false;
    if (i < offset) {
      day = prevDays - offset + i + 1;
      dt = new Date(y, m - 1, day);
      other = true;
    } else if (i >= offset + days) {
      day = i - offset - days + 1;
      dt = new Date(y, m + 1, day);
      other = true;
    } else {
      day = i - offset + 1;
      dt = new Date(y, m, day);
    }
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const isToday = dt.toDateString() === today.toDateString();
    const books = eventsOn(iso, todayIso);
    entries += books.length;
    const heat = books.length === 0 ? '' : books.length === 1 ? 'heat-1' : books.length === 2 ? 'heat-2' : books.length === 3 ? 'heat-3' : 'heat-4';
    const bars = books.slice(0, 3).map((b) => {
      const [bg, fg] = (b.calendarColor || bookColors[0]).split('|');
      const label = b.finishDate && iso === b.finishDate ? '完结' : iso === b.startDate ? '开始阅读' : '阅读中';
      return `<div class="cal-bar-name" style="--book-event-bg:${fg || bg}" title="${esc(b.title)} · ${label}"><i></i><span>${esc(b.shortName?.trim() || b.title)}</span></div>`;
    }).join('');
    cells += `<div class="cal-day ${heat} ${other ? 'other' : ''} ${isToday ? 'today' : ''} ${iso === view.selectedCalendarDate ? 'selected' : ''}" title="${books.length ? esc(books.map((b) => b.title).join('、')) : ''}" data-action="select-day" data-iso="${iso}"><div class="cal-num">${day}</div>${books.length ? `<div class="cal-bars">${bars}</div>${books.length > 3 ? `<div class="cal-more">+${books.length - 3} 本</div>` : ''}` : ''}</div>`;
  }
  $('calendarGrid').innerHTML = cells;
  $('calendarEventCount').textContent = entries
    ? `${entries} 条阅读记录`
    : '展示每本书从开始阅读到完结的整个期间；同一本书保持同一种颜色';

  const chosen = eventsOn(view.selectedCalendarDate, todayIso).map((b) => ({
    b,
    k: b.finishDate && view.selectedCalendarDate === b.finishDate ? '完结日' : view.selectedCalendarDate === b.startDate ? '开始阅读' : '阅读中',
  }));
  $('selectedDayPanel').innerHTML =
    `<strong>${view.selectedCalendarDate.replaceAll('-', '.')} · ${chosen.length ? chosen.length + ' 本阅读记录' : '暂无书籍记录'}</strong>` +
    (chosen.length
      ? chosen
          .map(
            (e) =>
              `<span class="day-book"><button data-action="detail" data-id="${esc(e.b.id)}">${esc(e.b.shortName?.trim() || e.b.title)} · ${e.k}</button><button class="day-edit" data-action="edit" data-id="${esc(e.b.id)}" title="修改这本书">改</button></span>`
          )
          .join('')
      : '<span>这一天还没有记录，可以直接添加。</span>') +
    `<div class="day-action-row"><button class="day-add" data-action="add-start" data-iso="${view.selectedCalendarDate}">＋ 这天开始读</button><button class="day-add" data-action="open-finish" data-iso="${view.selectedCalendarDate}">✓ 标记读完</button></div>`;
}

export function bindCalendar(): void {
  $('calPrev').onclick = () => {
    view.calendarDate = new Date(view.calendarDate.getFullYear(), view.calendarDate.getMonth() - 1, 1);
    renderCalendar();
  };
  $('calNext').onclick = () => {
    view.calendarDate = new Date(view.calendarDate.getFullYear(), view.calendarDate.getMonth() + 1, 1);
    renderCalendar();
  };
  $('calToday').onclick = () => {
    const now = new Date();
    view.calendarDate = new Date(now.getFullYear(), now.getMonth(), 1);
    view.selectedCalendarDate = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    renderCalendar();
  };
  $('finishAddNew').onclick = () => {
    const iso = view.finishPickerDate;
    $('finishModal').classList.remove('open');
    addBookOnDay('finish', iso);
  };
}

import { quoteEntries } from '../selectors';
import { getState } from '../store';
import { view } from '../view';
import { $, esc } from '../utils';

export function renderQuotes(): void {
  const filter = $('quoteFilter') as HTMLSelectElement;
  const count = $('quoteCount');
  if (!filter || !count) return;
  const current = filter.value;
  const authors = [
    ...new Set(
      getState().books.filter((b) => !b.deletedAt && b.quote && b.quote.trim() && b.author).map((b) => b.author as string)
    ),
  ].sort((a, b) => a.localeCompare(b, 'zh'));
  filter.innerHTML = '<option value="all">全部书籍</option>' + authors.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('');
  filter.value = authors.includes(current) ? current : 'all';
  const arr = quoteEntries(getState().books, filter.value);
  count.textContent = arr.length ? `共 ${arr.length} 则摘录` : '还没有摘录';
  if (!arr.length) {
    view.quoteIndex = 0;
    $('quoteStage').innerHTML = '<div class="quote-stage-mark">“</div><div class="quote-stage-text" style="font-size:16px;color:var(--muted)">还没有写下摘录。编辑书籍时可以添加「一句话摘录」。</div>';
    $('quoteIndex').textContent = '0 / 0';
    $('quoteStrip').innerHTML = '';
    return;
  }
  view.quoteIndex = Math.max(0, Math.min(view.quoteIndex, arr.length - 1));
  const b = arr[view.quoteIndex];
  $('quoteStage').innerHTML =
    `<div class="quote-stage-mark">“</div><div class="quote-stage-text">${esc((b.quote || '').trim())}</div><div class="quote-stage-source">— ${esc(b.title)}${b.author ? ' · ' + esc(b.author) : ''}${b.finishDate ? ' · ' + esc(b.finishDate) : ''}</div>`;
  $('quoteIndex').textContent = `${view.quoteIndex + 1} / ${arr.length}`;
  $('quoteStrip').innerHTML = arr
    .map((x, i) => `<button class="quote-chip ${i === view.quoteIndex ? 'active' : ''}" data-quote-i="${i}">${esc(x.shortName?.trim() || x.title)}</button>`)
    .join('');
  $('quoteStrip').querySelectorAll<HTMLButtonElement>('[data-quote-i]').forEach((el) => {
    el.onclick = () => {
      view.quoteIndex = Number(el.dataset.quoteI);
      renderQuotes();
    };
  });
}

export function bindQuotes(): void {
  $('quoteFilter').onchange = () => { view.quoteIndex = 0; renderQuotes(); };
  $('quotePrev').onclick = () => {
    const n = Math.max(1, quoteEntries(getState().books, ($('quoteFilter') as HTMLSelectElement).value).length);
    view.quoteIndex = (view.quoteIndex - 1 + n) % n;
    renderQuotes();
  };
  $('quoteNext').onclick = () => {
    const n = Math.max(1, quoteEntries(getState().books, ($('quoteFilter') as HTMLSelectElement).value).length);
    view.quoteIndex = (view.quoteIndex + 1) % n;
    renderQuotes();
  };
}

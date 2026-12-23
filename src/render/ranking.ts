import { RANK_TIERS } from '../constants';
import { touchBook } from '../merge';
import { rankBooksFor } from '../selectors';
import { commit, getState } from '../store';
import type { Book } from '../types';
import { $, esc } from '../utils';

export function updateSqlRankingStatus(): void {
  const el = $('sqlRankingStatus');
  if (!el) return;
  const map: Record<string, [string, string]> = {
    off: ['', ''],
    ready: ['已连接数据库视图', '名次由 SQL 视图（优先 reading_ranking_v2，未部署时降级 reading_ranking）用窗口函数 ROW_NUMBER 按评级分区计算；拖动调整后先在本机生效，同步完成后重新计算。'],
    pending: ['等待同步', '名次已在本机更新；同步到云端后将由 SQL 视图重新计算。'],
    missing: ['SQL 视图尚未创建', '在 Supabase 的 SQL Editor 中运行 supabase-schema-normalized.sql（含规范化表与 reading_ranking_v2）或 supabase-ranking.sql，名次就会改由数据库计算；在此之前使用本机排序。'],
  };
  const [title, text] = map[getState().sqlRankingState] || map.off;
  el.style.display = title ? '' : 'none';
  el.innerHTML = title ? `<b>${esc(title)}</b>　${esc(text)}` : '';
}

function rankingCard(b: Book, index: number): string {
  const cover = b.coverRef
    ? `<img data-cover-ref="${esc(b.coverRef)}" alt="${esc(b.title)} 封面" src="">`
    : b.cover
      ? `<img src="${esc(b.cover)}" alt="${esc(b.title)} 封面">`
      : esc(b.title);
  const people = Array.isArray(b.protagonists)
    ? b.protagonists
    : typeof b.protagonists === 'string'
      ? [b.protagonists]
      : [];
  return `<article class="rank-card" draggable="true" data-rank-id="${esc(b.id)}" data-rank-tier="${esc(b.ratingGroup || '')}" title="按住并拖动调整本评级内的顺序"><div class="rank-num">${index + 1}</div><div class="rank-cover">${cover}</div><div class="rank-main"><div class="rank-title">${esc(b.title)}</div><div class="rank-author">作者：${esc(b.author || '未填写')}</div><div class="rank-protagonists">主角：${esc(people.join('、') || '未填写')}</div>${b.quote && b.quote.trim() ? `<div class="rank-quote">${esc(b.quote.trim())}</div>` : '<div class="rank-quote" style="opacity:.65">还没有添加摘录</div>'}</div><div class="rank-handle" aria-hidden="true">⠿</div></article>`;
}

export function renderRanking(): void {
  const host = $('rankingLists');
  if (!host) return;
  const s = getState();
  host.innerHTML = RANK_TIERS.map((tier) => {
    const list = rankBooksFor(s.books, tier, s.sqlRanking, s.sqlRankingState);
    return `<section class="ranking-tier" data-tier="${tier}"><div class="ranking-tier-head"><h3>${tier}</h3><span>${list.length} 本 · 独立排名</span></div><div class="ranking-list" data-rank-list="${tier}">${list.length ? list.map(rankingCard).join('') : '<div class="rank-empty">这个评级还没有书。去编辑书籍，给喜欢的作品选择该评级。</div>'}</div></section>`;
  }).join('');
  bindRankingDrag();
  updateSqlRankingStatus();
}

export function persistTierOrder(tier: string, ids: string[], onAfter?: () => void): void {
  if (getState().cloudUser && getState().sqlRankingState === 'ready') {
    getState().sqlRankingState = 'pending';
  }
  const now = new Date().toISOString();
  commit((d) => {
    d.books = d.books.map((b) => {
      const i = ids.indexOf(String(b.id));
      if (b.ratingGroup !== tier || i < 0) return b;
      return touchBook(b, { rankOrder: i + 1 }, now);
    });
  }, 'books');
  onAfter?.();
}

export function bindRankingDrag(onAfter?: () => void): void {
  let dragged: HTMLElement | null = null;
  document.querySelectorAll<HTMLElement>('.rank-card').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      dragged = card;
      card.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', card.dataset.rankId || '');
      }
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      document.querySelectorAll('.rank-card').forEach((c) => c.classList.remove('drag-over'));
      dragged = null;
    });
    card.addEventListener('dragover', (e) => {
      if (!dragged || dragged.dataset.rankTier !== card.dataset.rankTier) return;
      e.preventDefault();
      card.classList.add('drag-over');
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    });
    card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('drag-over');
      if (!dragged || dragged === card || dragged.dataset.rankTier !== card.dataset.rankTier) return;
      const list = card.parentElement;
      if (!list) return;
      const rect = card.getBoundingClientRect();
      list.insertBefore(dragged, e.clientY < rect.top + rect.height / 2 ? card : card.nextSibling);
      const ids = Array.from(list.querySelectorAll<HTMLElement>('.rank-card')).map((c) => c.dataset.rankId || '');
      persistTierOrder(card.dataset.rankTier || '', ids, onAfter);
    });
  });
  document.querySelectorAll<HTMLElement>('.ranking-list').forEach((list) => {
    list.addEventListener('dragover', (e) => {
      if (!dragged || dragged.dataset.rankTier !== list.dataset.rankList) return;
      e.preventDefault();
    });
    list.addEventListener('drop', (e) => {
      if (!dragged || dragged.dataset.rankTier !== list.dataset.rankList) return;
      e.preventDefault();
      if ((e.target as HTMLElement).closest('.rank-card')) return;
      list.appendChild(dragged);
      persistTierOrder(list.dataset.rankList || '', Array.from(list.querySelectorAll<HTMLElement>('.rank-card')).map((c) => c.dataset.rankId || ''), onAfter);
    });
  });
}

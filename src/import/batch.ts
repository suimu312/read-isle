import { RANK_TIERS } from '../constants';
import { commit, getState } from '../store';
import { view } from '../view';
import type { BatchCandidate, FinishRow, SupabaseLike } from '../types';
import { $, esc, fmt, newId, normalizeTier } from '../utils';
import { setTab } from '../render';

import { batchNormTitle, parseFinishRows, parseNoteBlocks } from './parse';
export { batchNormTitle, parseFinishRows, parseNoteBlocks };

export function presentBatch(all: Map<string, BatchCandidate>, dates: FinishRow[], keepDates = false): void {
  const candidates = [...all.values()];
  const byDate = dates.slice().sort((a, b) => (a.finishDate + a.finishTime).localeCompare(b.finishDate + b.finishTime));
  for (const c of candidates) {
    const d = dates.find((x) => batchNormTitle(x.title) === batchNormTitle(c.title));
    if (d) {
      c.startDate = d.startDate || '';
      c.finishDate = d.finishDate;
      c.finishTime = d.finishTime;
      c.dateSource = '原始记录';
    } else if (keepDates) {
      c.dateSource = c.finishDate ? 'AI 识别的日期，请核对' : '未识别到完读日期';
    } else {
      c.finishDate = '';
      c.finishTime = '';
      c.dateSource = '未匹配到完读日期';
    }
  }
  for (let i = 0; i < byDate.length; i++) {
    const d = byDate[i];
    const c = candidates.find((x) => batchNormTitle(x.title) === batchNormTitle(d.title));
    if (!c || c.startDate) continue;
    const prev = byDate[i - 1];
    if (prev && prev.finishDate !== d.finishDate) {
      c.startDate = prev.finishDate;
      c.startDateInferred = true;
      c.dateSource = '开始日期推断（前一本完读日）';
    }
  }
  for (const c of candidates) {
    const old = getState().books.find((b) => !b.deletedAt && batchNormTitle(b.title) === batchNormTitle(c.title));
    c.existingId = old?.id || '';
    c.include = !old;
    c.status = '已完结';
  }
  const sameDay = dates.reduce<Record<string, number>>((acc, d) => ((acc[d.finishDate] = (acc[d.finishDate] || 0) + 1), acc), {});
  const warnings: string[] = [];
  if (!dates.length && !keepDates) warnings.push('没有识别到完读日期。请检查格式，例如：雾港来信 4月10日15:21。');
  if (dates.some((d) => sameDay[d.finishDate] > 1)) warnings.push('存在同日多本或同一时间完读的记录；这些记录的开始日期无法完全确定，建议导入前检查。');
  view_batch(candidates, warnings);
}

function view_batch(candidates: BatchCandidate[], warnings: string[]): void {
  view.batchCandidates = candidates;
  $('batchStatus').textContent = `识别到 ${candidates.length} 本去重后的作品；其中 ${candidates.filter((c) => c.existingId).length} 本与当前书架重名，默认不重复导入。`;
  $('batchWarnings').innerHTML = warnings.length ? `<div class="batch-warning">${warnings.map(esc).join('<br>')}</div>` : '';
  $('batchPreview').innerHTML = candidates.length
    ? `<table><thead><tr><th>导入</th><th>书名 / 评价</th><th>作者 / 主角</th><th>字数 / 章节</th><th>开始 → 完读</th><th>匹配状态</th></tr></thead><tbody>${candidates.map((c, i) => `<tr><td><input type="checkbox" data-batch-index="${i}" ${c.include ? 'checked' : ''} ${c.existingId ? 'disabled' : ''}></td><td><strong>${esc(c.title)}</strong><div class="batch-tag">${esc(c.ratingGroup || '未分档')}</div>${c.type ? `<div class="muted">${esc(c.type)}</div>` : ''}</td><td>${esc(c.author || '作者未识别')}<div class="muted">${esc(c.protagonists || '主角未识别')}</div></td><td>${c.words ? fmt(c.words) + ' 字' : '—'} / ${c.chapterCount ? fmt(c.chapterCount) + ' 章' : '—'}</td><td>${c.startDate || '开始日期未知'}<br>→ ${c.finishDate || '完读日期未知'} ${c.finishTime || ''}<div class="muted">${esc(c.dateSource || '')}</div></td><td>${c.existingId ? '已存在，跳过重复' : '待新增'}${c.startDateInferred ? '<div class="muted">开始日期为推断</div>' : ''}</td></tr>`).join('')}</tbody></table>`
    : '<div class="muted" style="padding:18px">没有识别到作品，请检查文本格式。</div>';
  ($('batchCommitBtn') as HTMLButtonElement).disabled = !candidates.some((c) => c.include && !c.existingId);
}

export function parseBatch(): void {
  const dates = parseFinishRows(($('batchDates') as HTMLTextAreaElement).value);
  const notes = parseNoteBlocks(($('batchNotes') as HTMLTextAreaElement).value);
  const all = new Map<string, BatchCandidate>();
  for (const n of notes) {
    const k = batchNormTitle(n.title);
    if (!k) continue;
    all.set(k, { ...n });
  }
  for (const d of dates) {
    const k = batchNormTitle(d.title);
    if (!k) continue;
    const old = all.get(k) || { title: d.title, author: '', protagonists: '', type: '', words: 0, chapterCount: 0, relationshipTags: '', notes: '', ratingGroup: '', source: '朋友圈文字' };
    all.set(k, { ...old, ...d, title: old.title || d.title, source: old.source && old.source !== '手机笔记' ? old.source : '朋友圈文字 + 手机笔记' });
  }
  presentBatch(all, dates);
}

const iso = (s: string): string => {
  const v = String(s || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const d = new Date(v + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : '';
};

export async function aiImport(getClient: () => SupabaseLike | null, getCloudUser: () => { id: string } | null): Promise<void> {
  const text = (($('batchDates') as HTMLTextAreaElement).value + '\n' + ($('batchNotes') as HTMLTextAreaElement).value).trim();
  if (text.length < 4) { alert('请先在上方粘贴要识别的文字。'); return; }
  const client = getClient();
  if (!client || !getCloudUser()) {
    alert('AI 智能识别需要先登录云同步账号（用于确认身份，文字只发给模型服务做识别）。也可以先使用“解析并预览”。');
    return;
  }
  const btn = $('batchAiBtn') as HTMLButtonElement;
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'AI 识别中…';
  try {
    const { data, error } = await client.functions.invoke('ai-import', { body: { text: text.slice(0, 12000) } });
    if (error) throw new Error(error.message || '请求失败');
    const res = data || {};
    if (res.error) throw new Error(res.error);
    const all = new Map<string, BatchCandidate>();
    for (const item of Array.isArray(res.books) ? res.books : []) {
      const b = item as Record<string, unknown>;
      const k = batchNormTitle(String(b.title || ''));
      if (!k) continue;
      const tier = normalizeTier(String(b.ratingGroup || ''));
      let startDate = iso(String(b.startDate || ''));
      const finishDate = iso(String(b.finishDate || ''));
      if (startDate && finishDate && startDate > finishDate) startDate = '';
      all.set(k, {
        title: String(b.title).slice(0, 120),
        author: (b.author as string) || '',
        protagonists: (b.protagonists as string) || '',
        type: (b.type as string) || '',
        words: Number(b.words) || 0,
        chapterCount: Number(b.chapterCount) || 0,
        ratingGroup: (RANK_TIERS as readonly string[]).includes(tier) ? tier : '',
        relationshipTags: '',
        notes: (b.notes as string) || '',
        startDate,
        finishDate,
        finishTime: /^\d{2}:\d{2}$/.test(String(b.finishTime || '')) ? String(b.finishTime) : '',
        source: 'AI 智能识别',
        dateSource: '',
      });
    }
    if (!all.size) { alert('AI 没有从这段文字里识别出书籍。可以点击“解析并预览”使用规则解析。'); return; }
    presentBatch(all, parseFinishRows(($('batchDates') as HTMLTextAreaElement).value), true);
    $('batchStatus').textContent = `AI 识别到 ${all.size} 本书${res.model ? '（模型 ' + res.model + '）' : ''}。下方是预览，请核对后勾选，点击“确认导入所选”才会保存。`;
  } catch (e) {
    alert('AI 智能识别失败：' + ((e as Error).message || e) + '\n如果尚未部署 ai-import 函数，请先按项目 README 的「AI 智能识别」一节操作。');
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

export function commitBatch(): void {
  const selected = Array.from(document.querySelectorAll<HTMLInputElement>('[data-batch-index]:checked'))
    .map((el) => view.batchCandidates[Number(el.dataset.batchIndex)])
    .filter((c): c is BatchCandidate => Boolean(c && !c.existingId));
  if (!selected.length) { alert('请至少选择一本新书。'); return; }
  if (!confirm(`即将向当前个人书架新增 ${selected.length} 本书。已存在的同名作品不会覆盖，只有点击确认后才保存。是否继续？`)) return;
  const now = new Date().toISOString();
  const added = selected.map((c, i) => ({
    id: newId('b') + i,
    title: c.title.slice(0, 120),
    shortName: '',
    calendarColor: '',
    author: c.author || '',
    protagonists: c.protagonists ? c.protagonists.split(/[×xX、，,／/]+/).map((x) => x.trim()).filter(Boolean) : [],
    type: c.type || '',
    words: Number(c.words) || 0,
    chapterCount: Number(c.chapterCount) || 0,
    ratingGroup: c.ratingGroup || '',
    relationshipTags: c.relationshipTags || '',
    status: '已完结',
    coverColor: 'green',
    startDate: c.startDate || '',
    finishDate: c.finishDate || '',
    notes: c.notes || '',
    cover: null,
    createdAt: now,
    updatedAt: now,
    rev: 1,
    finishTime: c.finishTime || '',
    dateSource: c.dateSource || '',
    source: '批量文字导入',
  }));
  if (!commit((d) => { d.books = [...added, ...d.books]; }, 'books')) return;
  ($('search') as HTMLInputElement).value = '';
  ($('statusFilter') as HTMLSelectElement).value = 'all';
  ($('typeFilter') as HTMLSelectElement).value = 'all';
  ($('yearFilter') as HTMLSelectElement).value = 'all';
  setTab('shelf');
  $('batchImportModal').classList.remove('open');
  alert(`已导入 ${added.length} 本到当前个人书架。数据只会随当前登录账号同步，不会向其他用户分发。`);
}

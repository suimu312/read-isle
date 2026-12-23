import { normalizeTier } from '../utils';
import type { FinishRow, NoteBlock } from '../types';

export const batchNormTitle = (s: string): string =>
  String(s || '')
    .replace(/[《》「」『』“”"']/g, '')
    .replace(/\s+/g, '')
    .replace(/[：:，,。.!！?？]/g, '')
    .trim()
    .toLowerCase();

export function parseFinishRows(text: string, defaultYear = 2026): FinishRow[] {
  const rows: FinishRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    let startDate = '';
    let finishDate = '';
    let time = '';
    const tm = line.match(/(\d{1,2})月(\d{1,2})日\s*(\d{1,2}):(\d{2})\s*$/);
    if (!tm) continue;
    finishDate = `${defaultYear}-${tm[1].padStart(2, '0')}-${tm[2].padStart(2, '0')}`;
    time = `${tm[3]}:${tm[4]}`;
    line = line.slice(0, tm.index).trim();
    const sm = line.match(/^(\d{4})[.\-/年](\d{1,2})[.\-/月](\d{1,2})日?\s*[-–—至]+\s*(\d{1,2})[.\-/月](\d{1,2})日?/);
    if (sm) {
      startDate = `${sm[1]}-${sm[2].padStart(2, '0')}-${sm[3].padStart(2, '0')}`;
      finishDate = `${sm[1]}-${sm[4].padStart(2, '0')}-${sm[5].padStart(2, '0')}`;
      line = line.slice(sm[0].length).trim();
    }
    const dm = line.match(/^(\d{1,2})[.\-/月](\d{1,2})日?\s*/);
    if (dm) line = line.slice(dm[0].length).trim();
    const title = (line.match(/《([^》]+)》/) || [])[1] || line.replace(/^\d+[.、]\s*/, '').trim();
    const cleanTitle = title.replace(/[《》]/g, '').trim();
    if (cleanTitle && finishDate) {
      rows.push({
        title: cleanTitle,
        startDate,
        finishDate,
        finishTime: time,
        source: '朋友圈文字',
        dateSource: startDate ? '原始开始/完读记录' : '完读日期原始记录',
      });
    }
  }
  return rows;
}

export function parseNoteBlocks(text: string): NoteBlock[] {
  const groups: NoteBlock[] = [];
  let currentGroup = '';
  let current: NoteBlock | null = null;
  const finish = () => {
    if (current && current.title) groups.push({ ...current, ratingGroup: current.ratingGroup || currentGroup });
    current = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(夯|top0|顶级|人上人|还行吧|NPC|拉)\s*$/.test(line)) {
      finish();
      currentGroup = normalizeTier(line);
      continue;
    }
    const head = line.match(/^\d+[.、]\s*(.+)$/);
    if (head && (/by\s*/i.test(head[1]) || /——|—/.test(head[1]) || !current)) {
      finish();
      const content = head[1].trim();
      const m = content.match(/^(.*?)\s*by\s*(.*?)\s*(?:——|—)\s*(.*)$/i);
      const title = (m ? m[1] : content.replace(/\s*by\s*.*/i, '')).trim().replace(/[《》]/g, '');
      current = {
        title,
        author: m ? m[2].trim() : '',
        protagonists: m ? m[3].trim() : '',
        type: '',
        words: 0,
        chapterCount: 0,
        relationshipTags: '',
        notes: '',
        ratingGroup: currentGroup,
        source: '手机笔记',
      };
      continue;
    }
    if (!current) continue;
    let m = line.match(/^([^·（(]+)\s*[·（(].*?(\d+(?:\.\d+)?)\s*w\s*(\d+)\s*章/i);
    if (m) {
      current.type = m[1].trim();
      current.words = Math.round(Number(m[2]) * 10000);
      current.chapterCount = Number(m[3]);
    } else {
      m = line.match(/(\d+(?:\.\d+)?)\s*w\s*(\d+)\s*章/i);
      if (m) {
        current.words = Math.round(Number(m[1]) * 10000);
        current.chapterCount = Number(m[2]);
      }
    }
    if (/^[^🍎❤️🌠👾“”"].*?·/.test(line) && !current.type && line.length < 80) {
      const t = line.split(/[·（(]/)[0].trim();
      if (t && !/^\d/.test(t)) current.type = t;
    }
    m = line.match(/——\s*\[([^\]]+)\]/);
    if (m) current.relationshipTags = m[1].trim();
    else if (/^\[.*\]$/.test(line)) current.relationshipTags = line.slice(1, -1).trim();
    if (line.includes('🍎')) current.notes += (current.notes ? '\n' : '') + line.replace(/^🍎\s*/, '人物印象：');
    else if (line.startsWith('❤️') || line.startsWith('🌠')) current.notes += (current.notes ? '\n' : '') + line;
    else if (line.startsWith('👾')) current.notes += (current.notes ? '\n' : '') + '评价备注：' + line.slice(1).trim();
    else if (line.startsWith('“') || line.startsWith('"') || line.startsWith('「') || line.startsWith('『')) current.notes += (current.notes ? '\n' : '') + line;
    else if (!/^(?:\d+\s*章|\(?\d+(?:\.\d+)?w)/i.test(line) && !line.includes('——[') && line.length > 0) current.notes += (current.notes ? '\n' : '') + line;
  }
  finish();
  return groups;
}

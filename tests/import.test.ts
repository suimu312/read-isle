import { describe, expect, it } from 'vitest';
import { batchNormTitle, parseFinishRows, parseNoteBlocks } from '../src/import/parse';
import { countTxtWords, decodeTxtBuffer, metadataLine } from '../src/import/txt-parse';
import { isIsoDate, normalizeTier, splitPeople, splitTags } from '../src/utils';

describe('导入解析与文本工具', () => {
  it('batchNormTitle 统一书名用于去重', () => {
    expect(batchNormTitle('《雾港来信》')).toBe(batchNormTitle('雾港来信'));
    expect(batchNormTitle('星野 漫游指南！')).toBe(batchNormTitle('星野漫游指南'));
  });

  it('parseFinishRows 提取完读日期与开始日期', () => {
    const rows = parseFinishRows('2026.4.1 - 4.5 《雾港来信》 4月5日 21:30\n星野漫游指南 12月20日 18:05', 2026);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ title: '雾港来信', startDate: '2026-04-01', finishDate: '2026-04-05', finishTime: '21:30' });
    expect(rows[1]).toMatchObject({ title: '星野漫游指南', finishDate: '2026-12-20', finishTime: '18:05' });
  });

  it('parseNoteBlocks 识别评级分组、书名作者与字数章节', () => {
    const blocks = parseNoteBlocks('top0\n1. 雾港来信 by 林间风 —— 林栖、周屿\n奇幻·32.5w 325章\n🍎 人物印象：温柔\n');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      title: '雾港来信', author: '林间风', protagonists: '林栖、周屿',
      ratingGroup: 'top0', words: 325000, chapterCount: 325,
    });
    expect(blocks[0].notes).toContain('人物印象');
  });

  it('decodeTxtBuffer 识别 UTF-8 与 GB18030', () => {
    const utf8 = new TextEncoder().encode('书名：雾港来信');
    expect(decodeTxtBuffer(utf8.buffer)).toBe('书名：雾港来信');
    expect(countTxtWords(' 书 名：雾 港来信\n')).toBe(7);
    expect(metadataLine('书名：雾港来信\n作者：林间风', ['书名'])).toBe('雾港来信');
  });

  it('旧评级别名与多值字段解析', () => {
    expect(normalizeTier('夯')).toBe('top0');
    expect(normalizeTier('人上人')).toBe('还行吧');
    expect(normalizeTier('top0')).toBe('top0');
    expect(splitTags('奇幻、冒险/悬疑')).toEqual(['奇幻', '冒险', '悬疑']);
    expect(splitPeople('林栖、周屿')).toEqual(['林栖', '周屿']);
    expect(isIsoDate('2026-04-01')).toBe(true);
    expect(isIsoDate('2026/04/01')).toBe(false);
  });
});

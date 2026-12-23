import { commit } from '../store';
import type { Book } from '../types';
import { view } from '../view';
import { $, newId } from '../utils';
import { setTab } from '../render';

import { decodeTxtBuffer, metadataLine, countTxtWords } from './txt-parse';
export { decodeTxtBuffer, metadataLine, countTxtWords };

export async function importTxtFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  if (!confirm(`将扫描 ${files.length} 个 TXT 文件，并为每个文件新增一本书。只保存书籍信息，不会把小说正文上传到云端。是否继续？`)) return;
  const added: Book[] = [];
  const failed: string[] = [];
  for (const file of files) {
    try {
      const text = decodeTxtBuffer(await file.arrayBuffer());
      const filename = file.name.replace(/\.txt$/i, '').trim() || '未命名书籍';
      const title = metadataLine(text, ['书名', '小说名', '作品名', '标题']) || filename;
      const author = metadataLine(text, ['作者', '作者名', '原作者']);
      const protagonistText = metadataLine(text, ['主角', '主角名', '主角姓名', '主人公', '人物']);
      const protagonists = protagonistText
        ? protagonistText.split(/[，,、/；;和及]+/).map((x) => x.trim()).filter(Boolean).slice(0, 30)
        : [];
      const words = countTxtWords(text);
      const now = new Date().toISOString();
      added.push({
        id: newId(),
        title: title.slice(0, 120),
        shortName: '',
        calendarColor: '',
        author: author.slice(0, 100),
        protagonists,
        type: '',
        words,
        status: '阅读中',
        coverColor: 'green',
        startDate: '',
        finishDate: '',
        notes: '',
        cover: null,
        createdAt: now,
        updatedAt: now,
        rev: 1,
        sourceFile: file.name,
      });
    } catch {
      failed.push(file.name);
    }
  }
  if (added.length) {
    if (!commit((d) => { d.books = [...added, ...d.books]; }, 'books')) {
      alert('保存失败：本机存储空间可能不足。请先导出备份并检查封面数据。');
      return;
    }
    view.activeMonth = 'all';
    ($('search') as HTMLInputElement).value = '';
    ($('statusFilter') as HTMLSelectElement).value = 'all';
    ($('typeFilter') as HTMLSelectElement).value = 'all';
    ($('yearFilter') as HTMLSelectElement).value = 'all';
    setTab('shelf');
  }
  let msg = `TXT 扫描完成：成功新增 ${added.length} 本。`;
  if (added.length) msg += '\n字数按去除空白后的文本字符数估算，不等同于网站标注的标准小说字数。';
  if (failed.length) msg += `\n读取失败 ${failed.length} 个：${failed.slice(0, 5).join('、')}`;
  msg += '\n主角和作者只会从文件开头附近的“作者：”“主角：”等元数据行尝试识别；未识别到的内容可以在编辑书籍中补充。';
  alert(msg);
}

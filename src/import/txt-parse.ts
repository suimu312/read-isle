export function decodeTxtBuffer(buffer: ArrayBuffer): string {
  const utf = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  if ((utf.match(/\uFFFD/g) || []).length > Math.max(2, utf.length * 0.002)) {
    try {
      return new TextDecoder('gb18030').decode(buffer);
    } catch {
      // 回退到 UTF-8 结果
    }
  }
  return utf;
}

export function metadataLine(text: string, labels: string[]): string {
  const lines = text.slice(0, Math.min(text.length, 16000)).split(/\r?\n/).slice(0, 100);
  for (const line of lines) {
    const clean = line.trim();
    if (!clean || clean.length > 240) continue;
    for (const label of labels) {
      const re = new RegExp('^' + label + '\\s*[:：=＝]\\s*(.+)$', 'i');
      const m = clean.match(re);
      if (m && m[1].trim()) return m[1].trim().slice(0, 500);
    }
  }
  return '';
}

export const countTxtWords = (text: string): number => text.replace(/^\uFEFF/, '').replace(/\s/g, '').length;

import { doneBooks, statsFor, yearOf } from '../selectors';
import { getState } from '../store';
import { $, esc, fmt } from '../utils';
import { initFilters } from './common';

function renderReadingAchievements(datedCount: number, words: number): void {
  const host = $('readingAchievements');
  const count = $('achievementCount');
  if (!host || !count) return;
  const list = [
    { icon: '🌱', name: '故事的起点', desc: '完成第一本书', goal: 1, value: datedCount, kind: 'books' },
    { icon: '📚', name: '小小藏书家', desc: '累计完结 5 本书', goal: 5, value: datedCount, kind: 'books' },
    { icon: '🪴', name: '阅读生根', desc: '累计完结 10 本书', goal: 10, value: datedCount, kind: 'books' },
    { icon: '🌿', name: '书香渐浓', desc: '累计完结 25 本书', goal: 25, value: datedCount, kind: 'books' },
    { icon: '🌳', name: '故事收藏家', desc: '累计完结 50 本书', goal: 50, value: datedCount, kind: 'books' },
    { icon: '🏰', name: '阅读岛主', desc: '累计完结 100 本书', goal: 100, value: datedCount, kind: 'books' },
    { icon: '📝', name: '写下第一行', desc: '书架作品累计收录 1 万字', goal: 10000, value: words, kind: 'words' },
    { icon: '✒️', name: '字里行间', desc: '书架作品累计收录 5 万字', goal: 50000, value: words, kind: 'words' },
    { icon: '📖', name: '沉浸书海', desc: '书架作品累计收录 10 万字', goal: 100000, value: words, kind: 'words' },
    { icon: '🌊', name: '阅读如海', desc: '书架作品累计收录 50 万字', goal: 500000, value: words, kind: 'words' },
    { icon: '🌌', name: '万卷星河', desc: '书架作品累计收录 100 万字', goal: 1000000, value: words, kind: 'words' },
  ];
  const unlocked = list.filter((a) => a.value >= a.goal).length;
  count.textContent = `${unlocked} / ${list.length} 已解锁`;
  host.innerHTML = list.map((a) => {
    const done = a.value >= a.goal;
    const progress = Math.min(100, Math.floor((a.value / a.goal) * 100));
    return `<div class="achievement-card ${done ? 'earned' : 'locked'}"><div class="achievement-icon">${a.icon}</div><div class="achievement-copy"><strong>${a.name}</strong><p>${a.desc}</p><span class="achievement-status">${done ? '✓ 已解锁' : `进度 ${fmt(a.value)} / ${fmt(a.goal)}${a.kind === 'words' ? ' 字' : ' 本'} · ${progress}%`}</span></div></div>`;
  }).join('');
}

function renderYearComparison(yr: string): void {
  const host = $('yearComparison');
  const title = $('comparisonTitle');
  const note = $('comparisonNote');
  const dated = doneBooks(getState().books).filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.finishDate || ''));
  const yearList = [...new Set(dated.map(yearOf))].filter((y) => /^\d{4}$/.test(y)).sort();
  let current: string;
  let previous: string;
  if (yr !== 'all' && /^\d{4}$/.test(yr)) {
    current = yr;
    previous = String(Number(yr) - 1);
  } else if (yearList.length >= 2) {
    current = yearList[yearList.length - 1];
    previous = yearList[yearList.length - 2];
  } else {
    title.textContent = '年度对比';
    host.innerHTML = '<div class="report-empty">至少需要两个不同年份的完结记录，才能进行年度对比。</div>';
    note.textContent = '对比只使用书籍中填写的完结日期和字数，不会推算缺失数据。';
    return;
  }
  const aggregate = (y: string) => {
    const list = dated.filter((b) => yearOf(b) === y);
    return {
      count: list.length,
      words: list.reduce((sum, b) => sum + Math.max(0, Number(b.words) || 0), 0),
      types: new Set(list.flatMap((b) => (b.type || '').split(/[，,、/]/).map((t) => t.trim()).filter(Boolean))).size,
    };
  };
  const a = aggregate(current);
  const b = aggregate(previous);
  const delta = (now: number, before: number, unit = ''): string => {
    if (before === 0) return now === 0 ? '持平' : `较上年新增 ${fmt(now)}${unit}`;
    const diff = now - before;
    const pct = Math.round((diff / before) * 100);
    return `${diff > 0 ? '+' : ''}${fmt(diff)}${unit}（${pct > 0 ? '+' : ''}${pct}%）`;
  };
  title.textContent = `年度对比 · ${previous} 年 → ${current} 年`;
  host.innerHTML = `<div class="comparison-cell"><span>完结作品</span><strong>${fmt(a.count)} 本</strong><small>${esc(delta(a.count, b.count, ' 本'))}</small></div><div class="comparison-cell"><span>收录总字数</span><strong>${fmt(a.words)} 字</strong><small>${esc(delta(a.words, b.words, ' 字'))}</small></div><div class="comparison-cell"><span>涉及题材</span><strong>${fmt(a.types)} 类</strong><small>${esc(delta(a.types, b.types, ' 类'))}</small></div>`;
  note.textContent = `对比基于 ${previous} 年与 ${current} 年有有效完结日期的书籍。${b.count === 0 ? `${previous} 年没有可比较的完结记录，因此变化量仅表示本年新增记录。` : '变化百分比以比较年份的数据为基准。'}字数未填写的作品按 0 字计入字数合计。`;
}

function renderAnnualReport(yr: string): void {
  const report = $('annualReport');
  const label = yr === 'all' ? '全部年份' : yr + ' 年';
  const s = statsFor(getState().books, yr);
  const { arr, dated, words, typeEntries, durations } = s;
  if (!dated.length) {
    report.innerHTML = `<div class="report-hero"><div class="report-kicker">YOUR READING YEARBOOK</div><h2>${esc(label)} · 阅读回忆</h2><p>每一本被认真记录的书，都会成为以后回望时的小小坐标。</p></div><div class="report-empty">这个范围内还没有带有效完结日期的书籍，因此暂时无法生成年度回顾。你可以在书籍详情中补充完结日期；已有记录不会受到影响。</div>`;
    return;
  }
  const counts = Array(12).fill(0) as number[];
  dated.forEach((b) => counts[Number((b.finishDate || '').slice(5, 7)) - 1]++);
  const bestMonth = Math.max(...counts);
  const bestMonths = counts.map((n, i) => (n === bestMonth && n > 0 ? `${i + 1} 月` : null)).filter(Boolean) as string[];
  const authorCounts: Record<string, number> = {};
  dated.forEach((b) => {
    const a = (b.author || '作者未填写').trim();
    authorCounts[a] = (authorCounts[a] || 0) + 1;
  });
  const topAuthors = Object.entries(authorCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'));
  const topType = typeEntries[0];
  const longest = [...dated].sort((a, b) => (Number(b.words) || 0) - (Number(a.words) || 0))[0];
  const topBooks = [...dated].sort((a, b) => (Number(b.words) || 0) - (Number(a.words) || 0)).slice(0, 5);
  const totalDuration = durations.reduce((a, b) => a + b, 0);
  const avg = durations.length ? Math.round((totalDuration / durations.length) * 10) / 10 : null;
  let sentence = `这段阅读旅程里，你记录了 ${dated.length} 本完结作品，合计收录 ${fmt(words)} 字。`;
  if (bestMonths.length) sentence += ` ${bestMonths.join('、')}是完结作品最多的月份，共 ${bestMonth} 本。`;
  if (topType) sentence += ` 目前最常出现的题材是「${topType[0]}」，共 ${topType[1]} 本。`;
  if (!words) sentence += ' 目前没有填写可统计的作品字数，补充字数后可以得到更完整的字数回顾。';
  report.innerHTML = `<div class="report-hero"><div class="report-kicker">YOUR READING YEARBOOK</div><h2>${esc(label)} · 阅读回忆</h2><p>${esc(sentence)}</p></div>
 <div class="panel memory-card-panel"><h3>年度阅读纪念卡</h3><div class="memory-card-preview"><div class="memory-card-kicker">READ ISLE · READING MEMORIES</div><div class="memory-card-title">${esc(label)}，与故事相遇</div><div class="memory-card-subtitle">每一本读完的书，都是走过的一段风景。</div><div class="memory-card-stats"><div class="memory-card-stat"><strong>${fmt(dated.length)}</strong><span>完结作品 · 本</span></div><div class="memory-card-stat"><strong>${fmt(words)}</strong><span>收录总字数</span></div><div class="memory-card-stat"><strong>${topType ? esc(topType[0]) : '待发现'}</strong><span>常见题材</span></div></div><div class="memory-card-bottom"><span>愿你始终有书可读，有梦可追。</span><span class="memory-card-badges">${dated.length >= 1 ? '✦' : ''}${dated.length >= 5 ? ' ✦' : ''}${dated.length >= 10 ? ' ✦' : ''}</span></div></div><p class="memory-card-note">可以使用上方「保存年度纪念卡 PNG」生成图片保存到设备。纪念卡只使用已有书籍记录；若字数或题材没有填写，会如实显示现有统计。</p></div>
 <div class="report-highlights">
  <div class="report-highlight"><span>完结作品</span><strong>${fmt(dated.length)} 本</strong><small>${arr.length - dated.length ? `另有 ${arr.length - dated.length} 本缺少有效完结日期` : '按完结日期统计'}</small></div>
  <div class="report-highlight"><span>收录总字数</span><strong>${fmt(words)} 字</strong><small>以书籍中填写的字数合计</small></div>
  <div class="report-highlight"><span>阅读跨度均值</span><strong>${avg === null ? '—' : avg + ' 天'}</strong><small>仅依据有效起止日期</small></div>
  <div class="report-highlight"><span>完结高峰</span><strong>${bestMonths.length ? bestMonths.join(' / ') : '—'}</strong><small>${bestMonths.length ? `每月 ${bestMonth} 本` : '暂无数据'}</small></div>
  <div class="report-highlight"><span>偏爱题材</span><strong>${topType ? esc(topType[0]) : '—'}</strong><small>${topType ? `${topType[1]} 本作品出现此题材` : '暂无题材记录'}</small></div>
  <div class="report-highlight"><span>记录最多的作者</span><strong>${topAuthors.length ? esc(topAuthors[0][0]) : '—'}</strong><small>${topAuthors.length ? `${topAuthors[0][1]} 本作品` : '暂无作者记录'}</small></div>
 </div>
 <div class="panel"><h3>字数最多的作品</h3>${longest ? `<div class="report-book"><div class="report-rank">★</div><div><div class="report-book-title">${esc(longest.title || '未命名书籍')}</div><div class="report-book-meta">${esc(longest.author || '作者未填写')} · ${esc(longest.finishDate || '未记录完结日期')}</div></div><div class="report-book-words">${fmt(longest.words)} 字</div></div>` : '<div class="report-empty">暂无作品字数记录</div>'}</div>
 <div class="panel"><h3>年度书单 · 字数 TOP ${topBooks.length}</h3><div class="report-book-list">${topBooks.map((b, i) => `<div class="report-book"><div class="report-rank">${i + 1}</div><div><div class="report-book-title">${esc(b.title || '未命名书籍')}</div><div class="report-book-meta">${esc(b.author || '作者未填写')} · ${esc(b.finishDate || '未记录完结日期')}${b.type ? ' · ' + esc(b.type) : ''}</div></div><div class="report-book-words">${fmt(b.words)} 字</div></div>`).join('')}</div></div>
 <div class="panel"><h3>每月完结数量</h3><div class="bars">${counts.map((n, i) => `<div class="bar-row"><span>${i + 1} 月</span><div class="bar-track"><div class="bar-fill" style="width:${(n / Math.max(1, ...counts)) * 100}%"></div></div><span style="text-align:right">${n ? fmt(n) + ' 本' : '—'}</span></div>`).join('')}</div></div>
 <div class="report-note">统计说明：年度范围按书籍的完结日期确定；未填写或日期格式无效的书不会被自动归入某年。字数使用书籍条目中填写的数值。阅读跨度只根据开始日期和完结日期计算，不代表实际阅读时长。报告仅在当前设备根据现有书架即时生成，不会更改或删除书籍数据。</div>`;
}

export function renderStats(): void {
  initFilters();
  const yr = ($('statsYear') as HTMLSelectElement).value;
  const s = statsFor(getState().books, yr);
  $('statsCards').innerHTML =
    `<div class="stat-card"><span>完结书籍</span><strong>${fmt(s.arr.length)}</strong><small>${s.arr.length - s.dated.length ? `其中 ${s.arr.length - s.dated.length} 本未填写有效完结日期` : '按完结年份统计'}</small></div>` +
    `<div class="stat-card"><span>完结书籍收录字数</span><strong>${fmt(s.words)}</strong><small>仅统计有有效完结日期的书</small></div>` +
    `<div class="stat-card"><span>平均阅读跨度</span><strong>${s.avgDays ? s.avgDays + ' 天' : '—'}</strong><small>仅统计开始与完结日期齐全的书</small></div>` +
    `<div class="stat-card"><span>平均单本字数</span><strong>${fmt(s.avgWords)}</strong><small>字 / 本（有有效完结日期）</small></div>`;
  renderYearComparison(yr);
  const max = Math.max(...s.monthly, 1);
  $('monthlyBars').innerHTML = s.monthly
    .map((v, i) => `<div class="bar-row"><span>${i + 1} 月</span><div class="bar-track"><div class="bar-fill" style="width:${(v / max) * 100}%"></div></div><span style="text-align:right">${v ? fmt(v) : '—'}</span></div>`)
    .join('');
  $('typeStats').innerHTML = s.typeEntries.length
    ? s.typeEntries.map(([t, n]) => `<div class="type-item">${esc(t)}<b>${n} 本</b></div>`).join('')
    : '<div class="muted">暂无题材数据</div>';
  renderReadingAchievements(s.dated.length, s.words);
  renderAnnualReport(yr);
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines = 2): void {
  let line = '';
  const lines: string[] = [];
  for (const ch of String(text)) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = ch;
      if (lines.length >= maxLines) break;
    } else line = test;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && ctx.measureText(lines[lines.length - 1]).width > maxWidth) {
    while (lines[lines.length - 1] && ctx.measureText(lines[lines.length - 1] + '…').width > maxWidth) {
      lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1);
    }
    lines[lines.length - 1] += '…';
  }
  lines.forEach((t, i) => ctx.fillText(t, x, y + i * lineHeight));
}

export function downloadReadingMemoryCard(): void {
  const yr = ($('statsYear') as HTMLSelectElement).value;
  const s = statsFor(getState().books, yr);
  const tc: Record<string, number> = {};
  s.dated.forEach((b) => (b.type || '').split(/[，,、/]/).map((x) => x.trim()).filter(Boolean).forEach((t) => (tc[t] = (tc[t] || 0) + 1)));
  const topType = Object.entries(tc).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))[0]?.[0] || '待发现';
  const label = yr === 'all' ? '全部年份' : yr + ' 年';
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1500;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    alert('当前浏览器暂不支持生成图片，请使用年度报告打印功能。');
    return;
  }
  const grad = ctx.createLinearGradient(0, 0, 1200, 1500);
  grad.addColorStop(0, '#edf1e5');
  grad.addColorStop(0.58, '#fff7e8');
  grad.addColorStop(1, '#f0e2d4');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 1500);
  ctx.strokeStyle = 'rgba(120,139,114,.22)';
  ctx.lineWidth = 3;
  [90, 150, 210].forEach((r) => { ctx.beginPath(); ctx.arc(1110, 110, r, 0, Math.PI * 2); ctx.stroke(); });
  ctx.fillStyle = '#71816a';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText('READ ISLE  ·  READING MEMORIES', 90, 120);
  ctx.fillStyle = '#3d493e';
  ctx.font = 'bold 58px "PingFang SC", "Microsoft YaHei", sans-serif';
  wrapCanvasText(ctx, `${label}，与故事相遇`, 90, 235, 1000, 76, 2);
  ctx.fillStyle = '#78816f';
  ctx.font = '28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('每一本读完的书，都是走过的一段风景。', 90, 355);
  ctx.strokeStyle = '#cdd6c4';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(90, 425);
  ctx.lineTo(1110, 425);
  ctx.stroke();
  const statY = 535, statXs = [90, 465, 840], statValues = [fmt(s.dated.length), fmt(s.words), topType], statLabels = ['完结作品 · 本', '收录总字数', '常见题材'];
  statXs.forEach((x, i) => {
    ctx.fillStyle = '#3d493e';
    ctx.font = i === 2 ? 'bold 34px "PingFang SC", "Microsoft YaHei", sans-serif' : 'bold 48px Arial, sans-serif';
    wrapCanvasText(ctx, statValues[i], x, statY, 300, 56, 2);
    ctx.fillStyle = '#78816f';
    ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(statLabels[i], x, statY + 70);
  });
  ctx.strokeStyle = '#cdd6c4';
  ctx.beginPath();
  ctx.moveTo(90, 700);
  ctx.lineTo(1110, 700);
  ctx.stroke();
  ctx.fillStyle = '#a77e5b';
  ctx.font = '42px Georgia, serif';
  ctx.fillText(s.dated.length >= 10 ? '✦  ✦  ✦' : s.dated.length >= 5 ? '✦  ✦' : s.dated.length >= 1 ? '✦' : '♡', 90, 810);
  ctx.fillStyle = '#53634f';
  ctx.font = '34px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(s.dated.length ? '愿你始终有书可读，有梦可追。' : '每一次记录，都是阅读旅程的开始。', 90, 900);
  ctx.fillStyle = '#78816f';
  ctx.font = '22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('由阅屿 · Read Isle 生成', 90, 1370);
  ctx.fillText('数据仅依据当前书架中已记录的信息', 90, 1415);
  const a = document.createElement('a');
  a.download = 'read-isle-reading-memory-' + (yr === 'all' ? 'all-years' : yr) + '.png';
  a.href = canvas.toDataURL('image/png');
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const REPORT_STYLES = `body{font-family:Arial,"PingFang SC","Microsoft YaHei",sans-serif;color:#3d493e;background:#fff;margin:0;padding:28px;line-height:1.6}h2{margin:8px 0}.report-hero{background:#e8eddf;border:1px solid #dfe5d8;border-radius:16px;padding:22px;margin-bottom:16px}.report-kicker{font-size:11px;letter-spacing:2px;color:#536b59;font-weight:bold}.report-hero p{font-size:13px}.report-highlights{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:14px 0}.report-highlight,.panel{border:1px solid #e6e1d5;border-radius:12px;padding:14px;margin-bottom:12px;break-inside:avoid}.report-highlight span,.report-highlight small,.report-book-meta{display:block;color:#858b7e;font-size:11px}.report-highlight strong{display:block;font-size:18px;margin:6px 0;overflow-wrap:anywhere}.report-book{display:grid;grid-template-columns:30px 1fr auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid #eee}.report-rank{background:#e7ecdf;border-radius:8px;padding:4px;text-align:center}.report-book-title{font-size:13px;font-weight:bold}.report-book-words{font-size:12px;white-space:nowrap}.bars{display:grid;gap:8px}.bar-row{display:grid;grid-template-columns:44px 1fr 65px;gap:8px;align-items:center;font-size:12px}.bar-track{height:9px;background:#eee;border-radius:8px;overflow:hidden}.bar-fill{height:100%;background:#788b72}.report-note{margin-top:14px;padding:12px;background:#f6f3eb;border-radius:10px;font-size:11px}.achievement-heading{display:flex;justify-content:space-between;gap:12px}.achievement-heading h3{margin:0 0 5px}.achievement-heading p{margin:0}.achievement-count{font-size:11px;background:#e7ecdf;padding:6px 9px;border-radius:20px}.achievement-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.achievement-card{display:flex;gap:8px;border:1px solid #e6e1d5;border-radius:10px;padding:10px;break-inside:avoid}.achievement-card.locked{opacity:.72}.achievement-icon{font-size:18px}.achievement-copy strong{font-size:12px}.achievement-copy p,.achievement-status,.achievement-footnote{font-size:10px;color:#858b7e;margin:4px 0 0}.achievement-status{display:block}.achievements-panel{margin-bottom:14px}@media(max-width:600px){body{padding:14px}.report-highlights,.achievement-grid{grid-template-columns:repeat(2,1fr)}}@media print{body{padding:0}.report-hero,.panel,.report-highlight{break-inside:avoid}}`;

export function exportAnnualReport(): void {
  const source = $('annualReport');
  if (!source || !source.innerHTML) renderStats();
  const achievementSource = $('statsView').querySelector('.achievements-panel');
  const reportHtml = (achievementSource ? achievementSource.outerHTML : '') + (source ? source.innerHTML : '');
  const title = ($('statsYear') as HTMLSelectElement).value === 'all' ? '全部年份' : ($('statsYear') as HTMLSelectElement).value + '年';
  const popup = window.open('', '_blank');
  if (!popup) {
    alert('浏览器拦截了报告窗口。请允许此网站打开弹出窗口后再试。');
    return;
  }
  popup.document.open();
  popup.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>阅屿 · ${title}阅读报告</title><style>${REPORT_STYLES}</style></head><body><div style="font-size:12px;color:#858b7e;margin-bottom:12px">阅屿 · Read Isle　|　${esc(title)}阅读报告</div>${reportHtml}<p style="font-size:10px;color:#999;margin-top:18px">由阅屿 · Read Isle 生成</p><script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>`);
  popup.document.close();
}

export function bindStats(): void {
  ($('statsYear') as HTMLSelectElement).onchange = renderStats;
  $('exportReportBtn').onclick = exportAnnualReport;
  $('downloadMemoryCardBtn').onclick = downloadReadingMemoryCard;
}

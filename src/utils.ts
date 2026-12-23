import { TIER_ALIAS } from './constants';
import type { Book } from './types';

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

export const fmt = (n: unknown): string => Number(n || 0).toLocaleString('zh-CN');

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c
  );

export const dateText = (d?: string): string => (d ? d.replaceAll('-', '.') : '未记录');
export const authorOf = (b: Book): string => (b.author || '').trim() || '作者未填写';
export const isIsoDate = (d?: unknown): d is string => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
/** 本地自然日的 YYYY-MM-DD；不能用 toISOString()（UTC 会在东八区凌晨偏移一天）。 */
export const todayIso = (d = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const normalizeTier = (t: string): string => TIER_ALIAS[t] || t;

export const splitTags = (s?: string): string[] =>
  (s || '')
    .split(/[，,、/]/)
    .map((x) => x.trim())
    .filter(Boolean);

export const splitPeople = (s: unknown): string[] => {
  if (Array.isArray(s)) return s.map((x) => String(x).trim()).filter(Boolean);
  if (typeof s !== 'string') return [];
  return s
    .split(/[，,、/；;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
};

export function hexMix(hex1: string, hex2: string, weight: number): string {
  const a = hex1.replace('#', '');
  const b = hex2.replace('#', '');
  if (a.length !== 6 || b.length !== 6) return hex1;
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const x = parseInt(a.slice(i * 2, i * 2 + 2), 16);
    const y = parseInt(b.slice(i * 2, i * 2 + 2), 16);
    out += Math.round(x * (1 - weight) + y * weight)
      .toString(16)
      .padStart(2, '0');
  }
  return out;
}

export const newId = (prefix = 'b'): string =>
  prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** 生成显示用 ISO 时间戳，保证单调不早于 lastSeen（Lamport 时钟钳制）。 */
export function monotonicNow(lastSeen?: string): string {
  const now = Date.now();
  const seen = lastSeen ? Date.parse(lastSeen) : NaN;
  return new Date(Number.isFinite(seen) ? Math.max(now, seen + 1) : now).toISOString();
}

export function assignCalendarColors(list: Book[], bookColors: string[]): void {
  const used = new Set<string>();
  for (const b of list) {
    if (b.calendarColor && !used.has(b.calendarColor)) {
      used.add(b.calendarColor);
      continue;
    }
    const pick = bookColors.find((c) => !used.has(c)) || bookColors[used.size % bookColors.length];
    b.calendarColor = pick;
    used.add(pick);
  }
}

export const prefersDark = (): boolean =>
  typeof window !== 'undefined' &&
  !!window.matchMedia &&
  window.matchMedia('(prefers-color-scheme: dark)').matches;

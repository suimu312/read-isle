import type { Appearance } from './types';

export const KEY = 'read-isle-books-v1';
export const APPEARANCE_KEY = 'read-isle-appearance-v1';
export const BACKUP_THRESHOLD = 12;
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const DEFAULT_APPEARANCE: Appearance = {
  theme: '#788b72',
  paper: '#fffdf8',
  opacity: 94,
  wallpaper: '',
  mode: 'light',
  style: 'paper',
  blur: 8,
  g1: '#c8b8e8',
  g2: '#a8d8c8',
};

export const palette: Record<string, string> = {
  green: 'linear-gradient(145deg,#a9b79d,#536b59)',
  brown: 'linear-gradient(145deg,#c9a27e,#815c43)',
  blue: 'linear-gradient(145deg,#9db9c0,#4d707b)',
  rose: 'linear-gradient(145deg,#dfb6a8,#a96f73)',
  gold: 'linear-gradient(145deg,#e0c88b,#9d7b44)',
  purple: 'linear-gradient(145deg,#b6a6c7,#6d5c82)',
};

export const bookColors = [
  '#dcebf0|#456d7a',
  '#e8e4f4|#66568a',
  '#f4e3d8|#956344',
  '#dfead8|#526b48',
  '#f2e6b9|#78652e',
  '#f3dfe8|#8a526b',
  '#dce8e3|#466e60',
  '#e8e2d9|#79634e',
  '#d9e3f6|#4d638a',
  '#f1ddd1|#925d49',
  '#d9eee9|#3f7469',
  '#eee0f0|#805c83',
  '#e4e9c9|#65733f',
  '#f7e4b8|#8c6a2d',
  '#dce6e9|#526c79',
  '#f0dfe0|#8d5960',
];

export const RANK_TIERS = ['top0', '顶级', '还行吧', 'NPC', '拉'] as const;
export const TIER_CLASS: Record<string, string> = {
  top0: 't0',
  顶级: 't1',
  还行吧: 't2',
  NPC: 't3',
  拉: 't4',
};
export const TIER_ALIAS: Record<string, string> = {
  夯: 'top0',
  人上人: '还行吧',
};

/** AI 智能识别暂未启用：函数代码保留在 supabase/functions/ai-import，未部署、未配置 key。 */
export const AI_IMPORT_ENABLED = false;

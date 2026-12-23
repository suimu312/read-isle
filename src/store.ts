import { DEFAULT_APPEARANCE, bookColors } from './constants';
import type { Appearance, Book, CloudUser, SqlRankingState } from './types';
import { assignCalendarColors } from './utils';

/** 唯一状态源：领域数据与持久化状态集中在此，视图层通过 subscribe 响应变化。 */
export interface AppState {
  /** 含逻辑修订号与软删除墓碑的完整记录；UI 请经 visibleBooks() 读取 */
  books: Book[];
  appearance: Appearance;
  cloudUser: CloudUser | null;
  cloudReady: boolean;
  cloudChoiceBusy: boolean;
  sqlRanking: Map<string, number> | null;
  sqlRankingState: SqlRankingState;
}

export type ChangeReason = 'books' | 'appearance' | 'cloud' | 'ranking' | 'init';
type Listener = (state: AppState, reason: ChangeReason) => void;

let state: AppState = {
  books: [],
  appearance: { ...DEFAULT_APPEARANCE },
  cloudUser: null,
  cloudReady: false,
  cloudChoiceBusy: false,
  sqlRanking: null,
  sqlRankingState: 'off',
};

const listeners = new Set<Listener>();
let persistHook: ((s: AppState, reason: ChangeReason) => boolean) | null = null;

export const getState = (): AppState => state;
export const setPersistHook = (fn: (s: AppState, reason: ChangeReason) => boolean): void => {
  persistHook = fn;
};
export const subscribe = (fn: Listener): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const emit = (reason: ChangeReason): void => {
  listeners.forEach((fn) => fn(state, reason));
};

/**
 * 单向数据流写入口。
 * 返回 false 表示持久化失败并已回滚到上一次成功状态。
 */
export function commit(mutator: (draft: AppState) => void, reason: ChangeReason): boolean {
  const prev = state;
  const draft: AppState = {
    ...prev,
    books: [...prev.books],
    appearance: { ...prev.appearance },
  };
  mutator(draft);
  assignCalendarColors(draft.books, bookColors);
  state = draft;
  if (reason === 'books' || reason === 'appearance') {
    if (persistHook && !persistHook(state, reason)) {
      state = prev;
      emit('init');
      return false;
    }
  }
  emit(reason);
  return true;
}

/** 仅更新内存状态（用于云同步元数据、初始化加载等，不触发本地持久化）。 */
export function updateMeta(patch: Partial<AppState>): void {
  state = { ...state, ...patch };
  emit('cloud');
}

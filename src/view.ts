import type { BatchCandidate, TabId } from './types';
import { todayIso } from './utils';

/** UI 视图状态：与领域数据分离，不参与持久化与云同步。 */
const now = new Date();

export const view = {
  activeTab: 'shelf' as TabId,
  activeMonth: 'all',
  activeYear: 'all',
  activeAuthor: '',
  detailId: null as string | null,
  quoteIndex: 0,
  uploadedCover: null as string | null,
  uploadedCoverRef: null as string | null,
  shelfViewMode: 'grid' as 'grid' | 'timeline',
  calendarDate: new Date(now.getFullYear(), now.getMonth(), 1),
  selectedCalendarDate: todayIso(),
  waitingMode: 'none' as 'none' | 'author' | 'type',
  finishPickerDate: '',
  batchCandidates: [] as BatchCandidate[],
};

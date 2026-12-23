/** 阅屿核心数据模型。所有字段均向后兼容旧版 JSON 备份。 */
export interface Book {
  id: string;
  title: string;
  shortName?: string;
  author?: string;
  protagonists?: string[] | string;
  type?: string;
  words?: number;
  chapterCount?: number;
  ratingGroup?: string;
  rankOrder?: number;
  relationshipTags?: string;
  status: '已完结' | '阅读中' | '想读' | '弃读' | string;
  coverColor?: string;
  calendarColor?: string;
  startDate?: string;
  finishDate?: string;
  finishTime?: string;
  dateSource?: string;
  source?: string;
  quote?: string;
  notes?: string;
  /** 旧版内联 dataURL（会被迁移到 IndexedDB）或云端公开 URL */
  cover?: string | null;
  /** IndexedDB 中的封面引用 */
  coverRef?: string;
  /** TXT 导入时记录的原始文件名 */
  sourceFile?: string;
  createdAt?: string;
  updatedAt?: string;
  /** 逻辑修订号：同步冲突的主判据，不依赖设备墙上时钟 */
  rev?: number;
  /** 软删除墓碑：非空即已删除，防止跨设备同步时复活 */
  deletedAt?: string | null;
}

export type AppearanceStyle = 'paper' | 'glass' | 'studio';
export type DisplayMode = 'light' | 'dark' | 'auto';

export interface Appearance {
  theme: string;
  paper: string;
  opacity: number;
  wallpaper: string;
  mode: DisplayMode | string;
  style: AppearanceStyle | string;
  blur: number;
  g1: string;
  g2: string;
}

export type TabId = 'shelf' | 'waiting' | 'archive' | 'stats' | 'ranking' | 'quotes';
export type SqlRankingState = 'off' | 'ready' | 'pending' | 'missing';
export type SyncBadgeState = '' | 'pending' | 'saving' | 'synced' | 'error';

export interface CloudUser {
  id: string;
  email?: string;
}

export interface CloudRow {
  books: Book[];
  appearance?: Partial<Appearance>;
  updated_at?: string;
}

export interface MergeStats {
  merged: Book[];
  fromLocal: number;
  fromCloud: number;
  onlyLocal: number;
  onlyCloud: number;
  appliedDeletes: number;
  conflicts: number;
}

export interface FinishRow {
  title: string;
  startDate: string;
  finishDate: string;
  finishTime: string;
  source: string;
  dateSource: string;
}

export interface NoteBlock {
  title: string;
  author: string;
  protagonists: string;
  type: string;
  words: number;
  chapterCount: number;
  relationshipTags: string;
  notes: string;
  ratingGroup: string;
  source: string;
}

export interface BatchCandidate {
  title: string;
  author?: string;
  protagonists?: string;
  type?: string;
  words?: number;
  chapterCount?: number;
  ratingGroup?: string;
  relationshipTags?: string;
  notes?: string;
  startDate?: string;
  finishDate?: string;
  finishTime?: string;
  dateSource?: string;
  source?: string;
  existingId?: string;
  include?: boolean;
  status?: string;
  startDateInferred?: boolean;
}

export interface SupabaseLike {
  auth: {
    getSession(): Promise<{ data: { session: { user: CloudUser } | null } }>;
    onAuthStateChange(
      cb: (event: string, session: { user: CloudUser } | null) => void
    ): { data: { subscription: { unsubscribe(): void } } };
    signUp(opts: { email: string; password: string }): Promise<{
      data: { session: unknown; user: CloudUser | null };
      error: { message: string } | null;
    }>;
    signInWithPassword(opts: { email: string; password: string }): Promise<{
      error: { message: string } | null;
    }>;
    signOut(): Promise<{ error: { message: string } | null }>;
  };
  from(table: string): {
    select(cols: string): {
      eq(col: string, value: string): PromiseLike<{
        data: Array<Record<string, unknown>> | null;
        error: { message: string } | null;
      }> & {
        maybeSingle(): Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
      };
    };
    upsert(payload: unknown, opts: { onConflict: string }): Promise<{
      error: { message: string } | null;
    }>;
  };
  storage: {
    from(bucket: string): {
      upload(
        path: string,
        blob: Blob,
        opts: Record<string, unknown>
      ): Promise<{ error: { message: string } | null }>;
      getPublicUrl(path: string): { data: { publicUrl: string } };
    };
  };
  functions: {
    invoke(name: string, opts: { body: unknown }): Promise<{
      data: { books?: unknown[]; model?: string; error?: string } | null;
      error: { message: string } | null;
    }>;
  };
}

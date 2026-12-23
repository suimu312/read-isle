import type { BrowserContext } from '@playwright/test';

export const MOCK_USER_ID = '11111111-1111-4111-8111-111111111111';
export const MOCK_USER = { id: MOCK_USER_ID, email: 'e2e@read-isle.test' };

export interface CloudCall {
  table: string;
  op: 'select' | 'upsert';
  count: number;
  ids?: string[];
}

/** 跨浏览器上下文共享的内存「云端」，用于验证双写与跨设备同步。 */
export class MockSupabaseCloud {
  private rows: Record<string, Record<string, unknown>> = {};
  private books: Record<string, Record<string, unknown>> = {};
  private appearance: Record<string, Record<string, unknown>> = {};
  normalizedEnabled = true;
  readonly calls: CloudCall[] = [];

  reset(): void {
    this.rows = {};
    this.books = {};
    this.appearance = {};
    this.calls.length = 0;
    this.normalizedEnabled = true;
  }

  /** 模拟另一台设备／旧客户端只写了 JSONB 快照，规范化表尚未同步。 */
  seedLegacyRow(userId: string, books: unknown[], appearance: Record<string, unknown> = {}): void {
    this.rows[userId] = { user_id: userId, books, appearance, updated_at: new Date().toISOString() };
  }

  getLegacyRow(userId = MOCK_USER_ID): Record<string, unknown> | undefined {
    return this.rows[userId];
  }

  getNormalizedBooks(userId = MOCK_USER_ID): Record<string, unknown>[] {
    return Object.values(this.books).filter((b) => b.user_id === userId);
  }

  getAppearance(userId = MOCK_USER_ID): Record<string, unknown> | undefined {
    return this.appearance[userId];
  }

  handle(action: string, payload: Record<string, unknown>): unknown {
    const table = String(payload.table || '');
    const filter = payload.filter as { col: string; val: string } | undefined;
    const userId = String(filter?.val || '');
    const missing = () => ({ data: null, error: { message: `Could not find the table public.${table} in schema public` } });

    if (!this.normalizedEnabled && table !== 'reading_data') return missing();

    if (action === 'select') {
      this.calls.push({ table, op: 'select', count: 0 });
      if (table === 'reading_data') return { data: this.rows[userId] ? [this.rows[userId]] : [], error: null };
      if (table === 'reading_books') return { data: this.getNormalizedBooks(userId), error: null };
      if (table === 'reading_appearance') return { data: this.appearance[userId] ? [this.appearance[userId]] : [], error: null };
      if (table === 'reading_ranking_v2' || table === 'reading_ranking') {
        const tiers: Record<string, number> = { top0: 1, '顶级': 2, '还行吧': 3, NPC: 4, '拉': 5 };
        const visible = this.getNormalizedBooks(userId)
          .filter((b) => !b.deleted_at && b.rating_group)
          .sort((a, b) => (Number(a.rank_order) || 0) - (Number(b.rank_order) || 0));
        const counters: Record<string, number> = {};
        const data = visible.map((b) => {
          const g = String(b.rating_group);
          counters[g] = (counters[g] || 0) + 1;
          return { book_id: b.id, rating_group: g, tier_level: tiers[g] ?? 9, rank_no: counters[g] };
        });
        return { data, error: null };
      }
      return { data: [], error: { message: `Could not find the table public.${table}` } };
    }

    if (action === 'upsert') {
      const p = payload.payload;
      const list = Array.isArray(p) ? p : [p];
      const ids = list.map((x: Record<string, unknown>) => String(x?.id ?? ''));
      this.calls.push({ table, op: 'upsert', count: list.length, ids });
      if (table === 'reading_data') {
        for (const x of list) this.rows[String(x.user_id)] = x as Record<string, unknown>;
      } else if (table === 'reading_books') {
        for (const x of list) {
          const row = x as Record<string, unknown>;
          this.books[`${row.user_id}|${row.id}`] = row;
        }
      } else if (table === 'reading_appearance') {
        for (const x of list) {
          const row = x as Record<string, unknown>;
          this.appearance[String(row.user_id)] = row;
        }
      }
      return { error: null };
    }
    return { error: null };
  }

  /** 向页面注入假 Supabase 客户端，使引导流程走真实 initCloud / sync 代码路径。 */
  async install(context: BrowserContext): Promise<void> {
    // index.html 末尾的静态 CDN script 会覆盖注入的 window.supabase，这里拦截掉它。
    await context.route('**/*supabase-js*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
    );
    await context.exposeBinding('__readIsleCloud', (_source, action: string, payload: Record<string, unknown>) =>
      this.handle(action, payload)
    );
    // 注意：addInitScript 的函数体会被原样序列化到浏览器执行，不能含任何 TS 类型语法。
    await context.addInitScript((user) => {
      const w = window;
      Object.assign(w, {
        READ_ISLE_SUPABASE_URL: 'https://e2e.supabase.co',
        READ_ISLE_SUPABASE_ANON_KEY: 'e2e-anon-key',
      });
      const call = (action, payload) => Reflect.get(w, '__readIsleCloud')(action, payload);

      const makeQuery = (table) => {
        let filter = null;
        const run = async () => call('select', { table, filter });
        const q = {
          eq(col, val) { filter = { col, val }; return q; },
          then(onFulfilled, onRejected) { return run().then(onFulfilled, onRejected); },
          maybeSingle: async () => {
            const r = await run();
            return { data: r.error ? null : (r.data?.[0] ?? null), error: r.error };
          },
        };
        return q;
      };

      Object.assign(w, {
        supabase: {
          createClient: () => ({
            auth: {
              getSession: async () => ({ data: { session: { user } } }),
              onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
              signUp: async () => ({ data: { session: { user }, user }, error: null }),
              signInWithPassword: async () => ({ error: null }),
              signOut: async () => ({ error: null }),
            },
            from: (table) => ({
              select: () => makeQuery(table),
              upsert: (payload, opts) => call('upsert', { table, payload, opts }),
            }),
            storage: {
              from: () => ({
                upload: async () => ({ error: null }),
                getPublicUrl: (path) => ({ data: { publicUrl: 'https://e2e.local/' + path } }),
              }),
            },
            functions: { invoke: async () => ({ data: null, error: null }) },
          }),
        },
      });
    }, MOCK_USER);
  }
}

import { resolveCover } from './cover-db';
import {
  RANKING_V2_VIEW,
  isMissingRelationError,
  loadNormalizedAppearance,
  loadNormalizedBooks,
  writeNormalizedSnapshot,
} from './db-normalized';
import { mergeBookRecords, mergeBooks, visibleBooks } from './merge';
import { commit, getState, updateMeta } from './store';
import type { Book, CloudRow, MergeStats, SupabaseLike } from './types';
import { $ } from './utils';
import { render } from './render';
import { setCloudStatus, setSyncBadge, updateAccountUI } from './render/common';

let client: SupabaseLike | null = null;
let cloudSaveTimer: ReturnType<typeof setTimeout> | null = null;
/** 规范化表未部署时本会话只走 JSONB 快照，避免每次保存都触发一次缺失表报错。 */
let normalizedUnavailable = false;
export const getClient = (): SupabaseLike | null => client;
export const getCloudUser = () => getState().cloudUser;

const cloudInitKey = (): string | null => {
  const user = getState().cloudUser;
  return user ? 'read-isle-cloud-initialized-v1:' + user.id : null;
};

export function cloudConfigured(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return !!(
    w.READ_ISLE_SUPABASE_URL &&
    w.READ_ISLE_SUPABASE_ANON_KEY &&
    !String(w.READ_ISLE_SUPABASE_URL).includes('YOUR_PROJECT') &&
    !String(w.READ_ISLE_SUPABASE_ANON_KEY).includes('YOUR_ANON')
  );
}

function markCloudInitialized(): void {
  try {
    const k = cloudInitKey();
    if (k) localStorage.setItem(k, '1');
  } catch {
    // ignore
  }
  updateMeta({ cloudReady: true });
  void loadRankingFromSql();
}

export async function ensureSupabaseSDK(): Promise<boolean> {
  const w = window as unknown as { supabase?: { createClient: unknown } };
  if (w.supabase && w.supabase.createClient) return true;
  const sources = ['https://unpkg.com/@supabase/supabase-js@2', 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'];
  for (const src of sources) {
    const ok = await new Promise<boolean>((resolve) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve(!!(w.supabase && w.supabase.createClient));
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
    if (ok) return true;
  }
  return false;
}

export async function initCloud(): Promise<void> {
  if (!cloudConfigured()) {
    setCloudStatus('未读取到 Supabase 配置', '请确认 GitHub 仓库根目录存在 supabase-config.js，且其中的项目 URL 与 anon/publishable key 是原来可用的配置。不要把密钥发给别人。当前本机数据不受影响。');
    updateAccountUI();
    setSyncBadge('', '仅存本机');
    return;
  }
  const w = window as unknown as {
    supabase?: { createClient: (u: string, k: string) => SupabaseLike };
    READ_ISLE_SUPABASE_URL?: string;
    READ_ISLE_SUPABASE_ANON_KEY?: string;
  };
  if (!w.supabase?.createClient) {
    setCloudStatus('Supabase 客户端加载失败', '可能是当前网络无法访问 SDK CDN。请切换 Wi-Fi/手机流量，稍后刷新；本机书架仍可使用。');
    updateAccountUI();
    return;
  }
  try {
    client = w.supabase.createClient(String(w.READ_ISLE_SUPABASE_URL), String(w.READ_ISLE_SUPABASE_ANON_KEY));
    const { data: { session } } = await client.auth.getSession();
    updateMeta({ cloudUser: session?.user || null });
    updateAccountUI();
    if (getState().cloudUser) {
      if (localStorage.getItem(cloudInitKey() || '') === '1') {
        updateMeta({ cloudReady: true });
        setCloudStatus('云端账号已连接', '此设备已完成首次同步设置。保存书籍后会自动同步；点击“立即同步”可手动选择同步方向。');
        setSyncBadge('synced', '已同步');
        void loadRankingFromSql();
      } else {
        setCloudStatus('已登录，等待首次同步', '请先选择保留本机数据或下载云端数据。');
        setTimeout(() => { void initialCloudChoice(); }, 0);
      }
    } else {
      setCloudStatus('尚未登录', '本机数据仍可正常使用。登录后可同步到云端。');
    }
    setSyncBadge('', '仅存本机');
    client.auth.onAuthStateChange((event, session) => {
      updateMeta({ cloudUser: session?.user || null });
      updateAccountUI();
      if (!getState().cloudUser) {
        updateMeta({ cloudReady: false, sqlRanking: null, sqlRankingState: 'off' });
        setCloudStatus('尚未登录', '本机数据仍可正常使用。登录后可同步到云端。');
        setSyncBadge('', '仅存本机');
        return;
      }
      if (event === 'SIGNED_IN' && localStorage.getItem(cloudInitKey() || '') !== '1') {
        updateMeta({ cloudReady: false });
        setCloudStatus('已登录，正在检查云端', '首次登录需要选择同步方向。');
        setTimeout(() => { void initialCloudChoice(); }, 0);
      } else if (localStorage.getItem(cloudInitKey() || '') === '1') {
        updateMeta({ cloudReady: true });
        setCloudStatus('云端账号已连接', '此设备已完成首次同步设置。保存书籍后会自动同步。');
        void loadRankingFromSql();
      }
    });
  } catch (e) {
    setCloudStatus('云端连接失败', (e as Error).message || '请检查 Supabase 配置和网络。');
  }
}

/**
 * 读时双检：先读兼容快照 reading_data，再尝试读规范化表 reading_books/reading_appearance。
 * 两表都可用时按 rev + 墓碑规则收敛（修复双写期单表写入失败），未建表时自动降级。
 */
export async function getCloudRow(): Promise<CloudRow | null> {
  const user = getState().cloudUser;
  if (!client || !user) throw new Error('请先登录云端账号。');
  const { data, error } = await client
    .from('reading_data')
    .select('books,appearance,updated_at')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  const legacy = data as unknown as CloudRow | null;
  if (normalizedUnavailable) return legacy;
  try {
    const [normBooks, normAppearance] = await Promise.all([
      loadNormalizedBooks(client, user.id),
      loadNormalizedAppearance(client, user.id),
    ]);
    if (normBooks === null && normAppearance === null) {
      normalizedUnavailable = true;
      return legacy;
    }
    const legacyBooks = Array.isArray(legacy?.books) ? legacy!.books : [];
    const rows = normBooks ?? [];
    const books = mergeBookRecords(legacyBooks, rows);
    const appearance = {
      ...(legacy?.appearance && typeof legacy.appearance === 'object' ? legacy.appearance : {}),
      ...(normAppearance || {}),
    };
    if (!books.length && !legacy) return null;
    return { books, appearance, updated_at: legacy?.updated_at };
  } catch {
    // 规范化表读取异常时不阻断主同步路径，退回旧快照
    return legacy;
  }
}

async function prepareBooksForCloud(source: Book[]): Promise<Book[]> {
  const result: Book[] = [];
  const user = getState().cloudUser!;
  for (const item of source) {
    const copy: Book = { ...item };
    let coverData = typeof copy.cover === 'string' && copy.cover.startsWith('data:image/') ? copy.cover : null;
    if (!coverData && copy.coverRef) {
      coverData = await resolveCover({ coverRef: copy.coverRef });
    }
    if (coverData) {
      setCloudStatus('正在处理封面', '正在把《' + (copy.title || '未命名书籍') + '》的封面上传到云端存储…');
      const response = await fetch(coverData);
      const blob = await response.blob();
      const path = user.id + '/' + String(copy.id).replace(/[^a-zA-Z0-9_-]/g, '_') + '.jpg';
      const { error: uploadError } = await client!.storage.from('read-isle-covers').upload(path, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
      if (uploadError) throw new Error('封面上传失败（' + (copy.title || '未命名书籍') + '）：' + uploadError.message + '。请确认已创建 read-isle-covers 存储桶并运行新版 SQL。');
      const { data } = client!.storage.from('read-isle-covers').getPublicUrl(path);
      copy.cover = data.publicUrl;
    }
    delete copy.coverRef;
    result.push(copy);
  }
  return result;
}

export async function writeCloud(): Promise<void> {
  const user = getState().cloudUser;
  if (!client || !user) throw new Error('请先登录云端账号。');
  // 含墓碑整体上传，让跨设备删除能正确传播
  const cloudBooks = await prepareBooksForCloud(getState().books);
  const payload = { user_id: user.id, books: cloudBooks, appearance: getState().appearance, updated_at: new Date().toISOString() };
  const { error } = await client.from('reading_data').upsert(payload, { onConflict: 'user_id' });
  if (error) throw error;
  // 写时双写：兼容快照 + 规范化表；规范化表未部署时静默降级，真实错误照常上抛。
  if (!normalizedUnavailable) {
    try {
      await writeNormalizedSnapshot(client, user.id, cloudBooks, getState().appearance);
    } catch (e) {
      if (isMissingRelationError(e)) normalizedUnavailable = true;
      else throw e;
    }
  }
  setCloudStatus('已同步到云端', '最近同步：' + new Date().toLocaleString() + '。书籍资料已上传；封面图片使用云端存储。');
  setSyncBadge('synced', '已同步');
  if (getState().sqlRankingState === 'pending') void loadRankingFromSql();
}

export function queueCloudSave(): void {
  if (!getState().cloudUser || !client || !getState().cloudReady) return;
  clearTimeout(cloudSaveTimer ?? undefined);
  setSyncBadge('saving', '正在同步…');
  cloudSaveTimer = setTimeout(() => {
    writeCloud().catch((e) => {
      setCloudStatus('自动同步失败', (e as Error).message + '。本机数据仍保留，请检查网络和云端存储设置后点击“立即同步”重试。');
      setSyncBadge('error', '同步失败');
    });
  }, 1200);
}

function applyCloudRow(row: CloudRow): void {
  commit((d) => {
    d.books = Array.isArray(row.books) ? row.books : [];
    if (row.appearance && typeof row.appearance === 'object') {
      d.appearance = { ...d.appearance, ...row.appearance };
    }
  }, 'books');
  try {
    localStorage.setItem('read-isle-appearance-v1', JSON.stringify(getState().appearance));
  } catch {
    // ignore
  }
  render();
}

export async function loadRankingFromSql(): Promise<void> {
  const user = getState().cloudUser;
  if (!client || !user) {
    updateMeta({ sqlRanking: null, sqlRankingState: 'off' });
    render();
    return;
  }
  const toMap = (data: Array<Record<string, unknown>> | null): Map<string, number> => {
    const m = new Map<string, number>();
    (Array.isArray(data) ? data : []).forEach((r) => m.set(String(r.book_id), Number(r.rank_no) || 1e9));
    return m;
  };
  try {
    // 优先使用基于规范化表的视图，未部署时降级到 JSONB 视图
    const v2 = await client.from(RANKING_V2_VIEW).select('book_id,rating_group,rank_no').eq('user_id', user.id);
    if (!v2.error) {
      updateMeta({ sqlRanking: toMap(v2.data), sqlRankingState: 'ready' });
      render();
      return;
    }
    if (!isMissingRelationError(v2.error)) {
      updateMeta({ sqlRanking: null, sqlRankingState: 'missing' });
      render();
      return;
    }
    const legacy = await client.from('reading_ranking').select('book_id,rating_group,rank_no').eq('user_id', user.id);
    if (legacy.error) {
      updateMeta({ sqlRanking: null, sqlRankingState: 'missing' });
      render();
      return;
    }
    updateMeta({ sqlRanking: toMap(legacy.data), sqlRankingState: 'ready' });
    render();
  } catch {
    updateMeta({ sqlRanking: null, sqlRankingState: 'missing' });
    render();
  }
}

function applyMergeResult(row: CloudRow): MergeStats {
  const m = mergeBooks(getState().books, Array.isArray(row.books) ? row.books : []);
  commit((d) => { d.books = m.merged; }, 'books');
  if (row.appearance && typeof row.appearance === 'object') {
    commit((d) => { d.appearance = { ...d.appearance, ...row.appearance }; }, 'appearance');
    try {
      localStorage.setItem('read-isle-appearance-v1', JSON.stringify(getState().appearance));
    } catch {
      // ignore
    }
  }
  render();
  return m;
}

export async function initialCloudChoice(): Promise<void> {
  if (!client || !getState().cloudUser || getState().cloudChoiceBusy) return;
  updateMeta({ cloudChoiceBusy: true, cloudReady: false });
  try {
    const row = await getCloudRow();
    if (!row) {
      const localCount = visibleBooks(getState().books).length;
      if (localCount && confirm('云端还没有书架数据。点击“确定”将把本机 ' + localCount + ' 本书上传到云端；点击“取消”则暂不上传，本机数据不变。')) {
        await writeCloud();
      } else {
        setCloudStatus('已登录，云端暂无数据', '新增或导入书籍后会自动同步。');
      }
      markCloudInitialized();
      return;
    }
    const cb = Array.isArray(row.books) ? row.books : [];
    if (confirm('发现云端已有 ' + visibleBooks(cb).length + ' 本书（云端更新时间：' + (row.updated_at ? new Date(row.updated_at).toLocaleString() : '未知') + '）。\n\n点击「确定」智能合并本机与云端（按每本书的逻辑修订号取较新版本，并同步删除记录，推荐）；点击「取消」选择强制覆盖方向。')) {
      const m = mergeBooks(getState().books, cb);
      commit((d) => { d.books = m.merged; }, 'books');
      if (row.appearance && typeof row.appearance === 'object') {
        commit((d) => { d.appearance = { ...d.appearance, ...row.appearance }; }, 'appearance');
        try { localStorage.setItem('read-isle-appearance-v1', JSON.stringify(getState().appearance)); } catch { /* ignore */ }
      }
      render();
      await writeCloud();
      setCloudStatus('已智能合并', '共 ' + m.merged.length + ' 本，已同步到本机与云端。');
    } else if (confirm('确定用本机 ' + visibleBooks(getState().books).length + ' 本书覆盖云端吗？点「取消」则下载云端覆盖本机。')) {
      await writeCloud();
      setCloudStatus('已上传本机数据', '云端已被本机书架覆盖。');
    } else {
      applyCloudRow(row);
      setCloudStatus('已从云端恢复', '云端书架和外观已加载到本机。');
    }
    markCloudInitialized();
  } catch (e) {
    setCloudStatus('读取云端失败', (e as Error).message || '请检查表结构和 RLS 策略。');
    updateMeta({ cloudReady: false });
    setSyncBadge('error', '同步失败');
  } finally {
    updateMeta({ cloudChoiceBusy: false });
  }
}

export async function syncNowSafely(): Promise<void> {
  if (!getState().cloudUser || !client) { alert('请先登录。'); return; }
  if (getState().cloudChoiceBusy) return;
  updateMeta({ cloudChoiceBusy: true });
  try {
    const row = await getCloudRow();
    const cloudBooks = Array.isArray(row?.books) ? row!.books : [];
    const localVisible = visibleBooks(getState().books);
    const cloudVisible = visibleBooks(cloudBooks);
    // 注意：cloudBooks 可能只含删除墓碑（全删场景），此时 cloudVisible 为空但不是「云端无数据」，
    // 必须走下方 mergeBooks 才能把删除传播到本机，否则会把已删书籍复活。
    if (!row || !cloudBooks.length) {
      if (!localVisible.length) {
        setCloudStatus('两端都为空', '本机与云端都没有书架数据。');
        markCloudInitialized();
        return;
      }
      if (confirm('云端目前没有书架数据。是否上传本机 ' + localVisible.length + ' 本书及外观设置？')) {
        await writeCloud();
        markCloudInitialized();
      } else setCloudStatus('未执行同步', '本机和云端数据均未改变。');
      return;
    }
    const m = mergeBooks(getState().books, cloudBooks);
    const msg = '检测到本机 ' + localVisible.length + ' 本、云端 ' + cloudVisible.length + ' 本书。\n\n点击「确定」智能合并：按每本书的逻辑修订号取较新版本并同步删除（本机更新 ' + m.fromLocal + ' 本、云端更新 ' + (m.fromCloud + m.onlyCloud) + ' 本、仅本机有 ' + m.onlyLocal + ' 本、应用删除 ' + m.appliedDeletes + ' 本），合并后同步到两端。\n\n点击「取消」可改为强制上传或强制下载。';
    if (confirm(msg)) {
      const applied = applyMergeResult(row);
      await writeCloud();
      markCloudInitialized();
      setCloudStatus('已智能合并并同步', '共 ' + applied.merged.length + ' 本：采用本机较新 ' + applied.fromLocal + ' 本、云端较新 ' + (applied.fromCloud + applied.onlyCloud) + ' 本、同步删除 ' + applied.appliedDeletes + ' 本。');
    } else if (confirm('确定用本机 ' + localVisible.length + ' 本书和当前外观覆盖云端吗？建议先导出 JSON 备份。\n\n点「取消」则改为下载云端覆盖本机。')) {
      await writeCloud();
      markCloudInitialized();
      setCloudStatus('已上传本机数据', '云端已被本机书架覆盖。');
    } else {
      if (confirm('最后确认：下载云端 ' + cloudVisible.length + ' 本书覆盖本机？本机未备份的更改会丢失。')) {
        applyCloudRow(row);
        markCloudInitialized();
        setCloudStatus('已从云端恢复', '已下载云端书架和外观设置。');
      } else setCloudStatus('未执行同步', '本机和云端数据均未改变。');
    }
  } catch (e) {
    setCloudStatus('同步失败', (e as Error).message || '请检查网络、数据库表和权限策略。');
    setSyncBadge('error', '同步失败');
    alert('同步失败：' + ((e as Error).message || '请检查网络、数据库表和权限策略。'));
  } finally {
    updateMeta({ cloudChoiceBusy: false });
  }
}

export function authNetworkHelp(action: string, error: unknown): string {
  const raw = String((error as { message?: string })?.message || error || '');
  if (/invalid login credentials|invalid credentials/i.test(raw)) {
    return '登录失败：Supabase 返回“Invalid login credentials”（账号凭据无效）。这不一定表示你记错密码：常见原因包括该邮箱尚未在当前 Supabase 项目注册、邮箱验证尚未完成、电脑使用的站点连接到了不同的 Supabase 项目，或浏览器保存了旧页面配置。请先确认邮箱验证邮件已完成，再在账号管理后台 Auth → Users 核对该邮箱是否存在；不要重新创建数据库或更换 supabase-config.js。若邮箱确实存在且已验证，使用“忘记密码/重设密码”恢复后再试。';
  }
  if (/email not confirmed/i.test(raw)) return '登录失败：这个邮箱还没有完成验证。请打开 Supabase 发来的验证邮件，点击验证链接，再回到阅屿登录。';
  if (/user not found/i.test(raw)) return '登录失败：当前 Supabase 项目没有找到这个邮箱。请检查电脑打开的是否为正确的阅屿网址，以及该账号是否注册在当前项目中。';
  if (/failed to fetch|networkerror|load failed|fetch failed|timeout|aborted|网络/i.test(raw)) {
    return action + '请求没有收到 Supabase 的正常响应（网络连接失败）。这通常不是密码错误。请先点击“检查云端连接”；如果检查失败，请让朋友切换 Wi-Fi/手机流量、关闭广告拦截或隐私过滤后重试，并确认浏览器没有拦截 Supabase 域名。若检查成功但登录仍失败，请把错误详情发给我。';
  }
  return action + '失败：' + (raw || '未知错误');
}

export async function checkCloudConnection(): Promise<void> {
  if (!cloudConfigured()) { setCloudStatus('尚未配置 Supabase', '没有检测到有效的项目 URL 或 anon/publishable key。请保留现有 supabase-config.js。'); return; }
  const w = window as unknown as { supabase?: { createClient: unknown }; READ_ISLE_SUPABASE_URL: string; READ_ISLE_SUPABASE_ANON_KEY: string };
  if (!w.supabase?.createClient) { setCloudStatus('登录组件未加载', 'Supabase 客户端脚本加载失败。请刷新页面或稍后重试；这与账号密码无关。'); return; }
  setCloudStatus('正在检查云端连接', '正在尝试连接 Supabase 认证服务，请稍候…');
  const base = String(w.READ_ISLE_SUPABASE_URL).trim().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(base + '/auth/v1/health', { method: 'GET', headers: { apikey: w.READ_ISLE_SUPABASE_ANON_KEY }, cache: 'no-store', signal: controller.signal });
    if (response.ok) setCloudStatus('认证服务连接正常', 'Supabase Auth 已响应（HTTP ' + response.status + '）。如果注册/登录仍失败，请检查邮箱格式、账号验证状态，并将登录时的具体错误告诉我。');
    else setCloudStatus('认证服务有响应，但返回异常状态', '检测结果 HTTP ' + response.status + '。请稍后重试；若持续出现，请检查 Supabase 项目状态与 Auth 配置。');
  } catch (e) {
    const timed = (e as Error)?.name === 'AbortError';
    setCloudStatus('暂时无法连接认证服务', timed ? '连接超过 10 秒仍无响应。请切换 Wi-Fi/手机流量后重试。' : '浏览器无法访问 Supabase Auth。可能是当前网络/DNS/代理/隐私过滤阻断了请求；这通常不是密码错误。请切换 Wi-Fi 与手机流量分别测试。');
  } finally {
    clearTimeout(timer);
  }
}

export function bindAccount(): void {
  $('accountBtn').onclick = () => {
    $('accountModal').classList.add('open');
    if (!cloudConfigured()) setCloudStatus('尚未配置 Supabase', '请先按 README 设置项目 URL、anon key 和数据库表。');
  };
  $('checkCloudBtn').onclick = () => { void checkCloudConnection(); };
  $('syncNowBtn').onclick = () => { void syncNowSafely(); };

  $('signUpBtn').onclick = async () => {
    if (!client) {
      const msg = !cloudConfigured() ? '未读取到 Supabase 配置。请确认仓库根目录保留原有 supabase-config.js。' : 'Supabase 客户端没有加载成功。请切换网络后刷新页面，再点击“检查云端连接”。';
      setCloudStatus('暂时无法开始登录', msg + ' 本机书架数据仍保留。');
      alert(msg);
      return;
    }
    const email = ($('accountEmail') as HTMLInputElement).value.trim().toLowerCase();
    const password = ($('accountPassword') as HTMLInputElement).value;
    if (!email || password.length < 6) { alert('请输入有效邮箱和至少 6 位密码。'); return; }
    setCloudStatus('正在注册', '正在连接 Supabase，请不要重复点击…');
    try {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) {
        const help = authNetworkHelp('注册', error);
        setCloudStatus('注册失败', help);
        alert(help);
        return;
      }
      if (data.session) {
        updateMeta({ cloudUser: data.user });
        updateAccountUI();
        setCloudStatus('注册成功', '账号已建立，正在准备云端同步…');
      } else {
        setCloudStatus('注册请求已提交', '请检查邮箱并点击 Supabase 发送的验证链接，再返回此页面登录。若刚才出现网络错误，请先检查 Supabase Auth 的 Users 列表，避免重复注册。');
      }
    } catch (e) {
      const help = authNetworkHelp('注册', e);
      setCloudStatus('注册请求未能确认', help + ' 如果请求发出后网络中断，账号可能已在服务端创建；请先检查邮箱或 Supabase Auth → Users，再决定是否重试。');
      alert('注册结果暂时无法确认。' + help + '\n\n为避免重复注册，请先检查邮箱或账号列表。');
    }
  };

  $('signInBtn').onclick = async () => {
    if (!client) {
      const msg = !cloudConfigured() ? '未读取到 Supabase 配置。请确认仓库根目录保留原有 supabase-config.js。' : 'Supabase 客户端没有加载成功。请切换网络后刷新页面，再点击“检查云端连接”。';
      setCloudStatus('暂时无法开始登录', msg + ' 本机书架数据仍保留。');
      alert(msg);
      return;
    }
    const email = ($('accountEmail') as HTMLInputElement).value.trim().toLowerCase();
    const password = ($('accountPassword') as HTMLInputElement).value;
    if (!email || !password) { alert('请输入邮箱和密码。'); return; }
    setCloudStatus('正在登录', '正在连接 Supabase 认证服务…');
    try {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) {
        const help = authNetworkHelp('登录', error);
        setCloudStatus('登录失败', help);
        alert(help);
        return;
      }
      setCloudStatus('登录成功', '正在检查本机与云端数据…');
    } catch (e) {
      const help = authNetworkHelp('登录', e);
      setCloudStatus('登录连接失败', help);
      alert(help);
    }
  };

  $('signOutBtn').onclick = async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) alert('退出失败：' + error.message);
    else {
      updateMeta({ cloudUser: null, cloudReady: false, sqlRanking: null, sqlRankingState: 'off' });
      updateAccountUI();
      void loadRankingFromSql();
      setCloudStatus('已退出登录', '本机数据仍保留在当前浏览器。');
    }
  };
}

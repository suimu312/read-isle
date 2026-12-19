// 阅屿 Read Isle · AI 智能识别（Supabase Edge Function）
// 作用：在服务端调用通义千问，把用户粘贴的零散文字抽取成结构化的书籍信息。
// 密钥只存在 Supabase 的 Secret 里，浏览器永远拿不到，也不会发给浏览器。
// 部署见 README「AI 智能识别」一节。

import { createClient } from 'npm:@supabase/supabase-js@2';

const TIER_ORDER = ['top0', '顶级', '还行吧', 'NPC', '拉'];
const TIER_ALIAS: Record<string, string> = { '夯': 'top0', '人上人': '还行吧', '顶级': '顶级', '神作': 'top0', '佳作': '还行吧' };
const MAX_TEXT_LENGTH = 12000;

const SYSTEM_PROMPT = `你是阅读记录整理助手。用户会粘贴一些关于读过的小说的零散文字（朋友圈记录、笔记、评价等，可能有错别字、缩写、表情符号）。
请从中识别出每一本书，并且只输出一个 JSON 对象，不要输出任何解释。
格式：{"books":[{"title":"书名","author":"作者，未知则为空字符串","protagonists":"主角，多人用顿号分隔，未知则为空字符串","type":"题材类型，未知则为空字符串","words":"字数，整数，未知为0","chapterCount":"章节数，整数，未知为0","ratingGroup":"评价等级，只能是 top0、顶级、还行吧、NPC、拉 之一，文字中没有评价则为空字符串","startDate":"开始阅读日期 YYYY-MM-DD，未知则为空字符串","finishDate":"读完日期 YYYY-MM-DD，未知则为空字符串","finishTime":"读完时间 HH:MM，未知则为空字符串","notes":"原文中对这本书的感想或评价，保留原话，没有则为空字符串"}]}
规则：
1. 不要编造文字中没有出现的信息；不确定的字段留空。
2. 同一本书只输出一次。
3. 文字中出现的"夯""神作"等评价，按含义对应到上面的五个等级："夯""神作"对应 top0，"人上人""佳作"对应 还行吧。
4. 日期一律输出 YYYY-MM-DD 四位年份格式；原文没有年份时，"4月5日"按 2026 年处理。`;

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
    );
    // 必须是已登录用户：函数以调用者身份运行，不能用服务端高权限代替用户。
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return reply({ error: '请先登录后再使用 AI 智能识别。' }, 401);

    const apiKey = Deno.env.get('DASHSCOPE_API_KEY');
    if (!apiKey) return reply({ error: '服务端尚未配置 DASHSCOPE_API_KEY，请按项目说明设置。' }, 500);

    const { text } = await req.json().catch(() => ({ text: '' }));
    if (typeof text !== 'string' || text.trim().length < 4) return reply({ error: '没有可识别的文字。' }, 400);
    if (text.length > MAX_TEXT_LENGTH) return reply({ error: `文字过长，请分批粘贴（每批不超过 ${MAX_TEXT_LENGTH} 个字符）。` }, 413);

    const model = Deno.env.get('DASHSCOPE_MODEL') || 'qwen-flash';
    const upstream = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: 4000,
      }),
    });
    if (!upstream.ok) {
      return reply({ error: `模型服务暂时不可用（上游返回 ${upstream.status}），请稍后重试。` }, 502);
    }

    const payload = await upstream.json();
    const content: string = payload?.choices?.[0]?.message?.content ?? '';
    const parsed = parseJson(content);
    if (!parsed || !Array.isArray(parsed.books)) return reply({ error: 'AI 返回的内容无法识别，请重试或使用“解析并预览”。' }, 502);

    const books = parsed.books.map(sanitize).filter(b => b.title);
    return reply({ books, model, usedTokens: payload?.usage?.total_tokens ?? null });
  } catch (error) {
    console.error(error);
    return reply({ error: 'AI 智能识别失败，请稍后重试。' }, 500);
  }
});

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

function parseJson(content: string): unknown {
  try { return JSON.parse(content); } catch { /* 去掉可能的代码块标记后再试一次 */ }
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(trimmed); } catch { return null; }
}

// 模型输出不可信：逐字段裁剪、校验，非法值一律丢弃，不原样交给前端。
function sanitize(raw: unknown): Record<string, unknown> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  const int = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
  const date = (v: unknown) => {
    const s = str(v, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return '';
    const d = new Date(`${s}T00:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : '';
  };
  const time = (v: unknown) => { const s = str(v, 5); return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : ''; };
  const tierRaw = str(b.ratingGroup, 20);
  const tier = TIER_ALIAS[tierRaw] ?? tierRaw;
  const finishDate = date(b.finishDate);
  return {
    title: str(b.title, 120),
    author: str(b.author, 60),
    protagonists: str(b.protagonists, 200),
    type: str(b.type, 60),
    words: int(b.words),
    chapterCount: int(b.chapterCount),
    ratingGroup: TIER_ORDER.includes(tier) ? tier : '',
    startDate: finishDate && date(b.startDate) > finishDate ? '' : date(b.startDate),
    finishDate,
    finishTime: time(b.finishTime),
    notes: str(b.notes, 2000),
  };
}

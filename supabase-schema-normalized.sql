-- 阅屿 Read Isle · 数据库规范化方案（v48）
-- 使用方式：Supabase Dashboard -> SQL Editor -> New query，整段粘贴运行。
--
-- 设计原则（渐进迁移，不推翻现有 reading_data）：
-- 1. reading_data (JSONB 单表) 保留为兼容快照，旧客户端与 JSON 备份继续可用。
-- 2. reading_books / reading_appearance 是规范化主表：字段级 CHECK 约束、索引、RLS 隔离。
-- 3. 书籍 id 用 text 而非 uuid：前端离线生成的短 ID（如 bmi8x...）不能改成 uuid，
--    否则跨设备同步会断链；复合主键 (user_id, id) 同时提供租户隔离与幂等 upsert。
-- 4. rev + deleted_at：逻辑修订号（Lamport 时钟思想）裁决冲突，软删除墓碑阻止跨设备复活。
--    不设 updated_at 触发器覆盖：客户端已保证 updatedAt 单调，避免设备时钟偏差污染数据。
-- 5. 前端采用「写时双写、读时双检」：本脚本未运行时自动降级到 reading_data，不影响线上。

-- ============================================================================
-- 1. 规范化书籍表：一行一本书，取代 JSONB 数组
-- ============================================================================
create table if not exists public.reading_books (
  user_id          uuid        not null references auth.users(id) on delete cascade,
  id               text        not null check (char_length(id) between 1 and 64),
  title            text        not null check (char_length(trim(title)) between 1 and 300),
  short_name       text,
  author           text,
  protagonists     jsonb       not null default '[]'::jsonb,
  type             text,
  words            integer     check (words is null or words >= 0),
  chapter_count    integer     check (chapter_count is null or chapter_count >= 0),
  rating_group     text        check (rating_group is null or rating_group in ('top0', '顶级', '还行吧', 'NPC', '拉')),
  rank_order       integer,
  relationship_tags text,
  status           text        not null default '已完结' check (char_length(status) between 1 and 32),
  cover_color      text,
  calendar_color   text,
  start_date       date,
  finish_date      date,
  finish_time      text,
  date_source      text,
  source           text,
  quote            text,
  notes            text,
  cover            text,
  cover_ref        text,
  source_file      text,
  created_at       timestamptz,
  updated_at       timestamptz not null default now(),
  rev              integer     not null default 1 check (rev >= 1),
  deleted_at       timestamptz,
  primary key (user_id, id)
);

-- 同步与列表查询主要按 user_id + updated_at / 墓碑过滤，建立复合索引避免全表扫描。
create index if not exists reading_books_user_updated_idx
  on public.reading_books (user_id, updated_at desc);
create index if not exists reading_books_user_deleted_idx
  on public.reading_books (user_id, deleted_at) where deleted_at is null;
create index if not exists reading_books_user_rating_idx
  on public.reading_books (user_id, rating_group, rank_order) where deleted_at is null;

comment on table public.reading_books is
  '阅屿规范化书架：每行一本书，rev 为逻辑修订号，deleted_at 为软删除墓碑；与 reading_data.books 双写过渡。';

-- ============================================================================
-- 2. 外观独立表：解决「改主题也 upsert 整本书架」的写放大
-- ============================================================================
create table if not exists public.reading_appearance (
  user_id    uuid        primary key references auth.users(id) on delete cascade,
  theme      text,
  paper      text,
  opacity    integer     not null default 94 check (opacity between 0 and 100),
  wallpaper  text,
  mode       text        not null default 'light' check (mode in ('light', 'dark', 'auto')),
  style      text        not null default 'paper' check (style in ('paper', 'glass', 'studio')),
  blur       integer     not null default 8 check (blur between 0 and 40),
  g1         text,
  g2         text,
  updated_at timestamptz not null default now()
);

comment on table public.reading_appearance is '阅屿外观设置：与书架分离，避免修改主题时重写全部书籍。';

-- ============================================================================
-- 3. 行级安全（RLS）：四条策略均限定 auth.uid() = user_id
-- ============================================================================
alter table public.reading_books enable row level security;
alter table public.reading_appearance enable row level security;

drop policy if exists "Users can read their own books" on public.reading_books;
create policy "Users can read their own books"
  on public.reading_books for select to authenticated
  using (auth.uid() = user_id);
drop policy if exists "Users can insert their own books" on public.reading_books;
create policy "Users can insert their own books"
  on public.reading_books for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "Users can update their own books" on public.reading_books;
create policy "Users can update their own books"
  on public.reading_books for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own books" on public.reading_books;
create policy "Users can delete their own books"
  on public.reading_books for delete to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can read their own appearance" on public.reading_appearance;
create policy "Users can read their own appearance"
  on public.reading_appearance for select to authenticated
  using (auth.uid() = user_id);
drop policy if exists "Users can insert their own appearance" on public.reading_appearance;
create policy "Users can insert their own appearance"
  on public.reading_appearance for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "Users can update their own appearance" on public.reading_appearance;
create policy "Users can update their own appearance"
  on public.reading_appearance for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete their own appearance" on public.reading_appearance;
create policy "Users can delete their own appearance"
  on public.reading_appearance for delete to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.reading_books, public.reading_appearance to authenticated;

-- ============================================================================
-- 4. 排行榜规范化视图：与旧 reading_ranking 列兼容，前端可无缝切换
--    security_invoker = true 让视图以调用者权限执行，RLS 继续生效。
-- ============================================================================
create or replace view public.reading_ranking_v2
with (security_invoker = true) as
select
  b.user_id,
  b.id                              as book_id,
  b.title,
  b.author,
  b.rating_group,
  b.rank_order,
  case b.rating_group
    when 'top0'   then 1
    when '顶级'   then 2
    when '还行吧' then 3
    when 'NPC'    then 4
    when '拉'     then 5
    else 9
  end                               as tier_level,
  row_number() over (
    partition by b.user_id, b.rating_group
    order by b.rank_order nulls last, b.created_at nulls last, b.id
  )                                 as rank_no
from public.reading_books b
where b.deleted_at is null
  and coalesce(b.rating_group, '') <> '';

comment on view public.reading_ranking_v2 is '阅屿规范化排行榜：基于 reading_books 行计算评级内名次，只读。';

-- ============================================================================
-- 5. 一次性幂等迁移：把 reading_data.books (jsonb) 展开到 reading_books
--    仅由数据库管理员在 SQL Editor 执行；不开放给浏览器客户端调用。
-- ============================================================================
create or replace function public.migrate_reading_data_to_normalized()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.reading_books (
    user_id, id, title, short_name, author, protagonists, type, words, chapter_count,
    rating_group, rank_order, relationship_tags, status, cover_color, calendar_color,
    start_date, finish_date, finish_time, date_source, source, quote, notes,
    cover, cover_ref, source_file, created_at, updated_at, rev, deleted_at
  )
  select
    r.user_id,
    b.value->>'id',
    coalesce(nullif(btrim(b.value->>'title'), ''), '未命名书籍'),
    nullif(b.value->>'shortName', ''),
    nullif(b.value->>'author', ''),
    case jsonb_typeof(b.value->'protagonists')
      when 'array' then coalesce(b.value->'protagonists', '[]'::jsonb)
      when 'string' then jsonb_build_array(b.value->'protagonists')
      else '[]'::jsonb
    end,
    nullif(b.value->>'type', ''),
    case when b.value->>'words' ~ '^[0-9]+$' then (b.value->>'words')::integer else null end,
    case when b.value->>'chapterCount' ~ '^[0-9]+$' then (b.value->>'chapterCount')::integer else null end,
    case coalesce(b.value->>'ratingGroup', '')
      when '夯' then 'top0'
      when '人上人' then '还行吧'
      when 'top0' then 'top0'
      when '顶级' then '顶级'
      when '还行吧' then '还行吧'
      when 'NPC' then 'NPC'
      when '拉' then '拉'
      else null
    end,
    case when b.value->>'rankOrder' ~ '^-?[0-9]+$' then (b.value->>'rankOrder')::integer else null end,
    nullif(b.value->>'relationshipTags', ''),
    coalesce(nullif(b.value->>'status', ''), '已完结'),
    nullif(b.value->>'coverColor', ''),
    nullif(b.value->>'calendarColor', ''),
    case when b.value->>'startDate' ~ '^\d{4}-\d{2}-\d{2}$' then (b.value->>'startDate')::date else null end,
    case when b.value->>'finishDate' ~ '^\d{4}-\d{2}-\d{2}$' then (b.value->>'finishDate')::date else null end,
    nullif(b.value->>'finishTime', ''),
    nullif(b.value->>'dateSource', ''),
    nullif(b.value->>'source', ''),
    nullif(b.value->>'quote', ''),
    nullif(b.value->>'notes', ''),
    nullif(b.value->>'cover', ''),
    nullif(b.value->>'coverRef', ''),
    nullif(b.value->>'sourceFile', ''),
    case when b.value->>'createdAt' ~ '^\d{4}-\d{2}-\d{2}T' then (b.value->>'createdAt')::timestamptz else null end,
    case when b.value->>'updatedAt' ~ '^\d{4}-\d{2}-\d{2}T' then (b.value->>'updatedAt')::timestamptz else now() end,
    case when b.value->>'rev' ~ '^[0-9]+$' then greatest(1, (b.value->>'rev')::integer) else 1 end,
    case when b.value->>'deletedAt' ~ '^\d{4}-\d{2}-\d{2}T' then (b.value->>'deletedAt')::timestamptz else null end
  from public.reading_data r
  cross join lateral jsonb_array_elements(coalesce(r.books, '[]'::jsonb)) as b(value)
  where nullif(btrim(b.value->>'id'), '') is not null
  on conflict (user_id, id) do update set
    title             = excluded.title,
    short_name        = excluded.short_name,
    author            = excluded.author,
    protagonists      = excluded.protagonists,
    type              = excluded.type,
    words             = excluded.words,
    chapter_count     = excluded.chapter_count,
    rating_group      = excluded.rating_group,
    rank_order        = excluded.rank_order,
    relationship_tags = excluded.relationship_tags,
    status            = excluded.status,
    cover_color       = excluded.cover_color,
    calendar_color    = excluded.calendar_color,
    start_date        = excluded.start_date,
    finish_date       = excluded.finish_date,
    finish_time       = excluded.finish_time,
    date_source       = excluded.date_source,
    source            = excluded.source,
    quote             = excluded.quote,
    notes             = excluded.notes,
    cover             = excluded.cover,
    cover_ref         = excluded.cover_ref,
    source_file       = excluded.source_file,
    created_at        = excluded.created_at,
    updated_at        = excluded.updated_at,
    rev               = excluded.rev,
    deleted_at        = excluded.deleted_at
  where excluded.rev >= public.reading_books.rev;

  insert into public.reading_appearance (
    user_id, theme, paper, opacity, wallpaper, mode, style, blur, g1, g2, updated_at
  )
  select
    r.user_id,
    nullif(r.appearance->>'theme', ''),
    nullif(r.appearance->>'paper', ''),
    least(100, greatest(0, case when r.appearance->>'opacity' ~ '^[0-9]+$' then (r.appearance->>'opacity')::integer else 94 end)),
    nullif(r.appearance->>'wallpaper', ''),
    case r.appearance->>'mode' when 'dark' then 'dark' when 'auto' then 'auto' else 'light' end,
    case r.appearance->>'style' when 'glass' then 'glass' when 'studio' then 'studio' else 'paper' end,
    least(40, greatest(0, case when r.appearance->>'blur' ~ '^[0-9]+$' then (r.appearance->>'blur')::integer else 8 end)),
    nullif(r.appearance->>'g1', ''),
    nullif(r.appearance->>'g2', ''),
    coalesce(r.updated_at, now())
  from public.reading_data r
  on conflict (user_id) do nothing;
end;
$$;

-- 迁移函数只允许在 SQL Editor 以数据库所有者身份执行，浏览器角色无权调用。
revoke all on function public.migrate_reading_data_to_normalized() from public, anon, authenticated;

-- 运行迁移并自检：SELECT count(*) FROM public.reading_books;
select public.migrate_reading_data_to_normalized();

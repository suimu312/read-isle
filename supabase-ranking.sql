-- 阅屿 Read Isle · 排行榜 SQL 视图
-- 使用方法：Supabase Dashboard -> SQL Editor -> New query，整段粘贴运行。
-- 作用：把 reading_data.books (jsonb 数组) 展开成一行一本书，并用窗口函数算出各评级内的名次。
-- 该视图只读：拖拽排序仍写回 books jsonb，不通过视图写入。

create or replace view public.reading_ranking
with (security_invoker = true) as
select
  r.user_id,
  b.value->>'id'           as book_id,
  b.value->>'title'        as title,
  b.value->>'author'       as author,
  b.value->>'ratingGroup'  as rating_group,
  (b.value->>'rankOrder')::int as rank_order,
  case b.value->>'ratingGroup'
    when 'top0'   then 1
    when '顶级'   then 2
    when '还行吧' then 3
    when 'NPC'    then 4
    when '拉'     then 5
    else 9
  end                      as tier_level,
  row_number() over (
    partition by r.user_id, b.value->>'ratingGroup'
    order by (b.value->>'rankOrder')::int nulls last, b.value->>'createdAt'
  )                       as rank_no
from public.reading_data r
cross join lateral jsonb_array_elements(r.books) as b(value)
where coalesce(b.value->>'ratingGroup', '') <> '';

comment on view public.reading_ranking is '阅屿排行榜：按用户、按评级展开的书架行，rank_no 为评级内名次。只读。';

-- security_invoker = true 很重要：视图以调用者权限执行，行级安全(RLS)策略继续生效，
-- 每个登录用户只能看到自己的书。如果省略，视图会以创建者权限执行，可能泄露其他用户的数据。

-- 排行榜查询示例（前端可直接用 Supabase 客户端查询，无需自己排序）：
-- select * from reading_ranking where rating_group = 'top0' order by rank_no;
--
-- 各评级书籍数量：
-- select rating_group, count(*) from reading_ranking group by rating_group order by min(tier_level);
--
-- 2026 年读完、且评级不低于“还行吧”的书，按评级和名次：
-- select title, rating_group, rank_no
-- from reading_ranking
-- where tier_level <= 3 and (book_id in (
--   select value->>'id' from reading_data, jsonb_array_elements(books)
--   where user_id = auth.uid() and value->>'finishDate' like '2026%'
-- )) order by tier_level, rank_no;

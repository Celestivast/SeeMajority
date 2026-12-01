-- ============================================================
-- 安全加固：收紧匿名写入权限
-- 在 Supabase SQL Editor 中执行本文件（可重复执行）
-- 已在线上库执行并验证通过
-- ============================================================

-- 背景：
-- 原策略 `with check (true)` 意味着只要拿到前端公开的 anon key，
-- 任何人都可以直接往 responses / answers 插入任意数据，包括：
--   1. 越界选项索引（999 / -5），污染统计分布
--   2. 伪造 created_at，伪造历史数据
--   3. 无限刷量，制造虚假共识
-- 由于 anon 没有 SELECT / DELETE 权限，脏数据一旦写入就无法通过公开接口清除。

-- ---------- 1. responses：禁止伪造时间 ----------
drop policy if exists "public insert responses" on public.responses;

create policy "public insert responses" on public.responses
  for insert to anon, authenticated
  with check (
    created_at between now() - interval '5 minutes' and now() + interval '5 minutes'
  );

-- ---------- 2. answers：选项索引必须是该题真实存在的选项 ----------
drop policy if exists "public insert answers" on public.answers;

create policy "public insert answers" on public.answers
  for insert to anon, authenticated
  with check (
    exists (
      select 1 from public.question_options o
      where o.question_id = answers.question_id
        and o.sort_order = answers.first_option_index
    )
    and exists (
      select 1 from public.question_options o
      where o.question_id = answers.question_id
        and o.sort_order = answers.second_option_index
    )
  );

-- ---------- 3. 每个 response 最多 50 条答案 ----------
create or replace function public.limit_answers_per_response()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.answers where response_id = new.response_id) >= 50 then
    raise exception 'too many answers for one response';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_limit_answers on public.answers;
create trigger trg_limit_answers
  before insert on public.answers
  for each row execute function public.limit_answers_per_response();

-- ---------- 4. 统计函数：只统计合法选项 ----------
-- 与 question_options 内连接，历史遗留的越界索引不会被计入。
create or replace function public.get_question_counts(target_question_id uuid)
returns table(option_index int, total bigint)
language sql
security definer
set search_path = public
as $$
  select a.second_option_index, count(*)
  from public.answers a
  join public.question_options o
    on o.question_id = a.question_id
   and o.sort_order = a.second_option_index
  where a.question_id = target_question_id
  group by a.second_option_index
  order by a.second_option_index
$$;

-- ---------- 5. 清理历史脏数据（按需手动执行） ----------
-- delete from public.answers
-- where first_option_index not between 0 and 3
--    or second_option_index not between 0 and 3;
--
-- delete from public.responses r
-- where not exists (select 1 from public.answers a where a.response_id = r.id);

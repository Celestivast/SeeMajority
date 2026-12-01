create extension if not exists pgcrypto;
create table public.questions (id uuid primary key default gen_random_uuid(), text text not null, sort_order int not null default 0, is_active boolean not null default true, created_at timestamptz not null default now());
create table public.question_options (id uuid primary key default gen_random_uuid(), question_id uuid references public.questions(id) on delete cascade not null, label text not null, sort_order int not null default 0);
create table public.responses (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now());
create table public.answers (id uuid primary key default gen_random_uuid(), response_id uuid references public.responses(id) on delete cascade not null, question_id uuid references public.questions(id) on delete cascade not null, first_option_index int not null, second_option_index int not null, created_at timestamptz not null default now());
alter table public.questions enable row level security; alter table public.question_options enable row level security; alter table public.responses enable row level security; alter table public.answers enable row level security;
create policy "public read active questions" on public.questions for select to anon, authenticated using (is_active=true); create policy "public read options" on public.question_options for select to anon, authenticated using (true);

-- 匿名写入做了两项校验（详见 supabase_hardening.sql）：
--   responses 禁止伪造 created_at
--   answers  的选项索引必须是该题真实存在的选项，防止越界值污染统计
create policy "public insert responses" on public.responses for insert to anon, authenticated with check (created_at between now() - interval '5 minutes' and now() + interval '5 minutes');
create policy "public insert answers" on public.answers for insert to anon, authenticated with check (
  exists (select 1 from public.question_options o where o.question_id = answers.question_id and o.sort_order = answers.first_option_index)
  and exists (select 1 from public.question_options o where o.question_id = answers.question_id and o.sort_order = answers.second_option_index)
);
create policy "admins manage questions" on public.questions for all to authenticated using (true) with check (true); create policy "admins manage options" on public.question_options for all to authenticated using (true) with check (true); create policy "admins read responses" on public.responses for select to authenticated using (true); create policy "admins read answers" on public.answers for select to authenticated using (true);
-- 统计口径：按参与者的第二次（改后）选择统计，反映最终共识，避免用第一次选择干扰判断
-- 与 question_options 内连接，越界的脏索引不会被计入统计
create or replace function public.get_question_counts(target_question_id uuid) returns table(option_index int,total bigint) language sql security definer set search_path = public as $$ select a.second_option_index,count(*) from public.answers a join public.question_options o on o.question_id=a.question_id and o.sort_order=a.second_option_index where a.question_id=target_question_id group by a.second_option_index order by a.second_option_index $$;

-- 每个 response 最多 50 条答案，防止单次请求塞入海量记录
create or replace function public.limit_answers_per_response() returns trigger language plpgsql security definer set search_path = public as $$ begin if (select count(*) from public.answers where response_id=new.response_id)>=50 then raise exception 'too many answers for one response'; end if; return new; end; $$;
create trigger trg_limit_answers before insert on public.answers for each row execute function public.limit_answers_per_response();
create or replace view public.answer_comparison as select a.response_id,a.question_id,a.first_option_index,a.second_option_index,(a.first_option_index<>a.second_option_index) as changed,a.created_at,coalesce(o1.label,'选项 '||a.first_option_index) as first_option,coalesce(o2.label,'选项 '||a.second_option_index) as second_option from public.answers a left join public.question_options o1 on o1.question_id=a.question_id and o1.sort_order=a.first_option_index left join public.question_options o2 on o2.question_id=a.question_id and o2.sort_order=a.second_option_index;

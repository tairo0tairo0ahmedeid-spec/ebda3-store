-- =====================================================================
-- إحصائيات الزوار: كام واحد دخل، اختار كتب، وحجز
-- يتشغل بعد schema.sql. آمن لو اتشغل أكتر من مرة، ومابيمسحش حاجة.
-- الخصوصية: رقم عشوائي للمتصفح بس. مفيش اسم ولا تليفون ولا IP.
-- =====================================================================
create table if not exists public.site_visits (
  day       date not null,
  visitor   uuid not null,
  first_at  timestamptz not null default now(),
  views     integer not null default 0,
  form      boolean not null default false,   -- فتح بيانات الحجز
  ordered   boolean not null default false,
  source    text not null default 'direct' check (source in ('direct', 'facebook', 'instagram', 'whatsapp', 'tiktok', 'google', 'other')),
  mobile    boolean not null default true,
  primary key (day, visitor)
);
create table if not exists public.site_visit_books (
  day     date not null,
  visitor uuid not null,
  book_id uuid not null references public.books (id) on delete cascade,
  primary key (day, visitor, book_id)
);
create index if not exists site_visit_books_book_idx on public.site_visit_books (book_id);

alter table public.site_visits      enable row level security;
alter table public.site_visit_books enable row level security;
revoke all on public.site_visits, public.site_visit_books from anon, authenticated;
grant select on public.site_visits, public.site_visit_books to authenticated;
drop policy if exists "admin read site_visits" on public.site_visits;
create policy "admin read site_visits" on public.site_visits for select to authenticated using (true);
drop policy if exists "admin read site_visit_books" on public.site_visit_books;
create policy "admin read site_visit_books" on public.site_visit_books for select to authenticated using (true);

-- التسجيل: الزائر مايقدرش يكتب في الجداول، بينادي الدالة دي بس
create or replace function public.track(p_visitor uuid, p_event text, p_book uuid default null, p_source text default 'direct', p_mobile boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_day date := (now() at time zone 'Africa/Cairo')::date;
begin
  if p_visitor is null or p_event is null or p_event not in ('view', 'add', 'form', 'order') then return; end if;
  if not exists (select 1 from site_visits where day = v_day and visitor = p_visitor) then
    -- سقف يومي عشان محدش يملا قاعدة البيانات بزيارات وهمية
    if (select count(*) from site_visits where day = v_day) >= 20000 then return; end if;
    insert into site_visits (day, visitor, source, mobile)
    values (v_day, p_visitor,
            case when p_source in ('facebook', 'instagram', 'whatsapp', 'tiktok', 'google', 'other') then p_source else 'direct' end,
            coalesce(p_mobile, true))
    on conflict do nothing;
  end if;
  update site_visits
     set views   = least(views + (p_event = 'view')::int, 10000),
         form    = form or p_event in ('form', 'order'),
         ordered = ordered or p_event = 'order'
   where day = v_day and visitor = p_visitor;
  if p_event = 'add' and p_book is not null then
    insert into site_visit_books (day, visitor, book_id)
    select v_day, p_visitor, b.id from books b where b.id = p_book and b.is_active
    on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.track(uuid, text, uuid, text, boolean) from public;
grant execute on function public.track(uuid, text, uuid, text, boolean) to anon, authenticated;

-- التقرير (للإدارة بس). الزائر بيتعدّ مرة واحدة في الفترة كلها مهما دخل.
create or replace function public.site_stats(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_to   date := coalesce(p_to, (now() at time zone 'Africa/Cairo')::date);
  v_from date := coalesce(p_from, (select min(day) from site_visits), v_to);
  v_unit text := case when v_from = v_to then 'hour' when v_to - v_from > 62 then 'month' else 'day' end;
begin
  return (
    with v as (
      select *, date_trunc(v_unit, case when v_unit = 'hour' then first_at at time zone 'Africa/Cairo' else day::timestamp end) as slot
        from site_visits where day between v_from and v_to
    ), b as (select * from site_visit_books where day between v_from and v_to),
    per as (select visitor, count(distinct book_id) n from b group by visitor)
    select jsonb_build_object(
      'unit', v_unit, 'from', v_from, 'to', v_to,
      'visitors', (select count(distinct visitor) from v),
      'views',    (select coalesce(sum(views), 0) from v),
      'added',    (select count(*) from per),
      'form',     (select count(distinct visitor) from v where form),
      'ordered',  (select count(distinct visitor) from v where ordered),
      'mobile',   (select count(distinct visitor) from v where mobile),
      'series', (select coalesce(jsonb_agg(jsonb_build_object('t', to_char(s, 'YYYY-MM-DD"T"HH24:MI:SS'), 'n',
                   (select count(distinct visitor) from v where v.slot = s)) order by s), '[]')
                   from generate_series(date_trunc(v_unit, v_from::timestamp), v_to::timestamp + case when v_unit = 'hour' then interval '23 hours' else interval '0' end, ('1 ' || v_unit)::interval) s),
      'books', (select coalesce(jsonb_agg(x order by x.n desc, x.name), '[]') from (
                  select k.name, k.grade_id, count(distinct b.visitor) n from b join books k on k.id = b.book_id
                   group by k.id, k.name, k.grade_id order by 3 desc, 1 limit 200) x),
      'sizes', (select jsonb_build_array(count(*) filter (where n = 1), count(*) filter (where n between 2 and 3), count(*) filter (where n between 4 and 6), count(*) filter (where n >= 7)) from per),
      'sources', (select coalesce(jsonb_object_agg(source, n), '{}') from (select source, count(distinct visitor) n from v group by source) s)
    ));
end;
$$;
revoke all on function public.site_stats(date, date) from public, anon;
grant execute on function public.site_stats(date, date) to authenticated;

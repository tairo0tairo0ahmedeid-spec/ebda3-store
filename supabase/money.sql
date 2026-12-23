-- =====================================================================
-- متابعة الفلوس + "الأسعار نزلت" + ملخصات الشغل — للإدارة فقط
-- يتشغل بعد schema.sql و customers.sql و push.sql و stats.sql.
-- آمن لو اتشغل أكتر من مرة، ومابيغيّرش أي طلب موجود.
-- مواعيد الملخصات في ملف لوحده: digest-cron.sql
-- =====================================================================

-- ---------- 1) الدفعات ----------
create table if not exists public.order_payments (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders (id) on delete cascade,
  amount     integer not null check (amount between 1 and 1000000),
  method     text not null check (method in ('cash', 'instapay')),
  created_at timestamptz not null default now()
);
create index if not exists order_payments_order_idx on public.order_payments (order_id);
create index if not exists order_payments_created_idx on public.order_payments (created_at);
alter table public.order_payments enable row level security;
revoke all on public.order_payments from anon, authenticated;
grant select, insert, delete on public.order_payments to authenticated;
drop policy if exists "admin all order_payments" on public.order_payments;
create policy "admin all order_payments" on public.order_payments
  for all to authenticated using (true) with check (true);

-- paid بيتحسب لوحده من الدفعات، و due = الإجمالي - المدفوع
alter table public.orders add column if not exists paid integer not null default 0;
alter table public.orders add column if not exists due integer generated always as (total - paid) stored;
alter table public.orders add column if not exists price_msg_at timestamptz;   -- امتى اتبعتله "الأسعار نزلت"

create or replace function public.sync_order_paid()
returns trigger language plpgsql set search_path = public as $$
declare v_order uuid := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
begin
  update orders set paid = coalesce((select sum(amount) from order_payments where order_id = v_order), 0) where id = v_order;
  return null;
end;
$$;
revoke all on function public.sync_order_paid() from public, anon;
drop trigger if exists order_payments_sync on public.order_payments;
create trigger order_payments_sync after insert or delete on public.order_payments
  for each row execute function public.sync_order_paid();

create or replace function public.money_summary()
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'cash',       (select coalesce(sum(amount), 0) from order_payments where method = 'cash'),
    'instapay',   (select coalesce(sum(amount), 0) from order_payments where method = 'instapay'),
    'today',      (select coalesce(sum(amount), 0) from order_payments
                    where (created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date),
    'due',        (select coalesce(sum(due), 0) from orders where due > 0 and status <> 'cancelled'),
    'due_orders', (select count(*) from orders where due > 0 and status <> 'cancelled'),
    'refund',     (select coalesce(sum(paid), 0) from orders where status = 'cancelled'));
$$;
revoke all on function public.money_summary() from public, anon;
grant execute on function public.money_summary() to authenticated;

-- ---------- 2) الأسعار نزلت ----------
-- الطلبات المفتوحة اللي فيها كتب اتطلبت قبل ما سعرها ينزل (أو اتبعتلها السعر خلاص)
create or replace function public.price_waiting()
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
    select o.id, o.order_no, o.customer_name, o.phone, o.paid, o.created_at, o.price_msg_at,
           (select jsonb_agg(jsonb_build_object('book_name', i.book_name, 'grade_id', i.grade_id, 'qty', i.qty,
                     'price', case when i.unit_price > 0 then i.unit_price else coalesce(b.price, 0) end) order by i.grade_id, i.book_name)
              from order_items i left join books b on b.id = i.book_id where i.order_id = o.id) as items
      from orders o
     where o.status in ('new', 'contacted')
       and (o.price_msg_at is not null or exists (select 1 from order_items i where i.order_id = o.id and i.unit_price = 0))
  ) x;
$$;
revoke all on function public.price_waiting() from public, anon;
grant execute on function public.price_waiting() to authenticated;

-- يثبّت السعر الحالي على الكتب اللي كانت من غير سعر، ويرجّع الإجمالي
create or replace function public.price_order(p_order uuid)
returns integer language plpgsql security invoker set search_path = public as $$
declare v_total integer;
begin
  update order_items i set unit_price = b.price
    from books b, orders o
   where i.order_id = p_order and o.id = p_order and o.status in ('new', 'contacted')
     and b.id = i.book_id and i.unit_price = 0 and b.price > 0;
  if exists (select 1 from order_items where order_id = p_order and unit_price = 0) then
    raise exception 'not_priced';
  end if;
  update orders set total = (select coalesce(sum(unit_price * qty), 0) from order_items where order_id = p_order), price_msg_at = now()
   where id = p_order and status in ('new', 'contacted') returning total into v_total;
  if v_total is null then raise exception 'not_open'; end if;
  return v_total;
end;
$$;
revoke all on function public.price_order(uuid) from public, anon;
grant execute on function public.price_order(uuid) to authenticated;

-- ---------- 3) ملخص الشغل في فترة ----------
create or replace function public.business_summary(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with w as (select coalesce(p_from, '-infinity'::timestamptz) f, coalesce(p_to, 'infinity'::timestamptz) t),
  o as (select x.* from orders x, w where x.created_at >= w.f and x.created_at < w.t),
  i as (select oi.* from order_items oi join o on o.id = oi.order_id where o.status <> 'cancelled'),
  p as (select x.* from order_payments x, w where x.created_at >= w.f and x.created_at < w.t)
  select jsonb_build_object(
    'orders',    (select count(*) from o where status <> 'cancelled'),
    'cancelled', (select count(*) from o where status = 'cancelled'),
    'value',     (select coalesce(sum(total), 0) from o where status <> 'cancelled'),
    'books',     (select coalesce(sum(qty), 0) from i),
    'cash',      (select coalesce(sum(amount), 0) from p where method = 'cash'),
    'instapay',  (select coalesce(sum(amount), 0) from p where method = 'instapay'),
    'calls',     (select count(*) from customer_calls x, w where x.created_at >= w.f and x.created_at < w.t),
    'converted', (select count(*) from customers x, w where x.kind = 'customer' and x.converted_at >= w.f and x.converted_at < w.t),
    'visitors',  (select count(distinct visitor) from site_visits x, w where x.first_at >= w.f and x.first_at < w.t),
    'top',       (select coalesce(jsonb_agg(z order by z.n desc, z.name), '[]') from (
                    select book_name as name, grade_id, sum(qty) n from i group by 1, 2 order by 3 desc, 1 limit 5) z));
$$;
revoke all on function public.business_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.business_summary(timestamptz, timestamptz) to authenticated;

-- ---------- 4) إرسال الملخص كتنبيه ----------
insert into public.settings (key, value) values
  ('digest_daily', 'true'), ('digest_weekly', 'true'), ('digest_monthly', 'true')
on conflict (key) do nothing;

create or replace function public.ar_count(n bigint, one text, two text, few text, many text)
returns text language sql immutable as $$
  select case when n = 1 then one when n = 2 then two
              when n % 100 between 3 and 10 then to_char(n, 'FM999,999,999') || ' ' || few
              else to_char(n, 'FM999,999,990') || ' ' || many end;
$$;

create or replace function public.digest_text(p_kind text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_now  timestamp := now() at time zone 'Africa/Cairo';
  v_from timestamptz; v_to timestamptz := now(); v_prev timestamptz;
  s jsonb; b jsonb; m jsonb; lines text[] := '{}'; v_title text; v_n bigint; v_names text;
begin
  if p_kind = 'daily' then
    v_title := 'ملخص اليوم'; v_from := v_to - interval '24 hours'; v_prev := v_from - interval '24 hours';
  elsif p_kind = 'weekly' then
    v_title := 'ملخص الأسبوع'; v_from := v_to - interval '7 days'; v_prev := v_from - interval '7 days';
  elsif p_kind = 'monthly' then   -- الشهر اللي فات كامل
    v_title := 'ملخص شهر ' || extract(month from v_now - interval '1 month')::int;
    v_to   := date_trunc('month', v_now) at time zone 'Africa/Cairo';
    v_from := (date_trunc('month', v_now) - interval '1 month') at time zone 'Africa/Cairo';
    v_prev := (date_trunc('month', v_now) - interval '2 months') at time zone 'Africa/Cairo';
  else raise exception 'bad_kind';
  end if;
  s := business_summary(v_from, v_to); m := money_summary();

  if (s->>'orders')::int = 0 then lines := lines || 'مفيش طلبات جديدة'::text;
  else lines := lines || (ar_count((s->>'orders')::bigint, 'طلب واحد', 'طلبين', 'طلبات', 'طلب') || ' (' || ar_count((s->>'books')::bigint, 'كتاب واحد', 'كتابين', 'كتب', 'كتاب') || ')'
       || case when (s->>'value')::bigint > 0 then ' بـ ' || to_char((s->>'value')::bigint, 'FM999,999,999') || ' جنيه' else '' end);
  end if;
  if p_kind <> 'daily' then
    b := business_summary(v_prev, v_from);
    lines := lines || ((case p_kind when 'weekly' then 'الأسبوع اللي قبله: ' else 'الشهر اللي قبله: ' end) || ar_count((b->>'orders')::bigint, 'طلب واحد', 'طلبين', 'طلبات', 'طلب'));
  end if;
  v_n := (s->>'cash')::bigint + (s->>'instapay')::bigint;
  if v_n > 0 or (m->>'due')::bigint > 0 then
    lines := lines || ('اتحصّل ' || to_char(v_n, 'FM999,999,990') || ' · لسه عند الناس ' || to_char((m->>'due')::bigint, 'FM999,999,990') || ' جنيه');
  end if;
  if (s->>'visitors')::int > 0 then lines := lines || ('دخل الموقع ' || ar_count((s->>'visitors')::bigint, 'زائر واحد', 'زائرين', 'زوار', 'زائر')); end if;

  if p_kind = 'daily' then
    select count(*), string_agg(coalesce(nullif(name, ''), phone), '، ' order by next_call, name) filter (where rn <= 3) into v_n, v_names
      from (select name, phone, next_call, row_number() over (order by next_call, name) rn from customers
             where kind = 'lead' and next_call <= v_now::date + 1) c;
    if v_n > 0 then lines := lines || ('تكلم بكرة: ' || v_names || case when v_n > 3 then ' و' || (v_n - 3) || ' كمان' else '' end); end if;
  elsif p_kind = 'monthly' then lines := lines || 'نزّل نسخة احتياطية من الإعدادات'::text;
  end if;
  return jsonb_build_object('title', v_title, 'body', array_to_string(lines, E'\n'), 'tag', 'digest-' || p_kind,
    'tab', 'stats:' || case p_kind when 'daily' then 'today' when 'weekly' then 'week' else 'prev' end);
end;
$$;
revoke all on function public.digest_text(text) from public, anon, authenticated;

create or replace function public.send_digest(p_kind text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url     := 'https://vfmdcgniyjzlldbwayyr.supabase.co/functions/v1/order-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', (select value from push_config where key = 'hook')),
    body    := digest_text(p_kind) || '{"action":"notify"}'::jsonb);
end;
$$;
revoke all on function public.send_digest(text) from public, anon;
grant execute on function public.send_digest(text) to authenticated;   -- زرار "ابعته دلوقتي"

-- بتتنادى كل ساعة، وبتبعت في الميعاد بتوقيت القاهرة (صيفي وشتوي)
create or replace function public.run_digests()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_now timestamp := now() at time zone 'Africa/Cairo';
  h int := extract(hour from v_now);
  is_on jsonb := (select coalesce(jsonb_object_agg(key, value), '{}') from settings where key like 'digest_%');
begin
  if h = 21 and is_on->>'digest_daily' = 'true' then perform send_digest('daily'); end if;
  if h = 21 and extract(dow from v_now) = 5 and is_on->>'digest_weekly' = 'true' then perform send_digest('weekly'); end if;
  if h = 10 and extract(day from v_now) = 1 and is_on->>'digest_monthly' = 'true' then perform send_digest('monthly'); end if;
end;
$$;
revoke all on function public.run_digests() from public, anon, authenticated;

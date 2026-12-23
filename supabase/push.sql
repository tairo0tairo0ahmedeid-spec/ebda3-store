-- =====================================================================
-- تنبيهات الطلبات على الموبايل والكمبيوتر (Web Push) — للإدارة فقط
-- يتشغل بعد schema.sql، ومعاه الدالة supabase/functions/order-push
-- مفيش أي سر هنا: المفاتيح بتتولّد جوه قاعدة البيانات وبتفضل فيها.
-- =====================================================================
create extension if not exists pg_net;

-- الأجهزة اللي فعّلت التنبيهات
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (endpoint like 'https://%'),
  p256dh     text not null,
  auth       text not null,
  device     text not null default '',
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated, service_role;
drop policy if exists "admin all push_subscriptions" on public.push_subscriptions;
create policy "admin all push_subscriptions" on public.push_subscriptions
  for all to authenticated using (true) with check (true);

-- مفاتيح الإرسال: الدالة بس (service_role) تقدر تقراها. مفيش policy = ممنوع على الباقي
create table if not exists public.push_config (key text primary key, value text not null);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
grant select, insert on public.push_config to service_role;
-- الدالة بتقرا بيانات الطلب (قراءة بس) عشان تكتبها في التنبيه
grant select on public.orders, public.order_items to service_role;
insert into public.push_config values ('hook', gen_random_uuid()::text || gen_random_uuid()::text) on conflict (key) do nothing;

-- طلب جديد ← ننادي الدالة (بعد ما الطلب يتحفظ). أي مشكلة هنا عمرها ما توقف الطلب نفسه
create or replace function public.push_new_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url     := 'https://vfmdcgniyjzlldbwayyr.supabase.co/functions/v1/order-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', (select value from public.push_config where key = 'hook')),
    body    := jsonb_build_object('action', 'order', 'id', new.id)
  );
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function public.push_new_order() from public, anon, authenticated;

drop trigger if exists orders_push on public.orders;
create trigger orders_push after insert on public.orders
  for each row execute function public.push_new_order();

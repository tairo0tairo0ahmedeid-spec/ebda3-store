-- =====================================================================
-- العملاء والعملاء المحتملون (للإدارة فقط)
-- يتشغل بعد schema.sql من SQL Editor. آمن لو اتشغل أكتر من مرة، ومابيمسحش حاجة.
-- =====================================================================

create table if not exists public.customers (
  id           uuid primary key default gen_random_uuid(),
  name         text not null default '' check (length(name) <= 120),
  phone        text not null unique check (phone ~ '^01[0-9]{9}$'),
  kind         text not null default 'lead' check (kind in ('lead', 'customer')),
  outcome      text not null default 'new'
               check (outcome in ('new', 'yes', 'think', 'price', 'noans', 'no')),
  next_call    date,
  -- الأبناء: [{"name": "يوسف", "grade_id": "grade3"}, ...]
  children     jsonb not null default '[]'::jsonb check (jsonb_typeof(children) = 'array'),
  notes        text not null default '',
  converted_at timestamptz,
  converted_by text check (converted_by in ('order', 'manual')),
  created_at   timestamptz not null default now()
);
create index if not exists customers_kind_next_idx on public.customers (kind, next_call);
create index if not exists customers_children_idx  on public.customers using gin (children jsonb_path_ops);

create table if not exists public.customer_calls (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  outcome     text not null check (outcome in ('yes', 'think', 'price', 'noans', 'no')),
  created_at  timestamptz not null default now()
);
create index if not exists customer_calls_customer_idx on public.customer_calls (customer_id, created_at desc);

-- الحماية: الزائر مالوش أي صلاحية هنا، حتى القراءة
alter table public.customers      enable row level security;
alter table public.customer_calls enable row level security;
revoke all on public.customers, public.customer_calls from anon;
grant select, insert, update, delete on public.customers, public.customer_calls to authenticated;

drop policy if exists "admin all customers" on public.customers;
create policy "admin all customers" on public.customers
  for all to authenticated using (true) with check (true);

drop policy if exists "admin all customer_calls" on public.customer_calls;
create policy "admin all customer_calls" on public.customer_calls
  for all to authenticated using (true) with check (true);

-- تسجيل مكالمة: السجل + آخر نتيجة + الميعاد الجاي في خطوة واحدة
create or replace function public.log_call(p_customer uuid, p_outcome text, p_next date default null)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare v_id uuid;
begin
  insert into public.customer_calls (customer_id, outcome) values (p_customer, p_outcome) returning id into v_id;
  update public.customers set outcome = p_outcome, next_call = p_next where id = p_customer;
  return v_id;
end;
$$;
revoke all on function public.log_call(uuid, text, date) from public, anon;
grant execute on function public.log_call(uuid, text, date) to authenticated;

-- الطلب بقى "تم التسليم" ← صاحب الرقم بقى عميل.
-- ولو الحالة اترجعت (ضغطة غلط) ومفيش طلب تاني متسلّم ← يرجع محتمل.
create or replace function public.sync_customer_from_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'delivered' then
    insert into public.customers (name, phone, kind, converted_at, converted_by)
    values (left(new.customer_name, 120), new.phone, 'customer', now(), 'order')
    on conflict (phone) do update
      set kind         = 'customer',
          next_call    = null,
          name         = case when customers.name = '' then excluded.name else customers.name end,
          converted_at = coalesce(customers.converted_at, now()),
          converted_by = coalesce(customers.converted_by, 'order');
  elsif old.status = 'delivered' then
    update public.customers c
       set kind = 'lead', converted_at = null, converted_by = null
     where c.phone = new.phone
       and c.converted_by = 'order'
       and not exists (select 1 from public.orders o where o.phone = new.phone and o.status = 'delivered');
  end if;
  return null;
end;
$$;
revoke all on function public.sync_customer_from_order() from public, anon, authenticated;

drop trigger if exists orders_sync_customer on public.orders;
create trigger orders_sync_customer
  after update of status on public.orders
  for each row when (old.status is distinct from new.status)
  execute function public.sync_customer_from_order();

-- اللي استلموا طلبات قبل كده يتضافوا كعملاء
insert into public.customers (name, phone, kind, converted_at, converted_by)
select distinct on (phone) left(customer_name, 120), phone, 'customer', created_at, 'order'
  from public.orders
 where status = 'delivered' and phone ~ '^01[0-9]{9}$'
 order by phone, created_at desc
on conflict (phone) do nothing;

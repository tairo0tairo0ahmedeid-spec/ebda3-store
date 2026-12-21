-- =====================================================================
-- Ebda3 Store - Supabase schema
-- شغّله مرة واحدة في Supabase > SQL Editor > New query > Run
-- (آمن لو اتشغّل تاني: كل الأوامر بتتجاهل اللي موجود)
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1) الكتب والباكدجات
-- ---------------------------------------------------------------------
create table if not exists public.books (
  id          uuid primary key default gen_random_uuid(),
  grade_id    text not null,
  name        text not null check (length(trim(name)) > 0),
  price       integer check (price is null or price >= 0),   -- null = "قريباً"
  image_url   text,
  description text,
  kind        text not null default 'book' check (kind in ('book', 'package')),
  theme       text,                                           -- math | physics | bio | ...
  is_offer    boolean not null default false,                 -- شارة "عرض محدود"
  is_active   boolean not null default true,                  -- مخفي عن الزبائن لو false
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint books_grade_name_unique unique (grade_id, name)  -- ممنوع التكرار
);

create index if not exists books_grade_sort_idx on public.books (grade_id, sort_order);

-- ---------------------------------------------------------------------
-- 2) الطلبات
-- ---------------------------------------------------------------------
create table if not exists public.orders (
  id            uuid primary key default gen_random_uuid(),
  order_no      bigint generated always as identity,
  customer_name text not null,
  phone         text not null,
  status        text not null default 'new'
                check (status in ('new', 'contacted', 'delivered', 'cancelled')),
  total         integer not null default 0,
  admin_note    text,
  created_at    timestamptz not null default now()
);

create index if not exists orders_status_created_idx on public.orders (status, created_at desc);
create index if not exists orders_phone_created_idx  on public.orders (phone, created_at desc);

create table if not exists public.order_items (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders (id) on delete cascade,
  book_id    uuid references public.books (id) on delete set null,
  book_name  text not null,       -- نسخة ثابتة من الاسم وقت الطلب
  grade_id   text not null,
  unit_price integer not null,    -- نسخة ثابتة من السعر وقت الطلب
  qty        integer not null check (qty > 0)
);

create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_items_book_idx  on public.order_items (book_id);

-- ---------------------------------------------------------------------
-- 3) الإعدادات العامة للموقع
--    hero_title: الكلمة اللي بين نجمتين *كده* بيترسم تحتها خط ذهبي.
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  key   text primary key,
  value text not null default ''
);

insert into public.settings (key, value) values
  ('store_name',           'مطبعة إبداع'),
  ('slogan',               'إبداع وراء كل طالب متفوق'),
  ('contact_phone',        '01026465145'),
  ('whatsapp_number',      '201026465145'),
  ('hero_title',           'احجز كتبك *المدرسية* في دقيقة'),
  ('hero_subtitle',        'كل كتب المراحل الدراسية في مكان واحد. اختار كتبك، سيب اسمك ورقمك، وإحنا نتواصل معاك.'),
  ('announcement_enabled', 'true'),
  ('announcement_text',    'الحجز مفتوح لكتب الفصل الدراسي الثاني — احجز بدري واضمن نسختك'),
  ('show_whatsapp_button', 'true'),
  ('orders_open',          'true'),
  ('instapay_enabled',     'true'),
  ('instapay_number',      '01095619865'),
  ('instapay_name',        'عادل محمد'),
  -- رسالة تأكيد الطلب: المتغيرات {رقم_الطلب} {المبلغ} {الاسم}
  ('success_title',        'تم استلام طلبك بنجاح'),
  ('success_message',      'سيتم التواصل معك لمتابعة طلبك في أقرب وقت ممكن.'),
  ('instapay_title',       'لتأكيد الحجز حوّل {المبلغ} على إنستاباي'),
  ('instapay_note',        'بعد التحويل ابعت صورة التحويل ورقم طلبك على واتساب.'),
  ('instapay_wa_text',     'مرحباً، دي صورة تحويل إنستاباي لطلب رقم {رقم_الطلب} ({المبلغ})')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- 4) الصلاحيات (RLS)
--    الزائر: يقرأ الكتب المفعّلة والإعدادات فقط، ويسجّل طلب عن طريق الدالة فقط.
--    الإدارة (مستخدم Supabase Auth الوحيد): كل حاجة.
--    مهم: اقفل التسجيل الجديد من Authentication > Sign In / Providers.
-- ---------------------------------------------------------------------
alter table public.books       enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;
alter table public.settings    enable row level security;

-- صلاحيات صريحة على الجداول (RLS فوقها هي اللي بتحدد الصفوف).
-- مكتوبة صراحةً عشان ما نعتمدش على الإعدادات الافتراضية للمشروع.
grant usage on schema public to anon, authenticated;
revoke all on public.books, public.orders, public.order_items, public.settings from anon;
grant select on public.books, public.settings to anon;
grant select, insert, update, delete on public.books, public.orders, public.order_items, public.settings to authenticated;

drop policy if exists "anon read active books" on public.books;
create policy "anon read active books" on public.books
  for select to anon using (is_active);

drop policy if exists "admin all books" on public.books;
create policy "admin all books" on public.books
  for all to authenticated using (true) with check (true);

drop policy if exists "admin all orders" on public.orders;
create policy "admin all orders" on public.orders
  for all to authenticated using (true) with check (true);

drop policy if exists "admin all order_items" on public.order_items;
create policy "admin all order_items" on public.order_items
  for all to authenticated using (true) with check (true);

drop policy if exists "anon read settings" on public.settings;
create policy "anon read settings" on public.settings
  for select to anon, authenticated using (true);

drop policy if exists "admin write settings" on public.settings;
create policy "admin write settings" on public.settings
  for all to authenticated using (true) with check (true);

-- ---------------------------------------------------------------------
-- 5) دالة تسجيل الطلب (الزائر ما يكتبش في الجداول مباشرة)
--    السعر بيتحسب هنا من جدول الكتب، فمحدش يقدر يغيّره من المتصفح.
--    رسائل الأخطاء (للتحويل لعربي في الموقع):
--    orders_closed | invalid_name | invalid_phone | invalid_items |
--    invalid_qty | book_unavailable | too_many_orders
-- ---------------------------------------------------------------------
create or replace function public.place_order(
  p_name  text,
  p_phone text,
  p_items jsonb
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_order_no bigint;
  v_total    integer := 0;
  v_item     jsonb;
  v_book     public.books;
  v_qty      integer;
  v_book_id  uuid;
begin
  if coalesce((select value from public.settings where key = 'orders_open'), 'true') = 'false' then
    raise exception 'orders_closed';
  end if;

  if length(trim(coalesce(p_name, ''))) < 2 or length(p_name) > 80 then
    raise exception 'invalid_name';
  end if;

  if coalesce(p_phone, '') !~ '^01[0-9]{9}$' then
    raise exception 'invalid_phone';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 60 then
    raise exception 'invalid_items';
  end if;

  if (select count(*) from public.orders
       where phone = p_phone
         and created_at > now() - interval '10 minutes') >= 3 then
    raise exception 'too_many_orders';
  end if;

  insert into public.orders (customer_name, phone)
  values (trim(p_name), p_phone)
  returning id, order_no into v_order_id, v_order_no;

  for v_item in select * from jsonb_array_elements(p_items) loop
    -- قيم غلط (مش رقم / مش uuid) ترجع رسالة مفهومة بدل خطأ تقني
    begin
      v_qty := (v_item ->> 'qty')::integer;
    exception when others then
      raise exception 'invalid_qty';
    end;
    if v_qty is null or v_qty < 1 or v_qty > 50 then
      raise exception 'invalid_qty';
    end if;

    begin
      v_book_id := (v_item ->> 'book_id')::uuid;
    exception when others then
      raise exception 'book_unavailable';
    end;

    select * into v_book
      from public.books
     where id = v_book_id
       and is_active
       and price is not null;

    if not found then
      raise exception 'book_unavailable';
    end if;

    insert into public.order_items (order_id, book_id, book_name, grade_id, unit_price, qty)
    values (v_order_id, v_book.id, v_book.name, v_book.grade_id, v_book.price, v_qty);

    v_total := v_total + v_book.price * v_qty;
  end loop;

  update public.orders set total = v_total where id = v_order_id;

  return v_order_no;
end;
$$;

revoke all on function public.place_order(text, text, jsonb) from public;
grant execute on function public.place_order(text, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 6) تقرير التجهيز: كام نسخة مطلوب تجهيزها من كل كتاب في كل صف
--    للإدارة فقط. يتجاهل حد 1000 صف في الـ API لأنه تجميع داخل قاعدة البيانات.
-- ---------------------------------------------------------------------
create or replace function public.prep_report(
  p_statuses text[]      default array['new', 'contacted'],
  p_from     timestamptz default null,
  p_to       timestamptz default null
)
returns table (
  grade_id     text,
  book_id      uuid,
  book_name    text,
  total_qty    bigint,
  orders_count bigint
)
language sql
security invoker
set search_path = public
as $$
  select oi.grade_id,
         oi.book_id,
         oi.book_name,
         sum(oi.qty)::bigint,
         count(distinct oi.order_id)::bigint
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
   where o.status = any (p_statuses)
     and (p_from is null or o.created_at >= p_from)
     and (p_to   is null or o.created_at <  p_to)
   group by oi.grade_id, oi.book_id, oi.book_name
   order by oi.grade_id, oi.book_name;
$$;

revoke all on function public.prep_report(text[], timestamptz, timestamptz) from public, anon;
grant execute on function public.prep_report(text[], timestamptz, timestamptz) to authenticated;

-- ---------------------------------------------------------------------
-- 7) تخزين صور الكتب
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('book-images', 'book-images', true)
on conflict (id) do nothing;

drop policy if exists "public read book images" on storage.objects;
create policy "public read book images" on storage.objects
  for select using (bucket_id = 'book-images');

drop policy if exists "admin write book images" on storage.objects;
create policy "admin write book images" on storage.objects
  for all to authenticated
  using (bucket_id = 'book-images')
  with check (bucket_id = 'book-images');

-- ---------------------------------------------------------------------
-- 8) تنبيه لحظي بالطلبات الجديدة في لوحة الإدارة
-- ---------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then
  null;
end;
$$;

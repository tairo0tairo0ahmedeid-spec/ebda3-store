-- مواعيد الملخصات: يومي 9 مساءً، أسبوعي الجمعة 9 مساءً، شهري يوم 1 الساعة 10 صباحاً (توقيت القاهرة)
-- يتشغل مرة واحدة بعد money.sql. لإيقافها كلها: select cron.unschedule('ebda3-digest');
create extension if not exists pg_cron;
select cron.schedule('ebda3-digest', '0 * * * *', 'select public.run_digests()');

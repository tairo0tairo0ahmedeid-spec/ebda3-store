// تنبيه الطلبات الجديدة (Supabase Edge Function)
// - action: "order"  ← من قاعدة البيانات بس (رأس x-hook السري)
// - action: "notify" ← ملخص اليوم/الأسبوع/الشهر، من قاعدة البيانات بس (نفس الرأس السري)
// - action: "key" / "test" ← من لوحة الإدارة بس (مستخدم داخل)
// مفاتيح VAPID بتتولّد أول مرة وبتتحفظ في push_config.
// Verify JWT لازم يكون مقفول للدالة دي لأنها بتتحقق بنفسها.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function config(key: string): Promise<string | null> {
  const { data, error } = await db.from('push_config').select('value').eq('key', key).maybeSingle();
  if (error) throw error;
  return data?.value ?? null;
}
async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  let v = await config('vapid');
  if (!v) {
    await db.from('push_config').upsert({ key: 'vapid', value: JSON.stringify(webpush.generateVAPIDKeys()) }, { onConflict: 'key', ignoreDuplicates: true });
    v = await config('vapid');
  }
  return JSON.parse(v!);
}
async function send(message: Record<string, unknown>, endpoint?: string) {
  const keys = await vapid();
  let q = db.from('push_subscriptions').select('endpoint,p256dh,auth');
  if (endpoint) q = q.eq('endpoint', endpoint);
  const { data, error } = await q;
  if (error) throw error;
  const codes = await Promise.all((data ?? []).map(async (s) => {
    try {
      const r = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message), {
        TTL: 86400, urgency: 'high', timeout: 10000,
        vapidDetails: { subject: 'https://ebda3-store.vercel.app', ...keys },
      });
      return r.statusCode;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode ?? 0;
      // الجهاز شال التطبيق أو قفل التنبيهات
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      else console.error('push', code, (e as Error).message);
      return code;
    }
  }));
  return { devices: codes.length, sent: codes.filter((c) => c >= 200 && c < 300).length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));

    if (body.action === 'order' || body.action === 'notify') {
      const hook = await config('hook');
      if (!hook || req.headers.get('x-hook') !== hook) return reply({ error: 'forbidden' }, 403);
      if (body.action === 'notify') return reply(await send({ title: String(body.title), body: String(body.body), tag: String(body.tag), tab: String(body.tab) }));
      const { data: o, error } = await db.from('orders').select('order_no,customer_name,total,order_items(qty)').eq('id', body.id).single();
      if (error) throw error;
      const n = o.order_items.reduce((t: number, i: { qty: number }) => t + i.qty, 0);
      const parts = [o.customer_name, n === 1 ? 'كتاب واحد' : n === 2 ? 'كتابين' : `${n} ${n <= 10 ? 'كتب' : 'كتاب'}`];
      if (o.total > 0) parts.push(`${Number(o.total).toLocaleString('en-US')} جنيه`);
      return reply(await send({ title: `طلب جديد #${o.order_no}`, body: parts.join(' · '), tag: `order-${o.order_no}` }));
    }

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '');
    const { data: { user } } = token ? await db.auth.getUser(token) : { data: { user: null } };
    if (!user) return reply({ error: 'unauthorized' }, 401);
    if (body.action === 'key') return reply({ key: (await vapid()).publicKey });
    if (body.action === 'test' && body.endpoint) return reply(await send({ title: 'التنبيهات شغالة', body: 'هيوصلك تنبيه زي ده مع كل طلب جديد', tag: 'test' }, body.endpoint));
    return reply({ error: 'bad_action' }, 400);
  } catch (e) {
    console.error(e);
    return reply({ error: 'failed' }, 500);
  }
});

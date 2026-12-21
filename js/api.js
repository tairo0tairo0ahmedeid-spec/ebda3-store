// اتصال الموقع العام بـ Supabase.
// الموقع العام بيستخدم fetch مباشرة على REST API (أخف بكتير من تحميل مكتبة supabase-js كاملة
// على موبايل الزبون). لوحة الإدارة بتستخدم supabase-js (js/supabase.js) عشان الدخول والـ Realtime والصور.
import { SUPABASE_URL, SUPABASE_ANON_KEY, DEFAULT_SETTINGS } from './config.js';

export const isDemo = !SUPABASE_URL || !SUPABASE_ANON_KEY;

const BOOK_FIELDS = 'id,grade_id,name,price,image_url,description,kind,theme,is_offer,sort_order';

function headers(extra = {}) {
  const h = { apikey: SUPABASE_ANON_KEY, ...extra };
  // المفاتيح القديمة (JWT) بتتبعت كمان في Authorization. المفاتيح الجديدة (sb_publishable_) كفاية في apikey.
  if (SUPABASE_ANON_KEY.startsWith('eyJ')) h.Authorization = 'Bearer ' + SUPABASE_ANON_KEY;
  return h;
}

async function request(path, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let res;
  try {
    res = await fetch(SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/' + path, { ...opts, headers: headers(opts.headers), signal: ctrl.signal });
  } catch {
    throw new ApiError('network');
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((body && body.message) || 'http_' + res.status);
  return body;
}

export class ApiError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export async function fetchBooks() {
  if (isDemo) return (await import('./demo-data.js')).DEMO_BOOKS;
  return request('books?select=' + BOOK_FIELDS + '&is_active=eq.true&order=sort_order.asc,name.asc');
}

export async function fetchSettings() {
  if (isDemo) return { ...DEFAULT_SETTINGS };
  const rows = await request('settings?select=key,value');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows || []) s[r.key] = r.value;
  return s;
}

// items: [{ book_id, qty }] — من غير أسعار. السعر بيتحسب في قاعدة البيانات.
export async function placeOrder(name, phone, items) {
  if (isDemo) {
    await new Promise(r => setTimeout(r, 700));
    return Math.floor(100 + Math.random() * 900);
  }
  return request('rpc/place_order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_name: name, p_phone: phone, p_items: items }),
  });
}

// رسائل الأخطاء بالعربي
const MESSAGES = {
  orders_closed: 'استقبال الطلبات متوقف مؤقتاً. حاول تاني بعد شوية.',
  invalid_name: 'اكتب اسمك (حرفين على الأقل).',
  invalid_phone: 'رقم الهاتف غير صحيح. لازم يكون 11 رقم ويبدأ بـ 01.',
  invalid_items: 'في مشكلة في السلة. راجعها وحاول تاني.',
  invalid_qty: 'في كمية غلط في السلة. راجعها وحاول تاني.',
  book_unavailable: 'في كتاب في السلة مبقاش متاح. شلناه، راجع السلة وحاول تاني.',
  too_many_orders: 'اتبعت طلبات كتير من الرقم ده في وقت قصير. استنى شوية وحاول تاني.',
  network: 'اتأكد من الاتصال بالإنترنت وحاول تاني.',
};
export const errorMessage = code => MESSAGES[code] || 'حصلت مشكلة غير متوقعة. حاول تاني بعد شوية.';

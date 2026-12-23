// عدّاد الزوار: رقم عشوائي للمتصفح، من غير أي بيانات شخصية.
// بيشتغل على الموقع الحقيقي بس، ومابيعدّش جهاز الإدارة. أي فشل هنا مابيأثرش على الموقع.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { store } from './utils.js';

const on = location.hostname === 'ebda3-store.vercel.app' && !navigator.webdriver && !store.get('ebda3_no_track');
const isId = v => /^[0-9a-f-]{36}$/.test(v || '');
let id = store.get('ebda3_visitor');
if (on && !isId(id)) { id = crypto.randomUUID(); store.set('ebda3_visitor', id); }

function source() {
  const q = new URLSearchParams(location.search), s = (q.get('src') || q.get('utm_source') || '').toLowerCase();
  const from = s || (q.has('fbclid') ? 'facebook' : '');
  let host = '';
  try { host = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* */ }
  if (!from && (!host || host === location.hostname)) return 'direct';
  const t = from || host;
  return /insta|^ig$/.test(t) ? 'instagram' : /facebook|^fb|fb\.|messenger/.test(t) ? 'facebook' : /whats|wa\.me|^wa$/.test(t) ? 'whatsapp'
    : /tiktok|^tt$/.test(t) ? 'tiktok' : /google/.test(t) ? 'google' : 'other';
}
const src = source(), mobile = matchMedia('(pointer: coarse)').matches;
const sent = new Set();

export function track(event, book = null) {
  const key = event + (book || '');
  if (!on || sent.has(key)) return;
  sent.add(key);
  fetch(SUPABASE_URL + '/rest/v1/rpc/track', {
    method: 'POST', keepalive: true,
    headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_visitor: id, p_event: event, p_book: book, p_source: src, p_mobile: mobile }),
  }).catch(() => { sent.delete(key); });
}
// الصفحة ممكن تتحمّل في الخلفية من غير ما حد يشوفها
if (document.visibilityState === 'visible') track('view');
else document.addEventListener('visibilitychange', () => track('view'), { once: true });

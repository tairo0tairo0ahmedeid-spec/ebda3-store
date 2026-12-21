// طبقة البيانات للوحة الإدارة.
// - لو js/config.js فيه بيانات Supabase: بنكلم Supabase بمكتبة supabase-js (الدخول، الـ Realtime، الصور).
// - لو فاضي: "وضع تجريبي" ببيانات وهمية في الذاكرة عشان تقدر تجرّب اللوحة قبل الربط.
//   الوضع التجريبي مفيهوش أي حماية لأنه مفيهوش أي بيانات حقيقية.
import { SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL, DEFAULT_SETTINGS, GRADES } from './config.js';

// ?demo على السيرفر المحلي بس = تجربة اللوحة ببيانات وهمية حتى بعد الربط
const localDemo = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo');
export const isDemo = !SUPABASE_URL || !SUPABASE_ANON_KEY || localDemo;
export const BUCKET = 'book-images';
const ORDER_FIELDS = 'id,order_no,customer_name,phone,status,total,admin_note,created_at,order_items(book_id,book_name,grade_id,unit_price,qty)';
const BOOK_FIELDS = 'id,grade_id,name,price,image_url,description,kind,theme,is_offer,is_active,sort_order';

export class DataError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail; }
}

// يحوّل أخطاء Supabase لكود مفهوم
function fail(error) {
  if (!error) return;
  const m = String(error.message || error.code || '');
  if (error.code === '23505' || /duplicate key/.test(m)) throw new DataError('duplicate', m);
  if (/Invalid login credentials/i.test(m)) throw new DataError('bad_login', m);
  if (/JWT|not authenticated|permission denied|row-level security/i.test(m)) throw new DataError('auth', m);
  if (/Failed to fetch|NetworkError|network/i.test(m)) throw new DataError('network', m);
  throw new DataError('unknown', m);
}

// تنضيف نص البحث قبل ما يدخل فلتر PostgREST (الفاصلة والأقواس ليها معنى هناك)
const cleanQ = q => String(q || '').replace(/[,()*%\\:"']/g, ' ').trim();

/* =====================================================================
   Supabase
   ===================================================================== */
function supabaseBackend() {
  if (!window.supabase || !window.supabase.createClient) throw new DataError('lib_missing');
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ebda3_admin_auth' },
  });

  function ordersQuery({ status, q, from, to } = {}, select = ORDER_FIELDS, opts) {
    let x = sb.from('orders').select(select, opts);
    if (status && status !== 'all') x = x.eq('status', status);
    if (from) x = x.gte('created_at', from);
    if (to) x = x.lt('created_at', to);
    const s = cleanQ(q);
    if (s) {
      const digits = s.replace(/^#/, '');
      if (/^\d{1,7}$/.test(digits)) x = x.or(`order_no.eq.${digits},phone.ilike.*${digits}*`);
      else x = x.or(`customer_name.ilike.*${s}*,phone.ilike.*${s}*`);
    }
    return x;
  }

  return {
    async session() { const { data } = await sb.auth.getSession(); return data.session; },
    onAuthChange(cb) { sb.auth.onAuthStateChange((_e, s) => cb(s)); },
    async signIn(password) {
      if (!ADMIN_EMAIL) throw new DataError('no_admin_email');
      const { error } = await sb.auth.signInWithPassword({ email: ADMIN_EMAIL, password });
      fail(error);
    },
    async signOut() { await sb.auth.signOut(); },
    async changePassword(password) { const { error } = await sb.auth.updateUser({ password }); fail(error); },

    async listBooks() {
      const { data, error } = await sb.from('books').select(BOOK_FIELDS).order('sort_order').order('name');
      fail(error); return data;
    },
    async insertBooks(rows) {
      const { data, error } = await sb.from('books').insert(rows).select(BOOK_FIELDS);
      fail(error); return data;
    },
    async updateBook(id, patch) {
      const { data, error } = await sb.from('books').update(patch).eq('id', id).select(BOOK_FIELDS).single();
      fail(error); return data;
    },
    async updateBooks(ids, patch) {
      const { error } = await sb.from('books').update(patch).in('id', ids);
      fail(error);
    },
    async deleteBook(id) { const { error } = await sb.from('books').delete().eq('id', id); fail(error); },

    async listOrders(filter, offset = 0, limit = 50) {
      const { data, error } = await ordersQuery(filter).order('created_at', { ascending: false }).range(offset, offset + limit - 1);
      fail(error); return data;
    },
    async getOrder(id) {
      const { data, error } = await sb.from('orders').select(ORDER_FIELDS).eq('id', id).single();
      fail(error); return data;
    },
    async countOrders(filter) {
      const { count, error } = await ordersQuery(filter, 'id', { count: 'exact', head: true });
      fail(error); return count || 0;
    },
    async updateOrder(id, patch) { const { error } = await sb.from('orders').update(patch).eq('id', id); fail(error); },
    async deleteOrder(id) { const { error } = await sb.from('orders').delete().eq('id', id); fail(error); },
    onNewOrder(cb) {
      const ch = sb.channel('orders-insert')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, p => cb(p.new && p.new.id))
        .subscribe();
      return () => sb.removeChannel(ch);
    },

    async prepReport(statuses, from, to) {
      const { data, error } = await sb.rpc('prep_report', { p_statuses: statuses, p_from: from || null, p_to: to || null });
      fail(error); return data;
    },

    async getSettings() {
      const { data, error } = await sb.from('settings').select('key,value');
      fail(error);
      const s = { ...DEFAULT_SETTINGS };
      for (const r of data) s[r.key] = r.value;
      return s;
    },
    async saveSettings(obj) {
      const rows = Object.entries(obj).map(([key, value]) => ({ key, value: String(value) }));
      const { error } = await sb.from('settings').upsert(rows);
      fail(error);
    },

    async uploadImage(blob, name) {
      const ext = blob.type === 'image/jpeg' ? 'jpg' : 'webp';
      const path = `${name}-${Date.now().toString(36)}.${ext}`;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'image/webp', cacheControl: '31536000', upsert: false });
      fail(error);
      return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    },
    async removeImage(url) {
      const marker = `/storage/v1/object/public/${BUCKET}/`;
      const i = String(url || '').indexOf(marker);
      if (i < 0) return;                     // صورة مش من التخزين بتاعنا
      await sb.storage.from(BUCKET).remove([decodeURIComponent(url.slice(i + marker.length))]);
    },
  };
}

/* =====================================================================
   وضع تجريبي (في الذاكرة بس، بيتمسح مع الـ refresh)
   ===================================================================== */
async function demoBackend() {
  const { DEMO_BOOKS } = await import('./demo-data.js');
  const books = DEMO_BOOKS.map(b => ({ ...b, is_active: true }));
  const settings = { ...DEFAULT_SETTINGS };
  const orders = [];
  let seq = 1000, logged = false, listener = null;
  const wait = (ms = 250) => new Promise(r => setTimeout(r, ms));
  const NAMES = ['أحمد محمد', 'منى علي', 'محمود حسن', 'سارة إبراهيم', 'يوسف خالد', 'هدى سمير', 'كريم عادل', 'نور الهدى', 'عمر طارق', 'مريم أشرف'];
  const priced = books.filter(b => b.price != null);
  const rnd = n => Math.floor(Math.random() * n);

  function fakeOrder(minutesAgo) {
    const g = priced[rnd(priced.length)].grade_id;
    const pool = priced.filter(b => b.grade_id === g);
    const picks = [...new Set(Array.from({ length: 1 + rnd(4) }, () => pool[rnd(pool.length)]))];
    const items = picks.map(b => ({ book_id: b.id, book_name: b.name, grade_id: b.grade_id, unit_price: b.price, qty: 1 + (Math.random() < .2 ? 1 : 0) }));
    const st = minutesAgo < 300 ? 'new' : ['new', 'contacted', 'contacted', 'delivered', 'delivered', 'cancelled'][rnd(6)];
    return {
      id: crypto.randomUUID(), order_no: ++seq, customer_name: NAMES[rnd(NAMES.length)],
      phone: '01' + [0, 1, 2, 5][rnd(4)] + String(10000000 + rnd(89999999)),
      status: st, admin_note: null, total: items.reduce((t, i) => t + i.unit_price * i.qty, 0),
      created_at: new Date(Date.now() - minutesAgo * 60000).toISOString(), order_items: items,
    };
  }
  for (let i = 40; i > 0; i--) orders.unshift(fakeOrder(i * 170 + rnd(120)));

  const match = (o, { status, q, from, to } = {}) => {
    if (status && status !== 'all' && o.status !== status) return false;
    if (from && o.created_at < from) return false;
    if (to && o.created_at >= to) return false;
    const s = cleanQ(q).replace(/^#/, '');
    if (s && !(String(o.order_no) === s || o.phone.includes(s) || o.customer_name.includes(s))) return false;
    return true;
  };
  const copy = x => JSON.parse(JSON.stringify(x));

  return {
    async session() { return logged ? { demo: true } : null; },
    onAuthChange() {},
    async signIn(password) { await wait(400); if (!password) throw new DataError('bad_login'); logged = true; },
    async signOut() { logged = false; },
    async changePassword() { await wait(); },

    async listBooks() { await wait(); return copy(books); },
    async insertBooks(rows) {
      await wait();
      for (const r of rows) if (books.some(b => b.grade_id === r.grade_id && b.name === r.name)) throw new DataError('duplicate');
      const added = rows.map(r => ({ is_offer: false, is_active: true, kind: 'book', theme: null, description: null, image_url: null, sort_order: 0, ...r, id: 'demo-' + crypto.randomUUID() }));
      books.push(...added); return copy(added);
    },
    async updateBook(id, patch) {
      await wait(150);
      const b = books.find(x => x.id === id);
      if (patch.name && books.some(x => x !== b && x.grade_id === (patch.grade_id || b.grade_id) && x.name === patch.name)) throw new DataError('duplicate');
      Object.assign(b, patch); return copy(b);
    },
    async updateBooks(ids, patch) { await wait(150); books.filter(b => ids.includes(b.id)).forEach(b => Object.assign(b, patch)); },
    async deleteBook(id) { await wait(); books.splice(books.findIndex(b => b.id === id), 1); },

    async listOrders(f, offset = 0, limit = 50) {
      await wait();
      return copy(orders.filter(o => match(o, f)).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(offset, offset + limit));
    },
    async getOrder(id) { return copy(orders.find(o => o.id === id)); },
    async countOrders(f) { return orders.filter(o => match(o, f)).length; },
    async updateOrder(id, patch) { await wait(150); Object.assign(orders.find(o => o.id === id), patch); },
    async deleteOrder(id) { await wait(); orders.splice(orders.findIndex(o => o.id === id), 1); },
    onNewOrder(cb) { listener = cb; return () => { listener = null; }; },
    // زرار "جرّب تنبيه طلب جديد" في الوضع التجريبي
    simulateOrder() { const o = fakeOrder(0); orders.push(o); listener && listener(o.id); },

    async prepReport(statuses, from, to) {
      await wait();
      const m = new Map();
      for (const o of orders) {
        if (!statuses.includes(o.status) || (from && o.created_at < from) || (to && o.created_at >= to)) continue;
        for (const it of o.order_items) {
          const k = it.grade_id + '|' + it.book_id;
          const r = m.get(k) || { grade_id: it.grade_id, book_id: it.book_id, book_name: it.book_name, total_qty: 0, orders: new Set() };
          r.total_qty += it.qty; r.orders.add(o.id); m.set(k, r);
        }
      }
      return [...m.values()].map(r => ({ ...r, orders_count: r.orders.size, orders: undefined }));
    },

    async getSettings() { await wait(); return { ...settings }; },
    async saveSettings(obj) { await wait(); Object.assign(settings, obj); },

    async uploadImage(blob) { await wait(500); return URL.createObjectURL(blob); },
    async removeImage() {},
  };
}

export async function createBackend() {
  return isDemo ? demoBackend() : supabaseBackend();
}

export const GRADE_IDS = GRADES.map(g => g.id);

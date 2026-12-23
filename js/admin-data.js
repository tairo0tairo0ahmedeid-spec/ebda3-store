// طبقة البيانات للوحة الإدارة.
// - لو js/config.js فيه بيانات Supabase: بنكلم Supabase بمكتبة supabase-js (الدخول، الـ Realtime، الصور).
// - لو فاضي: "وضع تجريبي" ببيانات وهمية في الذاكرة عشان تقدر تجرّب اللوحة قبل الربط.
//   الوضع التجريبي مفيهوش أي حماية لأنه مفيهوش أي بيانات حقيقية.
import { SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL, DEFAULT_SETTINGS, GRADES } from './config.js';

// ?demo على السيرفر المحلي بس = تجربة اللوحة ببيانات وهمية حتى بعد الربط
const localDemo = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo');
export const isDemo = !SUPABASE_URL || !SUPABASE_ANON_KEY || localDemo;
export const BUCKET = 'book-images';
const ORDER_FIELDS = 'id,order_no,customer_name,phone,status,total,paid,admin_note,created_at,order_items(book_id,book_name,grade_id,unit_price,qty),order_payments(id,amount,method,created_at)';
const CUST_FIELDS = 'id,name,phone,kind,outcome,next_call,children,notes,converted_at,converted_by,created_at,customer_calls(id,outcome,created_at)';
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
    if (status === 'due') x = x.gt('due', 0).neq('status', 'cancelled');
    else if (status && status !== 'all') x = x.eq('status', status);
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

  async function callPush(body) {
    const { data, error } = await sb.functions.invoke('order-push', { body });
    if (error) throw new DataError(error.name === 'FunctionsFetchError' ? 'network' : error.context?.status === 401 ? 'auth' : 'unknown', error.message);
    return data;
  }
  // فلتر العملاء: kind + (outcome أو due) + الصف + البحث
  function custQuery({ kind, status, grade, q, today }, select = CUST_FIELDS, opts) {
    let x = sb.from('customers').select(select, opts).eq('kind', kind);
    if (status === 'due') x = x.lte('next_call', today);
    else if (status && status !== 'all') x = x.eq('outcome', status);
    if (grade) x = x.contains('children', JSON.stringify([{ grade_id: grade }]));
    const s = cleanQ(q);
    if (s) x = x.or(`name.ilike.*${s}*,phone.ilike.*${s}*,notes.ilike.*${s}*`);
    return x;
  }

  return {
    async listCustomers(f, offset = 0, limit = 50) {
      let x = custQuery(f);
      x = f.kind === 'customer' ? x.order('converted_at', { ascending: false }) : x.order('next_call', { ascending: true, nullsFirst: false });
      const { data, error } = await x.order('created_at', { ascending: false }).order('id').range(offset, offset + limit - 1);
      fail(error); return data;
    },
    async countCustomers(f) {
      const { count, error } = await custQuery(f, 'id', { count: 'exact', head: true });
      fail(error); return count || 0;
    },
    async ordersByPhones(phones) {
      if (!phones.length) return [];
      const { data, error } = await sb.from('orders').select('order_no,phone,status,total,created_at').in('phone', phones).order('created_at', { ascending: false });
      fail(error); return data;
    },
    async customersByPhones(phones) {
      const out = [];
      for (let i = 0; i < phones.length; i += 200) {
        const { data, error } = await sb.from('customers').select(CUST_FIELDS).in('phone', phones.slice(i, i + 200));
        fail(error); out.push(...data);
      }
      return out;
    },
    async insertCustomers(rows) {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await sb.from('customers').upsert(rows.slice(i, i + 500), { onConflict: 'phone', ignoreDuplicates: true });
        fail(error);
      }
    },
    async addCustomer(row) { const { error } = await sb.from('customers').insert(row); fail(error); },
    async updateCustomer(id, patch) {
      const { data, error } = await sb.from('customers').update(patch).eq('id', id).select(CUST_FIELDS).single();
      fail(error); return data;
    },
    async deleteCustomer(id) { const { error } = await sb.from('customers').delete().eq('id', id); fail(error); },
    async logCall(id, outcome, next) {
      const { data, error } = await sb.rpc('log_call', { p_customer: id, p_outcome: outcome, p_next: next });
      fail(error); return data;
    },
    async siteStats(from, to) { const { data, error } = await sb.rpc('site_stats', { p_from: from, p_to: to }); fail(error); return data; },
    // الفلوس والأسعار والملخص
    async moneySummary() { const { data, error } = await sb.rpc('money_summary'); fail(error); return data; },
    async addPayment(order_id, amount, method) { const { error } = await sb.from('order_payments').insert({ order_id, amount, method }); fail(error); },
    async deletePayment(id) { const { error } = await sb.from('order_payments').delete().eq('id', id); fail(error); },
    async priceWaiting() { const { data, error } = await sb.rpc('price_waiting'); fail(error); return data; },
    async priceOrder(id) { const { data, error } = await sb.rpc('price_order', { p_order: id }); fail(error); return data; },
    async summary(from, to) { const { data, error } = await sb.rpc('business_summary', { p_from: from, p_to: to }); fail(error); return data; },
    async sendDigest(kind) { const { error } = await sb.rpc('send_digest', { p_kind: kind }); fail(error); },
    // تنبيهات الأجهزة
    async pushKey() { return (await callPush({ action: 'key' })).key; },
    async testPush(endpoint) { return callPush({ action: 'test', endpoint }); },
    async savePush(row) { const { error } = await sb.from('push_subscriptions').upsert(row); fail(error); },
    async deletePush(endpoint) { const { error } = await sb.from('push_subscriptions').delete().eq('endpoint', endpoint); fail(error); },
    async deleteCall(callId) { const { error } = await sb.from('customer_calls').delete().eq('id', callId); fail(error); },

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
      const { data, error } = await ordersQuery(filter).order('created_at', { ascending: false }).order('id').range(offset, offset + limit - 1);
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
      status: st, admin_note: null, paid: 0, price_msg_at: null, order_payments: [], total: items.reduce((t, i) => t + i.unit_price * i.qty, 0),
      created_at: new Date(Date.now() - minutesAgo * 60000).toISOString(), order_items: items,
    };
  }
  for (let i = 40; i > 0; i--) orders.unshift(fakeOrder(i * 170 + rnd(120)));

  const pay = (o, amount, method, at) => { o.order_payments.push({ id: crypto.randomUUID(), amount, method, created_at: at }); o.paid += amount; };
  orders.forEach((o, i) => { if (i % 3 === 0 && o.status !== 'new') pay(o, i % 2 ? o.total : Math.ceil(o.total / 2), i % 2 ? 'cash' : 'instapay', o.created_at); });
  // طلبات اتسجلت قبل الأسعار، وكتاب لسه من غير سعر
  orders.filter(o => o.status === 'new' || o.status === 'contacted').slice(1, 6).forEach(o => { o.order_items.forEach(i => { i.unit_price = 0; }); o.total = 0; o.paid = 0; o.order_payments = []; });
  { const w = orders.find(o => !o.total); if (w) w.order_items.push({ book_id: 'none', book_name: 'كتاب لسه من غير سعر', grade_id: w.order_items[0].grade_id, unit_price: 0, qty: 1 }); }
  const nowPrice = i => i.unit_price || books.find(b => b.id === i.book_id)?.price || 0;
  const match = (o, { status, q, from, to } = {}) => {
    if (status === 'due') { if (o.status === 'cancelled' || o.total <= o.paid) return false; }
    else if (status && status !== 'all' && o.status !== status) return false;
    if (from && o.created_at < from) return false;
    if (to && o.created_at >= to) return false;
    const s = cleanQ(q).replace(/^#/, '');
    if (s && !(String(o.order_no) === s || o.phone.includes(s) || o.customer_name.includes(s))) return false;
    return true;
  };
  const copy = x => JSON.parse(JSON.stringify(x));

  // عملاء وهميين
  const customers = [];
  const newCust = r => ({ id: crypto.randomUUID(), name: '', kind: 'lead', outcome: 'new', next_call: null, children: [], notes: '', converted_at: null, converted_by: null, created_at: new Date().toISOString(), customer_calls: [], ...r });
  const demoDay = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const call = (outcome, days) => ({ id: crypto.randomUUID(), outcome, created_at: new Date(Date.now() - days * 864e5).toISOString() });
  customers.push(
    newCust({ name: 'أم يوسف', phone: '01000000001', children: [{ name: 'يوسف', grade_id: 'grade3' }, { name: 'مريم', grade_id: 'grade7' }] }),
    newCust({ name: 'أبو علي', phone: '01000000002', outcome: 'think', next_call: demoDay(0), children: [{ name: 'علي', grade_id: 'grade5' }], notes: 'هيشوف الأسعار مع زوجته', customer_calls: [call('noans', 4), call('think', 3)] }),
    newCust({ name: 'هدى سمير', phone: '01000000003', outcome: 'price', children: [{ name: '', grade_id: 'kg2' }], customer_calls: [call('price', 1)] }),
    newCust({ name: '', phone: '01000000004', outcome: 'noans', next_call: demoDay(1), customer_calls: [call('noans', 0)] }),
  );
  const custMatch = (c, { kind, status, grade, q, today }) => c.kind === kind
    && (!status || status === 'all' || (status === 'due' ? !!c.next_call && c.next_call <= today : c.outcome === status))
    && (!grade || c.children.some(k => k.grade_id === grade))
    && (!cleanQ(q) || [c.name, c.phone, c.notes].some(v => v.includes(cleanQ(q))));
  // نفس شغل الـ trigger في supabase/customers.sql
  function syncCustomer(o, old) {
    let c = customers.find(x => x.phone === o.phone);
    if (o.status === 'delivered') {
      if (!c) customers.push(c = newCust({ phone: o.phone }));
      Object.assign(c, { kind: 'customer', next_call: null, name: c.name || o.customer_name, converted_at: c.converted_at || new Date().toISOString(), converted_by: c.converted_by || 'order' });
    } else if (old === 'delivered' && c && c.converted_by === 'order' && !orders.some(x => x.phone === o.phone && x.status === 'delivered')) {
      Object.assign(c, { kind: 'lead', converted_at: null, converted_by: null });
    }
  }
  orders.filter(o => o.status === 'delivered').forEach(o => syncCustomer(o));

  return {
    async listCustomers(f, offset = 0, limit = 50) {
      await wait();
      const key = c => (f.kind === 'customer' ? '' : c.next_call || '9999');
      return copy(customers.filter(c => custMatch(c, f)).sort((a, b) => key(a).localeCompare(key(b)) || b.created_at.localeCompare(a.created_at)).slice(offset, offset + limit));
    },
    async countCustomers(f) { return customers.filter(c => custMatch(c, f)).length; },
    async ordersByPhones(phones) { return copy(orders.filter(o => phones.includes(o.phone))); },
    async customersByPhones(phones) { return copy(customers.filter(c => phones.includes(c.phone))); },
    async siteStats(from, to) {
      await wait();
      const start = new Date((from || demoDay(-90)) + 'T00:00:00'), end = new Date(to + 'T00:00:00'), days = Math.round((end - start) / 864e5) + 1;
      const unit = days === 1 ? 'hour' : days > 63 ? 'month' : 'day', series = [];
      const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00:00`;
      if (unit === 'hour') for (let h = 0; h < 24; h++) { start.setHours(h); series.push({ t: iso(start), n: h < 8 ? 0 : (h * 7) % 6 }); }
      else for (const d = new Date(start); d <= end; unit === 'day' ? d.setDate(d.getDate() + 1) : d.setMonth(d.getMonth() + 1, 1)) series.push({ t: iso(d), n: unit === 'day' ? 12 + (d.getDate() * 7) % 31 : 400 + d.getMonth() * 9 });
      const v = series.reduce((t, p) => t + p.n, 0), a = Math.round(v * .4);
      return { unit, from, to, visitors: v, views: Math.round(v * 1.6), added: a, form: Math.round(v * .2), ordered: Math.round(v * .12), mobile: Math.round(v * .87), series,
        books: priced.slice(0, 14).map((b, i) => ({ name: b.name, grade_id: b.grade_id, n: Math.max(1, Math.round(a / (i + 2))) })),
        sizes: [Math.round(a * .3), Math.round(a * .35), Math.round(a * .25), Math.round(a * .1)], sources: { direct: Math.round(v * .5), facebook: Math.round(v * .3), whatsapp: Math.round(v * .2) } };
    },
    async moneySummary() {
      const all = orders.flatMap(o => o.order_payments), sum = l => l.reduce((t, p) => t + p.amount, 0), due = orders.filter(o => match(o, { status: 'due' }));
      return { cash: sum(all.filter(p => p.method === 'cash')), instapay: sum(all.filter(p => p.method === 'instapay')), today: sum(all.filter(p => new Date(p.created_at).toDateString() === new Date().toDateString())),
        due: due.reduce((t, o) => t + o.total - o.paid, 0), due_orders: due.length, refund: orders.filter(o => o.status === 'cancelled').reduce((t, o) => t + o.paid, 0) };
    },
    async addPayment(id, amount, method) { await wait(); pay(orders.find(o => o.id === id), amount, method, new Date().toISOString()); },
    async deletePayment(id) { await wait(); for (const o of orders) { o.order_payments = o.order_payments.filter(p => p.id !== id); o.paid = o.order_payments.reduce((t, p) => t + p.amount, 0); } },
    async priceWaiting() {
      return copy(orders.filter(o => ['new', 'contacted'].includes(o.status) && (o.price_msg_at || o.order_items.some(i => !i.unit_price)))
        .map(o => ({ ...o, items: o.order_items.map(i => ({ ...i, price: nowPrice(i) })) })));
    },
    async priceOrder(id) {
      await wait();
      const o = orders.find(x => x.id === id);
      if (o.order_items.some(i => !nowPrice(i))) throw new DataError('unknown', 'not_priced');
      o.order_items.forEach(i => { i.unit_price = nowPrice(i); });
      o.price_msg_at = new Date().toISOString();
      return (o.total = o.order_items.reduce((t, i) => t + i.unit_price * i.qty, 0));
    },
    async summary(from, to) {
      const l = orders.filter(o => match(o, { from, to })), ok = l.filter(o => o.status !== 'cancelled'), items = ok.flatMap(o => o.order_items);
      const pays = orders.flatMap(o => o.order_payments).filter(p => (!from || p.created_at >= from) && (!to || p.created_at < to)), sum = m => pays.filter(p => p.method === m).reduce((t, p) => t + p.amount, 0);
      const top = {}; items.forEach(i => { (top[i.book_id] ||= { name: i.book_name, grade_id: i.grade_id, n: 0 }).n += i.qty; });
      return { orders: ok.length, cancelled: l.length - ok.length, value: ok.reduce((t, o) => t + o.total, 0), books: items.reduce((t, i) => t + i.qty, 0), cash: sum('cash'), instapay: sum('instapay'), calls: 3, converted: 1, visitors: 40, top: Object.values(top).sort((a, b) => b.n - a.n).slice(0, 5) };
    },
    async insertCustomers(rows) { await wait(); rows.filter(r => !customers.some(c => c.phone === r.phone)).forEach(r => customers.push(newCust(copy(r)))); },
    async addCustomer(row) { await wait(); if (customers.some(c => c.phone === row.phone)) throw new DataError('duplicate'); customers.push(newCust(copy(row))); },
    async updateCustomer(id, patch) {
      await wait(100);
      if (patch.phone && customers.some(c => c.id !== id && c.phone === patch.phone)) throw new DataError('duplicate');
      return copy(Object.assign(customers.find(c => c.id === id), copy(patch)));
    },
    async deleteCustomer(id) { await wait(); customers.splice(customers.findIndex(c => c.id === id), 1); },
    async logCall(id, outcome, next) {
      await wait(100);
      const c = customers.find(x => x.id === id), k = call(outcome, 0);
      c.customer_calls.push(k); Object.assign(c, { outcome, next_call: next }); return k.id;
    },
    async deleteCall(callId) { customers.forEach(c => { c.customer_calls = c.customer_calls.filter(k => k.id !== callId); }); },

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
    async updateOrder(id, patch) { await wait(150); const o = orders.find(x => x.id === id), old = o.status; Object.assign(o, patch); if (o.status !== old) syncCustomer(o, old); },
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

// لوحة الإدارة
import { STAGES, GRADES, DEFAULT_SETTINGS } from './config.js';
import { escapeHtml as esc, formatNumber, formatPrice, normalizePhone, isValidPhone, debounce, foldArabic } from './utils.js';
import { createBackend, isDemo, DataError } from './admin-data.js';
import { loadImage, renderCover, toWebp } from './image-tool.js';
import { successHTML } from './success-view.js';
import { initStats, loadStats, setRange } from './admin-stats.js';
import { initMoney, loadMoney, moneyHTML } from './admin-money.js';
import { downloadBackup } from './admin-backup.js';
import { initApp, disablePush, chime } from './admin-app.js';
import { initCustomers, reloadCustomers, refreshDue } from './admin-customers.js';

const $ = s => document.querySelector(s);
const GRADE = Object.fromEntries(GRADES.map((g, i) => [g.id, { ...g, order: i }]));
const STATUS = { new: 'جديد', contacted: 'تم التواصل', delivered: 'تم التسليم', cancelled: 'ملغي' };
const SVG = {
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  wa: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm-3 5.5c.3 0 .5 0 .7.5l.8 1.9c.1.2 0 .4-.1.6l-.5.6c-.1.2-.2.3 0 .6a7 7 0 0 0 3.4 3c.2.1.4.1.5-.1l.7-.8c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.3.4.5 0 .8-.6 1.6-1.6 1.8-.9.2-2.2 0-4-1a9.5 9.5 0 0 1-3.7-4.2c-.6-1.4-.4-2.5.2-3.2.3-.3.5-.3.8-.3Z"/></svg>',
};

let api, settings = { ...DEFAULT_SETTINGS }, books = [];
const loaded = new Set();

/* ===================== أدوات عامة ===================== */
function toast(msg, { type = '', ms = 3500, action, onAction } = {}) {
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.setAttribute('role', type === 'err' ? 'alert' : 'status');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  if (action) t.querySelector('button').addEventListener('click', () => { onAction(); t.remove(); });
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), ms);
}
function errText(e) {
  const code = e && e.code;
  if (code === 'duplicate') return 'في كتاب بنفس الاسم في نفس الصف.';
  if (code === 'network') return 'مفيش اتصال بالإنترنت. اتأكد وحاول تاني.';
  if (code === 'auth') return 'انتهت الجلسة. ادخل تاني.';
  console.error(e);
  return 'حصلت مشكلة: ' + (e && e.detail ? e.detail : 'غير متوقعة') ;
}
function handle(e) {
  toast(errText(e), { type: 'err', ms: 6000 });
  if (e && e.code === 'auth') showLogin();
}
function confirmBox(text, yes = 'أيوه') {
  const d = $('#confirmDlg');
  $('#cfText').textContent = text;
  $('#cfYes').textContent = yes;
  d.returnValue = '';
  d.showModal();
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'yes'), { once: true }));
}
document.addEventListener('click', e => { const c = e.target.closest('[data-close]'); if (c) c.closest('dialog').close(); });
const busy = (btn, on, label) => {
  btn.disabled = on;
  if (on) { btn.dataset.label = btn.innerHTML; btn.innerHTML = `<span class="spin" aria-hidden="true"></span> ${label || ''}`; }
  else if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
};
const stageVars = gid => { const s = (GRADE[gid] || {}).stage || 'pri'; return `--c:var(--${s});--s:var(--${s}-soft)`; };
const dayStart = v => (v ? new Date(v + 'T00:00:00').toISOString() : null);
const dayEnd = v => { if (!v) return null; const d = new Date(v + 'T00:00:00'); d.setDate(d.getDate() + 1); return d.toISOString(); };
const fmtDate = iso => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return `من ${m} دقيقة`;
  if (m < 60 * 24) return `من ${Math.round(m / 60)} ساعة`;
  return fmtDate(iso);
}

/* ===================== الدخول ===================== */
function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#loginDemo').hidden = !isDemo;
  $('#pw').value = '';
  $('#pw').focus();
  stopRealtime && stopRealtime();
}
$('#pwShow').addEventListener('click', e => {
  const show = $('#pw').type === 'password';
  $('#pw').type = show ? 'text' : 'password';
  e.currentTarget.setAttribute('aria-pressed', show);
  e.currentTarget.setAttribute('aria-label', show ? 'إخفاء كلمة السر' : 'إظهار كلمة السر');
});
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const pw = $('#pw').value, btn = $('#loginBtn'), err = $('#loginErr');
  err.textContent = '';
  if (!pw) { err.textContent = 'اكتب كلمة السر.'; return $('#pw').focus(); }
  busy(btn, true, 'جاري الدخول…');
  try {
    await api.signIn(pw);
    showApp();
  } catch (x) {
    err.textContent = x.code === 'bad_login' ? 'كلمة السر غلط.'
      : x.code === 'no_admin_email' ? 'إيميل الإدارة (ADMIN_EMAIL) مش متكتب في js/config.js.'
      : x.code === 'network' ? 'مفيش اتصال بالإنترنت.'
      : /rate|too many/i.test(x.detail || '') ? 'محاولات كتير. استنى شوية وحاول تاني.'
      : 'مش قادرين ندخل دلوقتي. حاول تاني.';
    $('#pw').select();
  } finally { busy(btn, false); }
});
$('#logout').addEventListener('click', async () => { showLogin(); loaded.clear(); try { await disablePush(); } catch { /* */ } await api.signOut(); location.hash = ''; location.reload(); });

/* ===================== التبويبات ===================== */
const TABS = ['orders', 'customers', 'stats', 'books', 'prep', 'settings'];
let tab = 'orders';
function go(t) {
  // #stats:week = التقارير على فترة معينة (من تنبيه الملخص)
  const [name, sub] = String(t).split(':');
  t = name;
  if (t === 'stats' && sub) setRange(sub);
  if (!TABS.includes(t)) t = 'orders';
  tab = t;
  TABS.forEach(x => { $('#tab-' + x).hidden = x !== t; });
  document.querySelectorAll('#tabs button').forEach(b => {
    if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t);
  if (t === 'orders') clearNew();
  if (t === 'stats' && loaded.has(t)) loadStats();
  if (!loaded.has(t)) { loaded.add(t); ({ orders: initOrders, customers: () => initCustomers(), stats: () => initStats({ api, handle, stageVars }), books: initBooks, prep: runPrep, settings: renderSettings })[t](); }
  scrollTo(0, 0);
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) go(b.dataset.tab); });
document.addEventListener('click', e => { const b = e.target.closest('[data-goto]'); if (b) go(b.dataset.goto); });

async function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#demoBar').hidden = !isDemo;
  try { settings = await api.getSettings(); } catch (e) { handle(e); }
  $('#closedBar').hidden = settings.orders_open !== 'false';
  // جهاز الإدارة مايتعدّش مع زوار الموقع
  if (!isDemo) { try { localStorage.setItem('ebda3_no_track', '1'); } catch { /* */ } }
  startRealtime();
  initApp({ api, toast, handle, isDemo, go, settings: () => settings, open: t => { go(t); if (tab === 'orders') reloadOrders(); } });
  refreshDue({ api, toast, busy, handle, confirmBox, ago, fmtDate, stageVars, storeName: () => settings.store_name });
  go(location.hash.slice(1) || 'orders');
}

/* ===================== الطلبات ===================== */
const of = { status: 'new', q: '', from: '', to: '' };
let oOffset = 0, oBusy = false;
const PAGE = 50;
const filterArgs = (status = of.status) => ({ status, q: of.q, from: dayStart(of.from), to: dayEnd(of.to) });

function initOrders() {
  $('#oq').addEventListener('input', debounce(() => { of.q = $('#oq').value.trim(); reloadOrders(); }, 300));
  $('#oFrom').addEventListener('change', () => { of.from = $('#oFrom').value; reloadOrders(); });
  $('#oTo').addEventListener('change', () => { of.to = $('#oTo').value; reloadOrders(); });
  $('#statusChips').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    of.status = c.dataset.s; reloadOrders();
  });
  $('#oMore').addEventListener('click', () => loadOrders(false));
  $('#csvBtn').addEventListener('click', exportCsv);
  initMoney({ api, toast, busy, handle, confirmBox, settings: () => settings, refreshOrder, reload: reloadOrders });
  reloadOrders();
}
async function renderChips() {
  const keys = ['all', ...Object.keys(STATUS), 'due'];
  const paint = counts => {
    $('#statusChips').innerHTML = keys.map((k, i) => `<button type="button" class="chip" data-s="${k}" aria-pressed="${of.status === k}">
      ${k === 'all' ? 'الكل' : k === 'due' ? 'عليه فلوس' : STATUS[k]}${counts ? `<span class="n">${formatNumber(counts[i])}</span>` : ''}</button>`).join('');
  };
  paint(null);
  try { paint(await Promise.all(keys.map(k => api.countOrders(filterArgs(k))))); } catch { /* العدد مش ضروري */ }
}
function reloadOrders() { renderChips(); loadOrders(true); loadMoney(); }
async function refreshOrder(id) {
  const o = await api.getOrder(id), card = document.querySelector(`.order[data-id="${CSS.escape(id)}"]`);
  if (o && card) card.outerHTML = orderHTML(o);
  renderChips();
}
async function loadOrders(reset) {
  if (oBusy) return;
  oBusy = true;
  const list = $('#olist');
  if (reset) { oOffset = 0; list.innerHTML = '<div class="sk"></div><div class="sk"></div><div class="sk"></div>'; }
  busy($('#oMore'), true);
  try {
    const rows = await api.listOrders(filterArgs(), oOffset, PAGE);
    if (reset) list.innerHTML = '';
    oOffset += rows.length;
    list.insertAdjacentHTML('beforeend', rows.map(orderHTML).join(''));
    if (reset && !rows.length) list.innerHTML = `<div class="empty"><b>مفيش طلبات</b>${of.q || of.from || of.to ? 'جرّب تغيّر البحث أو التاريخ' : of.status === 'new' ? 'كل الطلبات الجديدة اتعاملت معاها 👌' : ''}</div>`;
    $('#oMore').hidden = rows.length < PAGE;
  } catch (e) { handle(e); if (reset) list.innerHTML = '<div class="empty"><b>مش قادرين نحمّل الطلبات</b></div>'; }
  finally { busy($('#oMore'), false); oBusy = false; }
}
function waLink(o) {
  const msg = `أهلاً ${o.customer_name}، معاك ${settings.store_name} بخصوص طلبك رقم #${o.order_no}`;
  return `https://wa.me/2${o.phone.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;
}
function orderHTML(o, fresh) {
  const items = [...(o.order_items || [])].sort((a, b) => ((GRADE[a.grade_id] || {}).order ?? 99) - ((GRADE[b.grade_id] || {}).order ?? 99) || a.book_name.localeCompare(b.book_name, 'ar'));
  return `<article class="order${fresh ? ' fresh' : ''}" data-id="${esc(o.id)}" data-status="${esc(o.status)}">
    <div class="o-top">
      <div class="o-no">#${esc(o.order_no)}</div>
      <div class="o-who"><b>${esc(o.customer_name)}</b>
        <div class="ph"><a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>
          <a class="wa-l" href="${esc(waLink(o))}" target="_blank" rel="noopener">${SVG.wa}واتساب</a></div></div>
      <div class="o-meta"><span class="tot">${o.total ? formatPrice(o.total) : 'السعر قريباً'}</span><time datetime="${esc(o.created_at)}" title="${esc(fmtDate(o.created_at))}">${esc(ago(o.created_at))}</time></div>
    </div>
    <ul class="o-items">${items.map(i => `<li><span class="g" style="${stageVars(i.grade_id)}">${esc((GRADE[i.grade_id] || {}).short || i.grade_id)}</span>
      <span>${esc(i.book_name)}</span><span class="q">× ${esc(i.qty)} · ${formatNumber(i.unit_price * i.qty)}</span></li>`).join('')}</ul>
    ${moneyHTML(o)}
    <div class="o-bottom">
      <label class="sr" for="st-${esc(o.id)}">حالة الطلب</label>
      <select id="st-${esc(o.id)}" data-f="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === o.status ? ' selected' : ''}>${v}</option>`).join('')}</select>
      <label class="sr" for="nt-${esc(o.id)}">ملاحظة</label>
      <input id="nt-${esc(o.id)}" class="note" data-f="note" maxlength="300" placeholder="ملاحظة (مش بتظهر للزبون)" value="${esc(o.admin_note || '')}">
      <span class="saved" aria-live="polite"></span>
    </div>
  </article>`;
}
$('#olist').addEventListener('change', async e => {
  const f = e.target.dataset.f;
  if (!f) return;
  const card = e.target.closest('.order'), id = card.dataset.id, saved = card.querySelector('.saved');
  const patch = f === 'status' ? { status: e.target.value } : { admin_note: e.target.value.trim() || null };
  e.target.disabled = true;
  try {
    await api.updateOrder(id, patch);
    saved.textContent = 'اتحفظ ✓';
    setTimeout(() => { saved.textContent = ''; }, 2000);
    if (f === 'status') {
      card.dataset.status = patch.status;
      if (loaded.has('customers')) reloadCustomers();   // التسليم بيحوّل صاحب الرقم لعميل
      renderChips(); loadMoney();
      if (['all', 'due'].includes(of.status)) await refreshOrder(id);
      else if (of.status !== patch.status) {
        toast(`الطلب اتنقل لـ "${STATUS[patch.status]}"`, { action: 'تراجع', onAction: async () => { await api.updateOrder(id, { status: of.status }); reloadOrders(); if (loaded.has('customers')) reloadCustomers(); } });
        card.style.transition = 'opacity .3s'; card.style.opacity = '0';
        setTimeout(() => { card.remove(); oOffset--; }, 300);
      }
    }
  } catch (x) { handle(x); }
  finally { e.target.disabled = false; }
});

/* تنبيه الطلبات الجديدة لحظياً */
let stopRealtime = null, newCount = 0;
const baseTitle = document.title;
function startRealtime() {
  stopRealtime && stopRealtime();
  stopRealtime = api.onNewOrder(async id => {
    let o;
    try { o = await api.getOrder(id); } catch { return; }
    if (!o) return;
    chime();
    const seen = tab === 'orders' && document.visibilityState === 'visible';
    if (!seen) { newCount++; $('#newBadge').hidden = false; $('#newBadge').textContent = newCount; document.title = `(${newCount}) ${baseTitle}`; }
    toast(`طلب جديد #${o.order_no} — ${o.customer_name} (${formatPrice(o.total)})`, { type: 'new', ms: 8000, action: 'عرض', onAction: () => go('orders') });
    if (loaded.has('orders') && ['all', 'new'].includes(of.status) && !of.q && !of.to) {
      $('#olist .empty')?.remove();
      $('#olist').insertAdjacentHTML('afterbegin', orderHTML(o, true));
      oOffset++;
    }
    if (loaded.has('orders')) { renderChips(); loadMoney(); }
  });
}
function clearNew() { newCount = 0; $('#newBadge').hidden = true; document.title = baseTitle; }
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') hiddenAt = Date.now();
  // التطبيق رجع قدامك بعد فترة: ممكن تكون فاتتنا طلبات وهو نايم
  else if (hiddenAt && Date.now() - hiddenAt > 60000 && !$('#app').hidden && loaded.has('orders') && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) reloadOrders();
  if (document.visibilityState === 'visible' && tab === 'orders' && !$('#app').hidden) { clearNew(); if (loaded.has('orders')) renderChips(); }
});
$('#simulate').addEventListener('click', () => api.simulateOrder && api.simulateOrder());

/* تصدير CSV (بيفتح في Excel بالعربي صح) */
async function exportCsv() {
  const btn = $('#csvBtn');
  busy(btn, true, 'جاري التجهيز…');
  try {
    const all = [];
    for (let off = 0; off < 20000; off += 500) {
      const rows = await api.listOrders(filterArgs(), off, 500);
      all.push(...rows);
      if (rows.length < 500) break;
    }
    if (!all.length) return toast('مفيش طلبات للتصدير بالفلتر ده.');
    // أي خانة تبدأ بـ = + - @ بتتقري كمعادلة في Excel، فبنحط قبلها '
    const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ['رقم الطلب', 'التاريخ', 'الاسم', 'الهاتف', 'الحالة', 'الإجمالي', 'المدفوع', 'الفاضل', 'عدد الكتب', 'الكتب', 'ملاحظة'];
    const lines = all.map(o => {
      const items = (o.order_items || []).map(i => `${(GRADE[i.grade_id] || {}).short || i.grade_id} ${i.book_name} ×${i.qty}`).join(' | ');
      const n = (o.order_items || []).reduce((s, i) => s + i.qty, 0);
      const d = new Date(o.created_at);
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      // التليفون: ="010..." عشان Excel مايشيلش الصفر اللي في الأول (الرقم أرقام بس)
      return [cell(o.order_no), cell(date), cell(o.customer_name), `="${String(o.phone).replace(/\D/g, '')}"`, cell(STATUS[o.status] || o.status), cell(o.total), cell(o.paid || 0), cell(o.total - (o.paid || 0)), cell(n), cell(items), cell(o.admin_note || '')].join(',');
    });
    const blob = new Blob(['\uFEFF' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`اتصدّر ${formatNumber(all.length)} طلب`);
  } catch (e) { handle(e); }
  finally { busy(btn, false); }
}

/* ===================== الكتب ===================== */
let bGrade = 'grade1', bq = '';
const selected = new Set();
async function initBooks() {
  $('#blist').innerHTML = '<div class="sk"></div><div class="sk"></div>';
  try { books = await api.listBooks(); } catch (e) { handle(e); $('#blist').innerHTML = '<div class="empty"><b>مش قادرين نحمّل الكتب</b></div>'; return; }
  renderGPick(); renderBooks();
}
const gradeBooks = gid => books.filter(b => b.grade_id === gid).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ar'));
function renderGPick() {
  $('#gpick').innerHTML = STAGES.map(s => `<div class="stg" style="--c:var(--${s.id});--s:var(--${s.id}-soft)">${GRADES.filter(g => g.stage === s.id).map(g => {
    const n = books.filter(b => b.grade_id === g.id).length;
    return `<button type="button" role="tab" data-g="${g.id}" aria-selected="${g.id === bGrade && !bq}">${esc(g.label)}<span class="n">${n}</span></button>`;
  }).join('')}</div>`).join('');
}
$('#gpick').addEventListener('click', e => {
  const b = e.target.closest('button[data-g]'); if (!b) return;
  bGrade = b.dataset.g; bq = ''; $('#bq').value = '';
  selected.clear(); renderGPick(); renderBooks();
});
$('#bq').addEventListener('input', debounce(() => { bq = $('#bq').value.trim(); renderGPick(); renderBooks(); }, 200));

function thumb(b) {
  return b.image_url ? `<img src="${esc(b.image_url)}" alt="" loading="lazy">` : esc((GRADE[b.grade_id] || {}).short || '');
}
function renderBooks() {
  const list = bq
    ? books.filter(b => foldArabic(b.name).includes(foldArabic(bq))).sort((a, b) => (GRADE[a.grade_id]?.order ?? 99) - (GRADE[b.grade_id]?.order ?? 99) || a.sort_order - b.sort_order)
    : gradeBooks(bGrade);
  $('#blist').innerHTML = list.length ? list.map((b, i) => `<div class="brow${b.is_active ? '' : ' off'}" data-id="${esc(b.id)}" style="${stageVars(b.grade_id)}">
      <input type="checkbox" class="sel" aria-label="تحديد ${esc(b.name)}"${selected.has(b.id) ? ' checked' : ''}>
      <div class="bthumb">${thumb(b)}</div>
      <div class="bn">${esc(b.name)}<small>${bq ? esc(GRADE[b.grade_id]?.label || '') + ' · ' : ''}${b.kind === 'package' ? 'باكدج · ' : ''}${b.price == null ? 'قريباً' : ''}${b.is_offer ? ' · عرض محدود' : ''}</small></div>
      <label class="bprice"><span class="sr">سعر ${esc(b.name)}</span><input type="number" inputmode="numeric" min="0" step="1" data-f="price" value="${b.price ?? ''}" placeholder="قريباً"><span>جنيه</span></label>
      <div class="bact">
        ${bq ? '' : `<button type="button" class="icon-btn" data-a="up" aria-label="لفوق"${i === 0 ? ' disabled' : ''}>${SVG.up}</button>
        <button type="button" class="icon-btn" data-a="down" aria-label="لتحت"${i === list.length - 1 ? ' disabled' : ''}>${SVG.down}</button>`}
        <button type="button" class="icon-btn" data-a="vis" aria-label="${b.is_active ? 'إخفاء' : 'إظهار'} ${esc(b.name)}" title="${b.is_active ? 'ظاهر — دوس للإخفاء' : 'مخفي — دوس للإظهار'}">${b.is_active ? SVG.eye : SVG.eyeOff}</button>
        <button type="button" class="icon-btn" data-a="edit" aria-label="تعديل ${esc(b.name)}">${SVG.edit}</button>
      </div></div>`).join('')
    : `<div class="empty"><b>${bq ? 'مفيش نتايج' : 'مفيش كتب في الصف ده'}</b>${bq ? '' : 'دوس "+ كتاب جديد" عشان تضيف'}</div>`;
  updateBulk();
}
function updateBulk() {
  // التحديد بيفضل للكتب الموجودة بس
  [...selected].forEach(id => { if (!books.some(b => b.id === id)) selected.delete(id); });
  $('#bulk').hidden = !selected.size;
  $('#bulkN').textContent = `${selected.size} محدد`;
}
const bookOf = el => books.find(b => b.id === el.closest('.brow').dataset.id);

$('#blist').addEventListener('change', async e => {
  if (e.target.classList.contains('sel')) {
    const id = e.target.closest('.brow').dataset.id;
    e.target.checked ? selected.add(id) : selected.delete(id);
    return updateBulk();
  }
  if (e.target.dataset.f !== 'price') return;
  const b = bookOf(e.target), v = e.target.value.trim();
  const price = v === '' ? null : Number(v);
  if (price !== null && (!Number.isInteger(price) || price < 0 || price > 100000)) { toast('السعر لازم يكون رقم صحيح.', { type: 'err' }); e.target.value = b.price ?? ''; return; }
  if (price === b.price) return;
  try {
    Object.assign(b, await api.updateBook(b.id, { price }));
    e.target.classList.add('ok'); setTimeout(() => e.target.classList.remove('ok'), 1200);
    e.target.closest('.brow').querySelector('.bn small').textContent = (b.kind === 'package' ? 'باكدج · ' : '') + (b.price == null ? 'قريباً' : '') + (b.is_offer ? ' · عرض محدود' : '');
  } catch (x) { handle(x); e.target.value = b.price ?? ''; }
});
// Enter في خانة السعر = حفظ
$('#blist').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.f === 'price') e.target.blur(); });

$('#blist').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-a]'); if (!btn) return;
  const b = bookOf(btn), a = btn.dataset.a;
  if (a === 'edit') return openBook(b);
  if (a === 'vis') {
    btn.disabled = true;
    try { Object.assign(b, await api.updateBook(b.id, { is_active: !b.is_active })); renderBooks(); toast(b.is_active ? `"${b.name}" بقى ظاهر للزباين` : `"${b.name}" اتخفى من الموقع`); }
    catch (x) { handle(x); btn.disabled = false; }
    return;
  }
  // ترتيب: نبدّل مع اللي جنبه ونعيد ترقيم الصف كله (10، 20، 30…)
  const list = gradeBooks(b.grade_id), i = list.indexOf(b), j = a === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  const changes = [];
  list.forEach((x, k) => { const so = (k + 1) * 10; if (x.sort_order !== so) { x.sort_order = so; changes.push(x); } });
  renderBooks();
  const moved = $(`#blist [data-id="${CSS.escape(b.id)}"] [data-a="${a}"]`);
  (moved && !moved.disabled ? moved : $(`#blist [data-id="${CSS.escape(b.id)}"] [data-a="edit"]`))?.focus();
  try { await Promise.all(changes.map(x => api.updateBook(x.id, { sort_order: x.sort_order }))); }
  catch (x) { handle(x); initBooks(); }
});

/* ----- نافذة الكتاب + الصورة ----- */
let editing = null, img = null;   // img: { src, rotate, crop, canvas } أو { remove: true }
const gradeOptions = sel => GRADES.map(g => `<option value="${g.id}"${g.id === sel ? ' selected' : ''}>${esc(g.label)}</option>`).join('');
function syncKind() {
  const pkg = $('#bKind').value === 'package';
  $('#themeField').hidden = !pkg;
  $('#descField').hidden = !pkg;
}
$('#bKind').addEventListener('change', syncKind);
$('#addBook').addEventListener('click', () => openBook(null));

function openBook(b) {
  editing = b; img = null;
  $('#bookTitle').textContent = b ? 'تعديل كتاب' : 'كتاب جديد';
  $('#bName').value = b ? b.name : '';
  $('#bGrade').innerHTML = gradeOptions(b ? b.grade_id : bGrade);
  $('#bPrice').value = b && b.price != null ? b.price : '';
  $('#bKind').value = b ? b.kind : 'book';
  $('#bTheme').value = (b && b.theme) || 'math';
  $('#bDesc').value = (b && b.description) || '';
  $('#bActive').checked = b ? b.is_active : true;
  $('#bOffer').checked = b ? b.is_offer : false;
  $('#bDelete').hidden = !b;
  $('#bookErr').textContent = '';
  $('#imgFile').value = '';
  syncKind(); paintImg();
  $('#bookDlg').showModal();
  $('#bName').focus();
}
function paintImg() {
  const prev = $('#imgPrev');
  const current = editing && editing.image_url;
  $('#imgOpts').hidden = !(img && img.src);
  $('#imgDel').hidden = !((img && img.src) || (current && !(img && img.remove)));
  if (img && img.src) {
    const { canvas, autoCropped } = renderCover(img.src, img);
    img.canvas = canvas;
    prev.replaceChildren(canvas);
    $('#imgInfo').textContent = img.crop ? (autoCropped ? 'اتقصّت الخلفية تلقائياً. لو القص مش مظبوط شيل علامة القص التلقائي.' : 'مالقيناش خلفية سادة نقصّها، فالصورة زي ما هي.') : 'من غير قص.';
  } else if (current && !(img && img.remove)) {
    prev.innerHTML = `<img src="${esc(current)}" alt="">`;
    $('#imgInfo').textContent = 'الصورة الحالية. اختار صورة جديدة لو عاوز تغيّرها.';
  } else {
    prev.textContent = 'مفيش صورة — هيظهر غلاف ملوّن بلون المرحلة';
    $('#imgInfo').textContent = 'صوّر الغلاف بالموبايل على أي سطح سادة. الصورة بتتظبط لوحدها (قص + مقاس موحّد + ضغط).';
  }
}
$('#imgFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  if (f.size > 25 * 1024 * 1024) { toast('الصورة كبيرة جداً (أكتر من 25 ميجا).', { type: 'err' }); return; }
  try { img = { src: await loadImage(f), rotate: 0, crop: true }; $('#imgCrop').checked = true; paintImg(); }
  catch { toast('مش قادرين نقرا الصورة دي. جرّب صورة JPG أو PNG.', { type: 'err' }); }
});
$('#imgCrop').addEventListener('change', e => { img.crop = e.target.checked; paintImg(); });
$('#imgRot').addEventListener('click', () => { img.rotate = (img.rotate + 90) % 360; paintImg(); });
$('#imgDel').addEventListener('click', () => { img = { remove: true }; $('#imgFile').value = ''; paintImg(); });

$('#bookForm').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#bookErr'); err.textContent = '';
  const name = $('#bName').value.trim().replace(/\s+/g, ' ');
  const pv = $('#bPrice').value.trim(), price = pv === '' ? null : Number(pv);
  if (!name) { err.textContent = 'اكتب اسم الكتاب.'; return $('#bName').focus(); }
  if (price !== null && (!Number.isInteger(price) || price < 0)) { err.textContent = 'السعر لازم يكون رقم صحيح من غير كسور.'; return $('#bPrice').focus(); }
  const kind = $('#bKind').value, grade_id = $('#bGrade').value;
  const row = {
    name, grade_id, price, kind,
    theme: kind === 'package' ? $('#bTheme').value : null,
    description: kind === 'package' ? ($('#bDesc').value.trim() || null) : null,
    is_active: $('#bActive').checked, is_offer: $('#bOffer').checked,
  };
  const btn = $('#bSave');
  busy(btn, true, 'جاري الحفظ…');
  const oldUrl = editing && editing.image_url;
  let newUrl = null;
  try {
    if (img && img.canvas) {
      const blob = await toWebp(img.canvas);
      newUrl = await api.uploadImage(blob, `${grade_id}/${crypto.randomUUID()}`);
      row.image_url = newUrl;
    } else if (img && img.remove) row.image_url = null;

    if (editing) {
      if (editing.grade_id !== grade_id) row.sort_order = Math.max(0, ...gradeBooks(grade_id).map(x => x.sort_order)) + 10;
      Object.assign(editing, await api.updateBook(editing.id, row));
    } else {
      row.sort_order = Math.max(0, ...gradeBooks(grade_id).map(x => x.sort_order)) + 10;
      books.push(...await api.insertBooks([row]));
    }
    // الصورة القديمة اتشالت أو اتبدلت → نمسحها من التخزين
    if (oldUrl && (newUrl || (img && img.remove))) api.removeImage(oldUrl).catch(() => {});
    $('#bookDlg').close();
    toast(editing ? 'اتحفظ ✓' : `"${name}" اتضاف`);
    if (!bq) bGrade = grade_id;
    renderGPick(); renderBooks();
  } catch (x) {
    if (newUrl) api.removeImage(newUrl).catch(() => {});
    err.textContent = errText(x);
  } finally { busy(btn, false); }
});
$('#bDelete').addEventListener('click', async () => {
  const b = editing;
  if (!await confirmBox(`هتمسح "${b.name}" نهائياً. الطلبات القديمة هتفضل محتفظة باسمه وسعره. لو عاوز توقفه مؤقتاً استخدم الإخفاء بدل المسح.`, 'امسح')) return;
  try {
    await api.deleteBook(b.id);
    if (b.image_url) api.removeImage(b.image_url).catch(() => {});
    books = books.filter(x => x !== b);
    $('#bookDlg').close();
    toast(`"${b.name}" اتمسح`);
    renderGPick(); renderBooks();
  } catch (x) { $('#bookErr').textContent = errText(x); }
});

/* ----- تحديد جماعي ----- */
$('#bulk').addEventListener('click', async e => {
  const a = e.target.closest('[data-bulk]')?.dataset.bulk; if (!a) return;
  if (a === 'clear') { selected.clear(); return renderBooks(); }
  if (a === 'copy') {
    const firstGrade = books.find(b => selected.has(b.id))?.grade_id;
    $('#copyGrade').innerHTML = gradeOptions(GRADES[Math.min(GRADES.length - 1, (GRADE[firstGrade]?.order ?? 0) + 1)].id);
    $('#copyInfo').textContent = `هتنسخ ${selected.size} ${selected.size === 1 ? 'كتاب' : 'كتب'}. الكتب اللي اسمها موجود في الصف ده هتتخطى.`;
    $('#copyErr').textContent = '';
    return $('#copyDlg').showModal();
  }
  const ids = [...selected], is_active = a === 'show';
  try {
    await api.updateBooks(ids, { is_active });
    books.filter(b => selected.has(b.id)).forEach(b => { b.is_active = is_active; });
    toast(`${ids.length} ${is_active ? 'اتظهروا' : 'اتخفوا'}`);
    selected.clear(); renderBooks();
  } catch (x) { handle(x); }
});
$('#copyForm').addEventListener('submit', async e => {
  e.preventDefault();
  const target = $('#copyGrade').value, withPrice = $('#copyPrice').checked;
  const src = books.filter(b => selected.has(b.id)).sort((a, b) => (GRADE[a.grade_id].order - GRADE[b.grade_id].order) || a.sort_order - b.sort_order);
  // نتخطى الأسماء الموجودة في الصف، وكمان أي اسم متكرر جوه التحديد نفسه
  const existing = new Set(gradeBooks(target).map(b => b.name));
  const todo = [];
  for (const b of src) if (!existing.has(b.name)) { existing.add(b.name); todo.push(b); }
  const skipped = src.length - todo.length;
  if (!todo.length) { $('#copyErr').textContent = 'كل الكتب دي موجودة بالفعل في الصف ده.'; return; }
  let so = Math.max(0, ...gradeBooks(target).map(x => x.sort_order));
  const rows = todo.map(b => ({
    grade_id: target, name: b.name, price: withPrice ? b.price : null, image_url: b.image_url,
    kind: b.kind, theme: b.theme, description: b.description, is_offer: b.is_offer, is_active: b.is_active, sort_order: (so += 10),
  }));
  const btn = e.submitter || $('#copyForm button[type=submit]');
  busy(btn, true);
  try {
    books.push(...await api.insertBooks(rows));
    $('#copyDlg').close();
    selected.clear();
    toast(`اتنسخ ${rows.length} لـ ${GRADE[target].label}${skipped ? ` (اتخطّى ${skipped} موجودين)` : ''}`, { action: 'روح للصف', onAction: () => { bGrade = target; bq = ''; $('#bq').value = ''; renderGPick(); renderBooks(); } });
    renderGPick(); renderBooks();
  } catch (x) { $('#copyErr').textContent = errText(x); }
  finally { busy(btn, false); }
});

/* ===================== تقرير التجهيز ===================== */
const prepSt = new Set(['new', 'contacted']);
let prepRows = [];
let prepInit = false;
async function runPrep() {
  if (!prepInit) {
    prepInit = true;
    $('#prepStatus').addEventListener('click', e => {
      const c = e.target.closest('.chip'); if (!c) return;
      prepSt.has(c.dataset.s) ? prepSt.delete(c.dataset.s) : prepSt.add(c.dataset.s);
      runPrep();
    });
    $('#pFrom').addEventListener('change', runPrep);
    $('#pTo').addEventListener('change', runPrep);
    $('#prepPrint').addEventListener('click', () => print());
    $('#prepCopy').addEventListener('click', copyPrep);
  }
  $('#prepStatus').innerHTML = Object.entries(STATUS).map(([k, v]) => `<button type="button" class="chip" data-s="${k}" aria-pressed="${prepSt.has(k)}">${prepSt.has(k) ? '✓ ' : ''}${v}</button>`).join('');
  const out = $('#prepOut');
  if (!prepSt.size) { out.innerHTML = '<div class="empty"><b>اختار حالة واحدة على الأقل</b></div>'; return; }
  out.innerHTML = '<div class="sk"></div>';
  try {
    if (!books.length) books = await api.listBooks().catch(() => []);
    prepRows = await api.prepReport([...prepSt], dayStart($('#pFrom').value), dayEnd($('#pTo').value));
  } catch (e) { handle(e); out.innerHTML = ''; return; }
  const sortOf = id => books.find(b => b.id === id)?.sort_order ?? 1e9;
  const groups = GRADES.map(g => ({ g, rows: prepRows.filter(r => r.grade_id === g.id).sort((a, b) => sortOf(a.book_id) - sortOf(b.book_id) || a.book_name.localeCompare(b.book_name, 'ar')) })).filter(x => x.rows.length);
  if (!groups.length) { out.innerHTML = '<div class="empty"><b>مفيش طلبات بالفلتر ده</b></div>'; return; }
  const total = prepRows.reduce((s, r) => s + Number(r.total_qty), 0);
  out.innerHTML = groups.map(({ g, rows }) => `<section class="prep-g" style="${stageVars(g.id)}">
      <h3>${esc(g.label)} <span class="sum">${formatNumber(rows.reduce((s, r) => s + Number(r.total_qty), 0))} نسخة</span></h3>
      <table><thead><tr><th>الكتاب</th><th class="n">النسخ</th><th class="n">طلبات</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${esc(r.book_name)}</td><td class="n">${formatNumber(r.total_qty)}</td><td class="o">${formatNumber(r.orders_count)}</td></tr>`).join('')}</tbody></table>
    </section>`).join('') + `<div class="prep-total"><span>إجمالي النسخ</span><span>${formatNumber(total)}</span></div>`;
}
async function copyPrep() {
  if (!prepRows.length) return toast('مفيش بيانات للنسخ.');
  const lines = [`تقرير التجهيز — ${new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium' }).format(new Date())}`, `(${[...prepSt].map(s => STATUS[s]).join(' + ')})`, ''];
  for (const g of GRADES) {
    const rows = prepRows.filter(r => r.grade_id === g.id);
    if (!rows.length) continue;
    rows.forEach(r => lines.push(`${g.short} — ${r.book_name} × ${r.total_qty}`));
    lines.push('');
  }
  const text = lines.join('\n').trim();
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast('اتنسخ ✓ تقدر تلزقه في واتساب');
}

/* ===================== الإعدادات ===================== */
function renderSettings() {
  const s = settings, chk = k => (s[k] === 'true' ? ' checked' : '');
  const f = (k, label, extra = '', hint = '') => `<div class="field"><label for="s-${k}">${label}</label>
    <input id="s-${k}" name="${k}" value="${esc(s[k] ?? '')}" ${extra}>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  $('#setForm').innerHTML = `
    <div class="big-switch${s.orders_open === 'false' ? ' off' : ''}" id="openBox">
      <div><b id="openTxt">${s.orders_open === 'false' ? 'استقبال الطلبات متوقف' : 'استقبال الطلبات شغال'}</b>
      <p>لو وقفته، الزباين يقدروا يتصفحوا الكتب بس مش هيقدروا يحجزوا.</p></div>
      <label class="sw"><input type="checkbox" id="s-orders_open"${chk('orders_open')}><span></span><span class="sr">استقبال الطلبات</span></label>
    </div>
    <div class="card"><h2>بيانات المحل</h2>
      ${f('store_name', 'اسم المحل', 'maxlength="60" required')}
      ${f('slogan', 'الشعار', 'maxlength="80"')}
      <div class="two">
        ${f('contact_phone', 'رقم التليفون (بيظهر في آخر الصفحة)', 'inputmode="tel" dir="ltr" maxlength="20"')}
        ${f('whatsapp_number', 'رقم الواتساب', 'inputmode="tel" dir="ltr" maxlength="20"', 'بالكود الدولي، مثال: 201026465145')}
      </div>
    </div>
    <div class="card"><h2>الصفحة الرئيسية</h2>
      ${f('hero_title', 'العنوان الكبير', 'maxlength="80"', 'الكلمة اللي بين نجمتين *كده* بيتحط تحتها خط ذهبي.')}
      <div class="field"><label for="s-hero_subtitle">الوصف تحت العنوان</label><textarea id="s-hero_subtitle" name="hero_subtitle" maxlength="220">${esc(s.hero_subtitle)}</textarea></div>
    </div>
    <div class="card"><h2>شريط الإعلان</h2>
      <div class="toggles"><label class="sw"><input type="checkbox" name="announcement_enabled"${chk('announcement_enabled')}><span></span> إظهار الشريط فوق الصفحة</label></div>
      ${f('announcement_text', 'نص الإعلان', 'maxlength="140"')}
    </div>
    <div class="card" id="msgCard"><h2>رسالة تأكيد الطلب</h2>
      <p class="hint">دي الرسالة اللي الزبون بيشوفها بعد ما يحجز. تقدر تحط المتغيرات دي في أي نص، وهتتبدل لوحدها لكل طلب
        (دوس عليها عشان تتحط مكان المؤشر):</p>
      <div class="vars">${TPL_VARS.map(([v, d]) => `<button type="button" class="chip" data-var="${esc(v)}">${esc(v)} <small>${esc(d)}</small></button>`).join('')}</div>
      <div class="msg-grid">
        <div class="msg-fields">
          ${f('success_title', 'العنوان', 'maxlength="80" data-tpl')}
          ${ta('success_message', 'الرسالة', 400)}
          <h3>مربع الدفع بإنستاباي</h3>
          <div class="toggles"><label class="sw"><input type="checkbox" name="instapay_enabled"${chk('instapay_enabled')}><span></span> إظهار بيانات التحويل</label></div>
          <div class="two">
            ${f('instapay_number', 'رقم إنستاباي', 'inputmode="tel" dir="ltr" maxlength="20"')}
            ${f('instapay_name', 'باسم', 'maxlength="60"')}
          </div>
          ${f('instapay_title', 'عنوان مربع الدفع', 'maxlength="120" data-tpl')}
          ${ta('instapay_note', 'تعليمات تحت الرقم', 300)}
          ${ta('instapay_wa_text', 'رسالة الواتساب الجاهزة (لما الزبون يدوس "ابعت صورة التحويل")', 300)}
          <button type="button" class="link" id="msgReset">رجّع النصوص الأصلية</button>
        </div>
        <div class="msg-prev" aria-label="معاينة الرسالة">
          <span class="prev-label">معاينة (طلب تجريبي)</span>
          <div class="phone"><div class="success" id="msgPrev"></div></div>
        </div>
      </div>
    </div>
    <div class="card" id="priceCard"><h2>رسالة "الأسعار نزلت"</h2>
      <p class="hint">بتتبعت على واتساب من قسم الطلبات للي حجزوا قبل الأسعار. دوس على أي متغير عشان يتحط مكان المؤشر:</p>
      <div class="vars">${[...TPL_VARS, ['{الكتب}', 'الكتب وأسعارها'], ['{بيانات_التحويل}', 'رقم إنستاباي والاسم']].map(([v, d]) => `<button type="button" class="chip" data-var="${esc(v)}">${esc(v)} <small>${esc(d)}</small></button>`).join('')}</div>
      <div class="field"><label for="s-price_msg">الرسالة</label><textarea id="s-price_msg" name="price_msg" maxlength="900" rows="9">${esc(s.price_msg)}</textarea></div>
      <button type="button" class="link" id="priceReset">رجّع النص الأصلي</button>
    </div>
    <div class="card"><h2>زرار الواتساب</h2>
      <div class="toggles"><label class="sw"><input type="checkbox" name="show_whatsapp_button"${chk('show_whatsapp_button')}><span></span> إظهار زرار "استفسار على واتساب" في الموقع</label></div>
    </div>
    <div class="ferr" id="setErr" role="alert"></div>
    <div class="save-bar"><button class="btn primary" type="submit" id="setSave">حفظ التعديلات</button></div>`;
  paintPreview();
}

/* ----- رسالة التأكيد: متغيرات + معاينة مباشرة ----- */
const TPL_VARS = [['{رقم_الطلب}', 'مثلاً #128'], ['{المبلغ}', 'إجمالي الطلب'], ['{الاسم}', 'اسم الزبون']];
const MSG_KEYS = ['success_title', 'success_message', 'instapay_title', 'instapay_note', 'instapay_wa_text'];
function ta(k, label, max) {
  return `<div class="field"><label for="s-${k}">${label}</label><textarea id="s-${k}" name="${k}" maxlength="${max}" rows="2" data-tpl>${esc(settings[k] ?? '')}</textarea></div>`;
}
function formSettings() {
  const fd = new FormData($('#setForm')), o = { ...settings };
  for (const [k, v] of fd.entries()) o[k] = String(v);
  ['instapay_enabled', 'announcement_enabled', 'show_whatsapp_button'].forEach(k => { o[k] = String(fd.has(k)); });
  return o;
}
function paintPreview() {
  const box = $('#msgPrev');
  if (box) box.innerHTML = successHTML(formSettings(), { orderNo: 128, total: 355, name: 'أحمد محمد' });
}
let lastTpl = null;
$('#setForm').addEventListener('focusin', e => { if (e.target.hasAttribute('data-tpl')) lastTpl = e.target; });
$('#setForm').addEventListener('input', debounce(paintPreview, 120));
$('#setForm').addEventListener('click', e => {
  const chip = e.target.closest('[data-var]');
  if (chip) {
    const el = chip.closest('#priceCard') ? $('#s-price_msg') : lastTpl || $('#s-success_message');
    const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
    el.value = el.value.slice(0, a) + chip.dataset.var + el.value.slice(b);
    el.focus();
    el.setSelectionRange(a + chip.dataset.var.length, a + chip.dataset.var.length);
    return paintPreview();
  }
  if (e.target.id === 'priceReset') {
    $('#s-price_msg').value = DEFAULT_SETTINGS.price_msg;
    return toast('رجع النص الأصلي — دوس "حفظ التعديلات" عشان يتطبق');
  }
  if (e.target.id === 'msgReset') {
    MSG_KEYS.forEach(k => { $('#s-' + k).value = DEFAULT_SETTINGS[k]; });
    paintPreview();
    toast('رجعت النصوص الأصلية — دوس "حفظ التعديلات" عشان تتطبق');
  }
});
// زرار استقبال الطلبات بيتحفظ فوراً (أهم إعداد، مايستناش زرار الحفظ)
$('#setForm').addEventListener('change', async e => {
  if (e.target.id !== 's-orders_open') return;
  const on = e.target.checked;
  if (!on && !await confirmBox('هتوقف استقبال الطلبات؟ الزباين مش هيقدروا يحجزوا لحد ما ترجّعه.', 'وقّف')) { e.target.checked = true; return; }
  e.target.disabled = true;
  try {
    await api.saveSettings({ orders_open: String(on) });
    settings.orders_open = String(on);
    $('#openBox').classList.toggle('off', !on);
    $('#openTxt').textContent = on ? 'استقبال الطلبات شغال' : 'استقبال الطلبات متوقف';
    $('#closedBar').hidden = on;
    toast(on ? 'استقبال الطلبات اشتغل ✓' : 'استقبال الطلبات اتوقف');
  } catch (x) { handle(x); e.target.checked = !on; }
  finally { e.target.disabled = false; }
});
$('#setForm').addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(e.target), err = $('#setErr');
  err.textContent = '';
  const v = k => String(fd.get(k) ?? '').trim();
  const out = {
    store_name: v('store_name'), slogan: v('slogan'), hero_title: v('hero_title'), hero_subtitle: v('hero_subtitle'),
    announcement_text: v('announcement_text'),
    announcement_enabled: String(fd.has('announcement_enabled')), show_whatsapp_button: String(fd.has('show_whatsapp_button')),
    contact_phone: normalizePhone(v('contact_phone')),
    instapay_enabled: String(fd.has('instapay_enabled')),
    instapay_number: normalizePhone(v('instapay_number')),
    instapay_name: v('instapay_name'),
    ...Object.fromEntries(MSG_KEYS.map(k => [k, v(k)])),
    price_msg: v('price_msg').replace(/\r\n/g, '\n') || DEFAULT_SETTINGS.price_msg,
    whatsapp_number: v('whatsapp_number').replace(/[^\d]/g, '').replace(/^00/, '').replace(/^0(?=1)/, '20'),
  };
  if (!out.store_name) { err.textContent = 'اكتب اسم المحل.'; return $('#s-store_name').focus(); }
  if (out.contact_phone && !isValidPhone(out.contact_phone) && !/^0\d{8,10}$/.test(out.contact_phone)) { err.textContent = 'رقم التليفون مش مظبوط.'; return $('#s-contact_phone').focus(); }
  if (out.show_whatsapp_button === 'true' && !/^20\d{10}$/.test(out.whatsapp_number)) { err.textContent = 'رقم الواتساب لازم يكون بالكود الدولي، مثال: 201026465145'; return $('#s-whatsapp_number').focus(); }
  if (out.instapay_enabled === 'true' && !isValidPhone(out.instapay_number)) { err.textContent = 'رقم إنستاباي لازم يكون 11 رقم ويبدأ بـ 01.'; return $('#s-instapay_number').focus(); }
  if (out.instapay_enabled === 'true' && !out.instapay_name) { err.textContent = 'اكتب الاسم اللي هيظهر مع رقم إنستاباي.'; return $('#s-instapay_name').focus(); }
  if (!out.success_title) { err.textContent = 'اكتب عنوان رسالة التأكيد.'; return $('#s-success_title').focus(); }
  if (out.announcement_enabled === 'true' && !out.announcement_text) { err.textContent = 'اكتب نص الإعلان أو اقفل الشريط.'; return $('#s-announcement_text').focus(); }
  const btn = $('#setSave');
  busy(btn, true, 'جاري الحفظ…');
  try {
    await api.saveSettings(out);
    Object.assign(settings, out);
    $('#s-contact_phone').value = out.contact_phone; $('#s-whatsapp_number').value = out.whatsapp_number; $('#s-instapay_number').value = out.instapay_number;
    toast('الإعدادات اتحفظت ✓ — هتظهر في الموقع مع أول تحديث للصفحة');
  } catch (x) { handle(x); }
  finally { busy(btn, false); }
});
/* نسخة احتياطية */
const BK = 'ebda3_backup_at';
function paintBackup() {
  let at = 0;
  try { at = Number(localStorage.getItem(BK)) || 0; } catch { /* */ }
  $('#bkInfo').textContent = at ? `آخر نسخة نزلت على الجهاز ده: ${fmtDate(at)}` : 'لسه مانزلتش نسخة على الجهاز ده.';
}
paintBackup();
$('#bkBtn').addEventListener('click', async e => {
  const btn = e.currentTarget;
  busy(btn, true, 'جاري التجهيز…');
  try {
    const n = await downloadBackup(api);
    try { localStorage.setItem(BK, Date.now()); } catch { /* */ }
    paintBackup();
    toast(`النسخة نزلت ✓ (${formatNumber(n.orders)} طلب، ${formatNumber(n.customers)} عميل، ${formatNumber(n.books)} كتاب)`, { ms: 6000 });
  } catch (x) {
    if (x.message === 'xlsx' || x.message === 'incomplete') toast('النسخة ماكملتش. اتأكد من الإنترنت وحاول تاني.', { type: 'err', ms: 6000 }); else handle(x);
  } finally { busy(btn, false); }
});
$('#pwForm').addEventListener('submit', async e => {
  e.preventDefault();
  const a = $('#newPw').value, b = $('#newPw2').value, err = $('#pwErr');
  err.textContent = '';
  if (a.length < 8) { err.textContent = 'كلمة السر لازم تكون 8 حروف على الأقل.'; return $('#newPw').focus(); }
  if (a !== b) { err.textContent = 'الكلمتين مش زي بعض.'; return $('#newPw2').focus(); }
  const btn = e.target.querySelector('button[type=submit]');
  busy(btn, true);
  try { await api.changePassword(a); e.target.reset(); toast('كلمة السر اتغيرت ✓'); }
  catch (x) { err.textContent = /should be different|same/i.test(x.detail || '') ? 'دي نفس كلمة السر القديمة.' : /weak|at least/i.test(x.detail || '') ? 'كلمة السر ضعيفة. استخدم حروف وأرقام.' : errText(x); }
  finally { busy(btn, false); }
});

/* ===================== البداية ===================== */
(async function boot() {
  try { api = await createBackend(); }
  catch (e) {
    $('#login').hidden = false;
    $('#loginErr').textContent = e.code === 'lib_missing' ? 'مش قادرين نحمّل مكتبة Supabase. اتأكد من الإنترنت واعمل تحديث للصفحة.' : 'حصلت مشكلة في التحميل.';
    $('#loginBtn').disabled = true;
    return;
  }
  api.onAuthChange(s => { if (!s && !$('#app').hidden) { toast('انتهت الجلسة. ادخل تاني.', { type: 'err' }); showLogin(); } });
  let s = null;
  try { s = await api.session(); } catch { /* */ }
  s ? showApp() : showLogin();
})();

// منطق الموقع العام: الكتب، السلة، الطلب
import { STAGES, GRADES, DEFAULT_SETTINGS } from './config.js';
import { escapeHtml as esc, formatPrice, formatNumber, normalizePhone, isValidPhone, debounce, store, highlight, foldArabic } from './utils.js';
import { isDemo, fetchBooks, fetchSettings, placeOrder, errorMessage } from './api.js';

const CART_KEY = 'ebda3_cart_v2';
const CATALOG_KEY = 'ebda3_catalog_v1';
const ADDED_MS = 6000;

const $ = s => document.querySelector(s);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GRADE = Object.fromEntries(GRADES.map((g, i) => [g.id, { ...g, order: i }]));
const STAGE_ICONS = {
  kg: '<rect x="3.5" y="10" width="7" height="7" rx="1"/><rect x="13.5" y="4" width="7" height="7" rx="1"/><rect x="13.5" y="13" width="7" height="7" rx="1"/>',
  pri: '<path d="M15.5 4.5l4 4L9 19l-5 1 1-5z"/><path d="M13 7l4 4"/>',
  prep: '<path d="M12 3l9 16H3z"/><path d="M12 9v5M8.5 15h7"/>',
  sec: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5M22 9v6"/>',
};
const PKG_ICONS = {
  math: '<path d="M5 5h14M5 12h6M8 9v6M14 12h5M14 17h5M5 19l4-4M9 19l-4-4"/>',
  physics: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  bio: '<path d="M7 3c0 6 10 6 10 12s-10 6-10 6M17 3c0 6-10 6-10 12M8 7h8M8 17h8"/>',
};
const ICON = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M9 8h7M9 11h5"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 7h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 7Z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/></svg>',
  wa: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z" opacity=".25"/><path d="M9 7.5c.3 0 .5 0 .7.5l.8 1.9c.1.2 0 .4-.1.6l-.5.6c-.1.2-.2.3 0 .6a7 7 0 0 0 3.4 3c.2.1.4.1.5-.1l.7-.8c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.3.4.5 0 .8-.6 1.6-1.6 1.8-.9.2-2.2 0-4-1a9.5 9.5 0 0 1-3.7-4.2c-.6-1.4-.4-2.5.2-3.2.3-.3.5-.3.8-.3Z"/></svg>',
};

/* ===================== الحالة ===================== */
let books = [];                // الكتب الظاهرة
let byId = new Map();
let settings = { ...DEFAULT_SETTINGS };
let stage = 'pri', grade = 'grade1', query = '';
const cart = new Map();        // book_id -> qty
let cartNotes = [];            // تنبيهات (كتاب اتشال / سعر اتغير)
let view = 'cart', lastFocus = null, sending = false;
const ordersOpen = () => settings.orders_open !== 'false';

/* ===================== أغلفة ===================== */
function coverSvg(name, st) {
  const w = String(name).split(' ');
  const a = esc(w.slice(0, 2).join(' ')), b = esc(w.slice(2).join(' '));
  return `<svg viewBox="0 0 150 200" aria-hidden="true" focusable="false"><rect width="150" height="200" fill="url(#g-${st})"/>
<rect x="134" width="16" height="200" fill="#000" opacity=".12"/><circle cx="18" cy="26" r="64" fill="#fff" opacity=".09"/>
<path d="M28 96c9-28 20-48 28-58-2 19-8 41-22 60z" fill="#E8A93A"/><rect x="16" y="122" width="100" height="2" fill="#fff" opacity=".55"/>
<text x="120" y="150" direction="rtl" text-anchor="start" font-family="Alexandria,Cairo,sans-serif" font-weight="700" font-size="16" fill="#fff">${a}</text>
<text x="120" y="172" direction="rtl" text-anchor="start" font-family="Cairo,sans-serif" font-weight="700" font-size="12" fill="#fff" opacity=".9">${b}</text></svg>`;
}
const stageOfBook = b => (GRADE[b.grade_id] || {}).stage || 'pri';
function coverInner(b) {
  if (b.image_url) return `<img src="${esc(b.image_url)}" alt="" loading="lazy" decoding="async" width="300" height="400">`;
  return coverSvg(b.name, stageOfBook(b));
}

/* ===================== الإعدادات ===================== */
function applySettings() {
  const s = settings;
  document.title = `${s.store_name} — احجز كتبك المدرسية`;
  $('#logo').alt = s.store_name;
  $('#slogan').textContent = s.slogan;
  $('#footSlogan').textContent = s.slogan;
  const phone = s.contact_phone || '';
  $('#footPhone').textContent = phone;
  $('#footPhone').href = 'tel:' + phone.replace(/[^\d+]/g, '');

  const ann = $('#announce');
  ann.hidden = !(s.announcement_enabled === 'true' && s.announcement_text.trim());
  ann.textContent = s.announcement_text;

  // العنوان: الكلمة اللي بين *نجمتين* بيترسم تحتها خط ذهبي
  $('#heroTitle').innerHTML = esc(s.hero_title).replace(/\*([^*]+)\*/,
    '<span class="u">$1<svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true"><path d="M4 10 C 60 2, 130 2, 196 8"/></svg></span>').replace(/\*/g, '');
  $('#heroSub').textContent = s.hero_subtitle;

  const wa = $('#wa'), num = String(s.whatsapp_number || '').replace(/\D/g, '');
  wa.hidden = !(s.show_whatsapp_button === 'true' && num);
  wa.href = 'https://wa.me/' + num;

  renderNotices();
}
let staleData = false;
function renderNotices() {
  const out = [];
  if (isDemo) out.push('<div class="notice demo">وضع تجريبي: الكتب معروضة من نسخة محلية والطلبات مش بتتسجل</div>');
  if (!ordersOpen()) out.push('<div class="notice closed" role="status">استقبال الطلبات متوقف مؤقتاً — تقدر تتصفح الكتب وترجع تحجز بعد شوية</div>');
  if (staleData) out.push('<div class="notice stale" role="status">مش قادرين نوصل للسيرفر دلوقتي، وبنعرض آخر نسخة محفوظة. الأسعار ممكن تكون اتغيرت.</div>');
  $('#notices').innerHTML = out.join('');
}

/* ===================== المراحل والصفوف ===================== */
const booksOf = gid => books.filter(b => b.grade_id === gid);
function renderStages() {
  $('#stages').innerHTML = STAGES.map(s => {
    const gs = GRADES.filter(g => g.stage === s.id);
    return `<button class="stage" type="button" data-st="${s.id}" aria-pressed="${s.id === stage}">
      <span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${STAGE_ICONS[s.id]}</svg></span>
      <span><b>${esc(s.name)}</b><span class="meta">${gs.length === 2 ? 'صفين' : gs.length + ' صفوف'}</span></span></button>`;
  }).join('');
}
function setStageColors() {
  const r = document.documentElement.style;
  r.setProperty('--c', `var(--${stage})`);
  r.setProperty('--s', `var(--${stage}-soft)`);
}
function renderGrades() {
  $('#grades').innerHTML = GRADES.filter(g => g.stage === stage).map(g => {
    const n = booksOf(g.id).length, sel = g.id === grade && !query;
    return `<button class="gchip" type="button" role="tab" id="tab-${g.id}" data-g="${g.id}" aria-selected="${sel}" tabindex="${sel ? 0 : -1}" aria-controls="panel">${esc(g.label)}${n ? `<span class="n" aria-label="${n} كتاب">${n}</span>` : ''}</button>`;
  }).join('');
}
function selectStage(st) {
  stage = st;
  grade = GRADES.find(g => g.stage === st).id;
  clearQuery();
  renderStages(); setStageColors(); renderGrades(); renderPanel(true);
}
function selectGrade(gid, focus = false) {
  grade = gid; clearQuery(); renderGrades(); renderPanel(true);
  const chip = $(`#tab-${gid}`);
  chip?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  if (focus) chip?.focus();
}
$('#stages').addEventListener('click', e => { const b = e.target.closest('.stage'); if (b) selectStage(b.dataset.st); });
$('#grades').addEventListener('click', e => { const b = e.target.closest('.gchip'); if (b) selectGrade(b.dataset.g); });
$('#grades').addEventListener('keydown', e => {
  const chips = [...$('#grades').querySelectorAll('.gchip')];
  const i = chips.indexOf(document.activeElement);
  if (i < 0) return;
  // RTL: السهم الشمال = التالي
  const next = { ArrowLeft: i + 1, ArrowRight: i - 1, Home: 0, End: chips.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  const c = chips[(next + chips.length) % chips.length];
  selectGrade(c.dataset.g, true);
});

/* ===================== البحث ===================== */
const qInput = $('#q');
function clearQuery() { query = ''; qInput.value = ''; $('#qClear').hidden = true; }
qInput.addEventListener('input', debounce(() => {
  query = qInput.value.trim();
  $('#qClear').hidden = !query;
  renderGrades(); renderPanel(true);
}, 180));
$('#qClear').addEventListener('click', () => { clearQuery(); renderGrades(); renderPanel(true); qInput.focus(); });

/* ===================== الكروت ===================== */
function ctrlHTML(b) {
  if (b.price == null) return '';
  const q = cart.get(b.id) || 0;
  if (!q) return `<button class="add" type="button" data-a="add" ${ordersOpen() ? '' : 'disabled'}>${ICON.plus}أضف</button>`;
  return `<div class="step"><button type="button" data-a="inc" aria-label="زيادة ${esc(b.name)}">+</button>
    <output aria-label="الكمية">${q}</output>
    <button type="button" data-a="dec" aria-label="${q === 1 ? 'شيل' : 'نقص'} ${esc(b.name)}">${q === 1 ? ICON.trash : '−'}</button></div>`;
}
function cardHTML(b, i) {
  const soon = b.price == null, q = cart.get(b.id) || 0, g = GRADE[b.grade_id];
  const colors = query ? `;--c:var(--${g.stage});--s:var(--${g.stage}-soft)` : '';
  const cover = b.image_url
    ? `<button class="cover" type="button" data-a="zoom" aria-label="عرض صورة ${esc(b.name)}">${coverInner(b)}${b.is_offer ? '<span class="offer-badge">عرض محدود</span>' : ''}</button>`
    : `<div class="cover">${coverInner(b)}${b.is_offer ? '<span class="offer-badge">عرض محدود</span>' : ''}</div>`;
  return `<article class="card${q ? ' sel' : ''}${soon ? ' dim' : ''}" data-id="${esc(b.id)}" style="--i:${Math.min(i, 12)}${colors}">
    ${cover}
    <h4>${highlight(b.name, query)}${query ? `<small>${esc(g.label)}</small>` : ''}</h4>
    <div class="row">${soon ? '<span class="soon">قريباً</span>' : `<span class="price">${formatNumber(b.price)} <small>جنيه</small></span>`}${ctrlHTML(b)}</div>
  </article>`;
}
function pkgHTML(b) {
  const q = cart.get(b.id) || 0, theme = PKG_ICONS[b.theme] ? b.theme : 'math';
  return `<article class="pkg${q ? ' sel' : ''}" data-id="${esc(b.id)}" data-theme="${theme}">
    ${b.is_offer ? '<span class="ribbon">عرض محدود</span>' : ''}
    <div class="ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PKG_ICONS[theme]}</svg></div>
    <h4>${esc(b.name)}</h4><p>${esc(b.description || '')}</p>
    <div class="row">${b.price == null ? '<span class="soon">قريباً</span>' : `<span class="price">${formatNumber(b.price)} <small>جنيه</small></span>`}${ctrlHTML(b)}</div>
  </article>`;
}
function skeleton(n = 8) {
  return Array.from({ length: n }, () => '<div class="card sk" aria-hidden="true"><div class="cover"></div><div class="line"></div><div class="line s"></div></div>').join('');
}
function renderPanel(animate) {
  const grid = $('#grid'), offers = $('#offers'), head = $('#ghead');
  if (query) {
    const q = foldArabic(query);
    const list = books.filter(b => foldArabic(b.name).includes(q))
      .sort((a, b) => GRADE[a.grade_id].order - GRADE[b.grade_id].order || a.sort_order - b.sort_order);
    head.innerHTML = `<h3>نتائج البحث</h3><span class="cnt">${list.length} نتيجة</span>`;
    grid.innerHTML = list.length ? list.map(cardHTML).join('')
      : `<div class="empty">${ICON.book}<b>مفيش كتاب بالاسم ده</b>جرّب تكتب جزء من الاسم بس، زي "سلاح" أو "المعاصر"</div>`;
    offers.innerHTML = '';
  } else {
    const g = GRADE[grade], all = booksOf(grade);
    const normal = all.filter(b => b.kind !== 'package'), pkgs = all.filter(b => b.kind === 'package');
    const st = STAGES.find(s => s.id === g.stage);
    head.innerHTML = `<span class="tag">${esc(st.name)}</span><h3>${esc(g.label)}</h3><span class="cnt">${all.length ? all.length + (all.length > 10 ? ' كتاب' : ' كتب') : ''}</span>`;
    grid.innerHTML = normal.length ? normal.map(cardHTML).join('')
      : pkgs.length ? '' : `<div class="empty">${ICON.book}<b>قريباً</b>كتب ${esc(g.label)} هتنزل قريباً</div>`;
    offers.innerHTML = pkgs.length ? `<div class="offer"><span class="pulse" aria-hidden="true"></span>
        <div><h3>عروض ${esc(g.label)}</h3><p>باكدجات مجمّعة بأفضل سعر</p></div><span class="tag">لفترة محدودة</span></div>
        <div class="pkgs">${pkgs.map(pkgHTML).join('')}</div>` : '';
  }
  if (animate && !reduce) grid.querySelectorAll('.card').forEach(c => c.classList.add('rv'));
}
// تحديث كارت واحد بس (من غير ما نرسم الصفحة كلها)
function refreshItem(id) {
  const b = byId.get(id);
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).forEach(el => {
    if (el.closest('#dBody')) return;
    el.classList.remove('rv');
    el.classList.toggle('sel', cart.has(id));
    const row = el.querySelector('.row');
    const old = row.querySelector('.add, .step');
    if (old) old.outerHTML = ctrlHTML(b); else row.insertAdjacentHTML('beforeend', ctrlHTML(b));
  });
}
document.addEventListener('click', e => {
  const btn = e.target.closest('#panel button[data-a]');
  if (!btn) return;
  const el = btn.closest('[data-id]'), id = el.dataset.id, b = byId.get(id);
  if (!b) return;
  if (btn.dataset.a === 'zoom') return openLightbox(b);
  const q = cart.get(id) || 0;
  if (btn.dataset.a === 'add') {
    if (!ordersOpen() || b.price == null) return;
    cart.set(id, 1);
    fly(el);
    showAdded(b);
  } else if (btn.dataset.a === 'inc') cart.set(id, Math.min(q + 1, 50));
  else if (btn.dataset.a === 'dec') { if (q <= 1) cart.delete(id); else cart.set(id, q - 1); }
  saveCart(); refreshItem(id); updateCartUI();
  // لوحة المفاتيح: رجّع التركيز لزرار في نفس المكان (الزرار القديم اتشال من الصفحة)
  if (e.detail === 0) {
    const a = btn.dataset.a === 'dec' ? 'dec' : 'inc';
    (cart.has(id) ? el.querySelector(`.step button[data-a="${a}"]`) : el.querySelector('.add'))?.focus();
  }
});

function fly(el) {
  if (reduce) return;
  const src = el.querySelector('.cover, .ico');
  if (!src) return;
  const from = src.getBoundingClientRect();
  // الموبايل: لمكان الغلاف في كارت "اتضاف" اللي تحت — الكمبيوتر: لزرار السلة
  const to = innerWidth < 761
    ? { left: innerWidth - 80, top: innerHeight - 160, width: 52, height: 70 }
    : $('#openCart').getBoundingClientRect();
  const f = document.createElement('div');
  f.className = 'flyer';
  f.innerHTML = src.classList.contains('cover') ? src.querySelector('svg, img').outerHTML : coverSvg(byId.get(el.dataset.id).name, 'sec');
  f.style.left = (from.left + from.width / 2 - 18) + 'px';
  f.style.top = (from.top + from.height / 2 - 24) + 'px';
  document.body.appendChild(f);
  const tx = to.left + Math.min(to.width, 60) / 2 - (from.left + from.width / 2);
  const ty = to.top + Math.min(to.height, 60) / 2 - (from.top + from.height / 2);
  f.animate([
    { transform: 'none' },
    { transform: `translate(${tx * .4}px,${ty * .4 - 70}px) rotate(-10deg)`, offset: .45 },
    { transform: `translate(${tx}px,${ty}px) scale(.35)`, opacity: .3 },
  ], { duration: 650, easing: 'cubic-bezier(.5,0,.2,1)' }).onfinish = () => f.remove();
}

/* ===================== كارت "اتضاف للسلة" ===================== */
const addedEl = $('#added');
let addedHideT;
function showAdded(b) {
  clearTimeout(addedHideT);
  $('#addedThumb').innerHTML = coverInner(b);
  $('#addedName').textContent = b.name;
  const { n, t } = totals();
  $('#addedSum').textContent = `في السلة ${n} ${n === 1 ? 'كتاب' : 'كتب'} · ${formatPrice(t)}`;
  addedEl.style.setProperty('--dur', ADDED_MS + 'ms');
  addedEl.hidden = false;
  addedEl.classList.remove('show');
  void addedEl.offsetWidth;                // إعادة تشغيل الحركة لو الكارت كان ظاهر
  addedEl.classList.add('show');
  document.body.classList.add('added-open');
}
function hideAdded() {
  if (addedEl.hidden) return;
  addedEl.classList.remove('show');
  document.body.classList.remove('added-open');
  addedHideT = setTimeout(() => { addedEl.hidden = true; }, 450);
}
// الكارت بتختفي لوحدها لما شريط الوقت يخلص (والشريط بيقف لو الماوس عليها أو التركيز جواها)
addedEl.querySelector('.timer').addEventListener('animationend', hideAdded);
$('#addedClose').addEventListener('click', hideAdded);
$('#addedContinue').addEventListener('click', hideAdded);
$('#addedCheckout').addEventListener('click', () => { hideAdded(); openCart('form'); });

/* ===================== السلة ===================== */
function totals() {
  let n = 0, t = 0;
  cart.forEach((q, id) => { const b = byId.get(id); if (b) { n += q; t += q * b.price; } });
  return { n, t };
}
function saveCart() {
  store.set(CART_KEY, [...cart].map(([book_id, qty]) => ({ book_id, qty, price: byId.get(book_id)?.price })));
}
// بعد تحميل الكتب: نطابق السلة المحفوظة مع الكتب الحالية
function restoreCart() {
  const saved = store.get(CART_KEY, []);
  cart.clear(); cartNotes = [];
  if (!Array.isArray(saved)) return;
  let removed = 0;
  for (const it of saved) {
    const b = byId.get(it && it.book_id), qty = Math.min(50, Math.max(1, parseInt(it && it.qty, 10) || 0));
    if (!b || b.price == null || !qty) { removed++; continue; }
    cart.set(b.id, qty);
    if (it.price != null && it.price !== b.price) cartNotes.push(`سعر "${b.name}" اتغير من ${formatNumber(it.price)} لـ ${formatPrice(b.price)}`);
  }
  if (removed) cartNotes.unshift(removed === 1 ? 'كتاب من سلتك مبقاش متاح، فشلناه.' : `${removed} كتب من سلتك مبقتش متاحة، فشلناها.`);
  saveCart();
}
function updateCartUI(bump = true) {
  const { n, t } = totals();
  const badge = $('#badge');
  badge.textContent = n;
  if (bump) { badge.classList.remove('bump'); void badge.offsetWidth; badge.classList.add('bump'); }
  $('#openCart').setAttribute('aria-label', `فتح السلة، فيها ${n} ${n === 1 ? 'كتاب' : 'كتب'}`);
  $('#cbTotal').textContent = formatPrice(t);
  $('#cbCount').textContent = `${n} ${n === 1 ? 'كتاب' : 'كتب'}`;
  $('#cartbar').classList.toggle('show', n > 0);
  document.body.classList.toggle('has-items', n > 0);
  if (document.body.classList.contains('open') && view === 'cart') renderDrawer();
}
const sortedCart = () => [...cart].filter(([id]) => byId.has(id)).sort(([a], [b]) => {
  const A = byId.get(a), B = byId.get(b);
  return GRADE[A.grade_id].order - GRADE[B.grade_id].order || A.sort_order - B.sort_order;
});

function openCart(v = 'cart') {
  hideAdded();
  lastFocus = document.activeElement;
  view = cart.size ? v : 'cart';
  renderDrawer();
  document.body.classList.add('open');
  document.body.style.overflow = 'hidden';
  setTimeout(() => (view === 'form' ? $('#fName') : $('#closeCart'))?.focus(), 80);
}
function closeCart() {
  if (sending) return;
  document.body.classList.remove('open');
  document.body.style.overflow = '';
  if (view === 'done') cartNotes = [];
  view = 'cart';
  lastFocus?.focus?.();
}
$('#openCart').addEventListener('click', () => openCart());
$('#cbOpen').addEventListener('click', () => openCart());
$('#closeCart').addEventListener('click', closeCart);
$('#scrim').addEventListener('click', closeCart);
document.addEventListener('keydown', e => {
  if (!document.body.classList.contains('open')) return;
  if (e.key === 'Escape') return closeCart();
  if (e.key !== 'Tab') return;
  const f = [...$('#drawer').querySelectorAll('button:not([disabled]), input:not([tabindex="-1"]), a[href]')].filter(x => x.offsetParent);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

function renderDrawer() {
  const body = $('#dBody'), foot = $('#dFoot'), title = $('#dTitle');
  if (view === 'done') return;
  const { n, t } = totals();
  const notes = cartNotes.length ? `<div class="cnote" role="status">${cartNotes.map(esc).join('<br>')}</div>` : '';
  if (!n) {
    title.textContent = 'سلة الحجز';
    body.innerHTML = notes + `<div class="dempty">${ICON.bag}<b>السلة فاضية</b>اختار الكتب اللي محتاجها وهتلاقيها هنا</div>`;
    foot.innerHTML = '';
    return;
  }
  if (view === 'cart') {
    title.textContent = 'سلة الحجز';
    body.innerHTML = notes + sortedCart().map(([id, q], i) => {
      const b = byId.get(id), g = GRADE[b.grade_id];
      return `<div class="ci" data-cid="${esc(id)}" style="--i:${i}"><div class="mini">${coverInner(b)}</div>
        <div class="t"><b>${esc(b.name)}</b><span>${esc(g.label)} · ${formatPrice(b.price)}</span></div>
        <div class="step"><button type="button" data-c="inc" aria-label="زيادة ${esc(b.name)}">+</button><output>${q}</output>
        <button type="button" data-c="dec" aria-label="${q === 1 ? 'شيل' : 'نقص'} ${esc(b.name)}">${q === 1 ? ICON.trash : '−'}</button></div></div>`;
    }).join('');
    foot.innerHTML = `<div class="total">الإجمالي <b>${formatPrice(t)}</b></div>
      ${ordersOpen() ? '<button class="btn btn-primary" type="button" id="toForm">إتمام الحجز</button>'
        : '<div class="ferr">استقبال الطلبات متوقف مؤقتاً. سلتك محفوظة، ارجع بعد شوية.</div>'}`;
    $('#toForm')?.addEventListener('click', () => { view = 'form'; renderDrawer(); $('#fName').focus(); });
  } else if (view === 'form') {
    title.textContent = 'بياناتك';
    const rows = sortedCart().map(([id, q]) => { const b = byId.get(id);
      return `<li><span>${esc(b.name)} <small>(${esc(GRADE[b.grade_id].short)})</small>${q > 1 ? ' × ' + q : ''}</span><b>${formatNumber(b.price * q)}</b></li>`; }).join('');
    body.innerHTML = `<form class="form" id="form" novalidate>
      <div class="field" id="fN"><label for="fName">الاسم</label>
        <input id="fName" name="name" autocomplete="name" maxlength="80" placeholder="مثال: أحمد محمد" required></div>
      <div class="field" id="fP"><label for="fPhone">رقم الهاتف</label>
        <input id="fPhone" name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" style="text-align:right" placeholder="01xxxxxxxxx" required aria-describedby="phoneHint">
        <div class="hint" id="phoneHint">${ICON.wa}لازم يكون عليه واتساب عشان نتواصل معاك</div></div>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="summary">طلبك (${n} ${n === 1 ? 'كتاب' : 'كتب'}) <ul>${rows}</ul></div>
      <div id="formErr"></div>
      <button type="button" class="link" id="back">تعديل السلة</button>
      <button type="submit" hidden></button>
    </form>`;
    foot.innerHTML = `<div class="total">الإجمالي <b>${formatPrice(t)}</b></div>
      <button class="btn btn-primary" type="button" id="send" ${ordersOpen() ? '' : 'disabled'}>تأكيد الحجز</button>`;
    $('#back').addEventListener('click', () => { view = 'cart'; renderDrawer(); });
    $('#send').addEventListener('click', submitOrder);
    $('#form').addEventListener('submit', e => { e.preventDefault(); submitOrder(); });
  }
}
$('#dBody').addEventListener('click', e => {
  const btn = e.target.closest('.ci button[data-c]');
  if (!btn) return;
  const id = btn.closest('.ci').dataset.cid, q = cart.get(id) || 0;
  if (btn.dataset.c === 'inc') cart.set(id, Math.min(q + 1, 50));
  else if (q <= 1) cart.delete(id); else cart.set(id, q - 1);
  saveCart(); refreshItem(id); updateCartUI(false);
  const again = $(`#dBody [data-cid="${CSS.escape(id)}"] button[data-c="${btn.dataset.c}"]`) || $('#closeCart');
  again.focus();
});

/* ===================== إرسال الطلب ===================== */
function fieldError(sel, msg) {
  const f = $(sel);
  f.classList.toggle('bad', !!msg);
  f.querySelector('.err')?.remove();
  f.querySelector('input').setAttribute('aria-invalid', msg ? 'true' : 'false');
  if (msg) f.insertAdjacentHTML('beforeend', `<div class="err" role="alert">${esc(msg)}</div>`);
}
async function submitOrder() {
  if (sending) return;
  const form = $('#form');
  if (form.website.value) return;                  // honeypot: بوت
  const name = $('#fName').value.trim().replace(/\s+/g, ' ');
  const phone = normalizePhone($('#fPhone').value);
  const nameOk = name.length >= 2, phoneOk = isValidPhone(phone);
  fieldError('#fN', nameOk ? '' : 'اكتب اسمك (حرفين على الأقل)');
  fieldError('#fP', phoneOk ? '' : 'رقم الهاتف لازم يكون 11 رقم ويبدأ بـ 01');
  $('#formErr').innerHTML = '';
  if (!nameOk) return $('#fName').focus();
  if (!phoneOk) return $('#fPhone').focus();
  if (phone !== $('#fPhone').value) $('#fPhone').value = phone;

  const items = sortedCart().map(([book_id, qty]) => ({ book_id, qty }));
  if (!items.length) { view = 'cart'; return renderDrawer(); }
  const btn = $('#send');
  sending = true;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin" aria-hidden="true"></span> جاري الإرسال…';
  try {
    const orderNo = await placeOrder(name, phone, items);
    sending = false;
    showSuccess(orderNo);
  } catch (err) {
    sending = false;
    const code = err.code || 'unknown';
    if (code === 'orders_closed') { settings.orders_open = 'false'; renderNotices(); }
    if (code === 'book_unavailable') { await reloadCatalog(); view = 'cart'; renderDrawer(); return; }
    btn.disabled = !ordersOpen();
    btn.textContent = 'تأكيد الحجز';
    if (code === 'invalid_phone') return fieldError('#fP', errorMessage(code));
    if (code === 'invalid_name') return fieldError('#fN', errorMessage(code));
    $('#formErr').innerHTML = `<div class="ferr" role="alert">${esc(errorMessage(code))}</div>`;
  }
}
// 01095619865 → 010 9561 9865 (أسهل في القراية والكتابة)
const spacedPhone = p => String(p).replace(/^(\d{3})(\d{4})(\d+)$/, '$1 $2 $3');
function payHTML(orderNo, total) {
  const num = String(settings.instapay_number || '').replace(/\D/g, '');
  if (settings.instapay_enabled !== 'true' || !num) return '';
  const wa = String(settings.whatsapp_number || '').replace(/\D/g, '');
  const msg = `مرحباً، دي صورة تحويل إنستاباي لطلب رقم #${orderNo} (${formatPrice(total)})`;
  return `<div class="pay">
      <div class="pay-h"><span class="ip" aria-hidden="true">InstaPay</span><b>لتأكيد الحجز حوّل ${formatPrice(total)} على إنستاباي</b></div>
      <div class="pay-n"><span dir="ltr" id="ipNum">${esc(spacedPhone(num))}</span>
        <button type="button" class="copy" id="ipCopy" data-num="${esc(num)}">نسخ الرقم</button></div>
      <div class="pay-name">باسم: <b>${esc(settings.instapay_name || '')}</b></div>
      <p>بعد التحويل ابعت صورة التحويل ورقم طلبك على واتساب.</p>
      ${wa ? `<a class="btn btn-wa" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${ICON.wa} ابعت صورة التحويل</a>` : ''}
    </div>`;
}
function showSuccess(orderNo) {
  view = 'done';
  const { t } = totals();
  $('#dTitle').textContent = 'تم الحجز';
  $('#dBody').innerHTML = `<div class="success"><canvas class="confetti" aria-hidden="true"></canvas>
    <svg class="ck" viewBox="0 0 100 100" aria-hidden="true"><circle class="c1" cx="50" cy="50" r="44"/><path class="c2" d="M30 52l13 13 27-29"/></svg>
    <h4>تم استلام طلبك بنجاح</h4>
    <div class="no">#${esc(orderNo)}</div>
    ${payHTML(orderNo, t)}
    <p>سيتم التواصل معك لمتابعة طلبك في أقرب وقت ممكن.</p>
    <p class="sl">${esc(settings.slogan)}</p></div>`;
  $('#ipCopy')?.addEventListener('click', async e => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(b.dataset.num); }
    catch { const r = document.createRange(); r.selectNodeContents($('#ipNum')); getSelection().removeAllRanges(); getSelection().addRange(r); }
    b.textContent = 'اتنسخ ✓';
    setTimeout(() => { b.textContent = 'نسخ الرقم'; }, 2000);
  });
  $('#dFoot').innerHTML = '<button class="btn btn-primary" type="button" id="doneBtn">تمام</button>';
  $('#doneBtn').addEventListener('click', closeCart);
  $('#doneBtn').focus();
  const ids = [...cart.keys()];
  cart.clear(); cartNotes = []; store.remove(CART_KEY);
  ids.forEach(refreshItem); updateCartUI(false);
  confetti($('#dBody .confetti'));
}
function confetti(cv) {
  if (reduce || !cv) return;
  const ctx = cv.getContext('2d'), W = cv.width = cv.offsetWidth, H = cv.height = cv.offsetHeight;
  const cols = ['#E8A93A', '#6AAFE6', '#1D64A6', '#1E8E5A'];
  const ps = Array.from({ length: 50 }, () => ({ x: W / 2, y: H * .25, vx: (Math.random() - .5) * 8, vy: -Math.random() * 7 - 3, r: Math.random() * 5 + 3, c: cols[Math.random() * 4 | 0], a: Math.random() * 6 }));
  const t0 = performance.now();
  (function tick(t) {
    const k = (t - t0) / 1600;
    ctx.clearRect(0, 0, W, H);
    if (k > 1) return;
    for (const p of ps) {
      p.vy += .25; p.x += p.vx; p.y += p.vy; p.a += .15;
      ctx.save(); ctx.globalAlpha = 1 - k; ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore();
    }
    requestAnimationFrame(tick);
  })(t0);
}

/* ===================== lightbox ===================== */
const lb = $('#lb');
function openLightbox(b) {
  if (!b.image_url || !lb.showModal) return;
  $('#lbImg').src = b.image_url;
  $('#lbImg').alt = b.name;
  $('#lbCap').textContent = b.name;
  lb.showModal();
}
$('#lbClose').addEventListener('click', () => lb.close());
lb.addEventListener('click', e => { if (e.target === lb) lb.close(); });

/* ===================== التحميل ===================== */
function setBooks(list) {
  books = (list || []).filter(b => GRADE[b.grade_id])
    .sort((a, b) => GRADE[a.grade_id].order - GRADE[b.grade_id].order || a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ar'));
  byId = new Map(books.map(b => [b.id, b]));
}
async function reloadCatalog() {
  try { setBooks(await fetchBooks()); store.set(CATALOG_KEY, { at: Date.now(), books }); } catch { /* نفضل على النسخة الحالية */ }
  restoreCart(); renderGrades(); renderPanel(false); updateCartUI(false);
}
function renderHeroBooks() {
  const picks = ['grade1', 'grade7', 'kg1'].map(g => booksOf(g)[0]).filter(Boolean);
  $('#books3').innerHTML = picks.map(b => `<div class="fb">${coverInner(b)}</div>`).join('');
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => $('#hero').classList.toggle('live', e.isIntersecting)).observe($('#hero'));
}
async function init() {
  renderStages(); setStageColors(); renderGrades();
  $('#grid').innerHTML = skeleton();
  const [sRes, bRes] = await Promise.allSettled([fetchSettings(), fetchBooks()]);
  if (sRes.status === 'fulfilled') { settings = sRes.value; store.set('ebda3_settings_v1', settings); }
  else settings = { ...DEFAULT_SETTINGS, ...store.get('ebda3_settings_v1', {}) };

  if (bRes.status === 'fulfilled') {
    setBooks(bRes.value);
    store.set(CATALOG_KEY, { at: Date.now(), books });
  } else {
    const cached = store.get(CATALOG_KEY);
    if (cached && Array.isArray(cached.books) && cached.books.length) { setBooks(cached.books); staleData = true; }
    else {
      applySettings();
      $('#ghead').innerHTML = '';
      $('#grid').innerHTML = `<div class="empty">${ICON.book}<b>مش قادرين نحمّل الكتب دلوقتي</b>${esc(errorMessage(bRes.reason && bRes.reason.code))}
        <br><button class="btn btn-primary" type="button" id="retry">حاول تاني</button></div>`;
      $('#retry').addEventListener('click', () => location.reload());
      return;
    }
  }
  applySettings();
  restoreCart();
  renderGrades(); renderPanel(true); renderHeroBooks(); updateCartUI(false);
  if (cartNotes.length && cart.size) openCart();
}

/* ===================== sticky ===================== */
const hdr = $('#hdr');
new ResizeObserver(() => document.documentElement.style.setProperty('--header-h', hdr.offsetHeight + 'px')).observe(hdr);
const gbar = $('#gbar'), sentinel = document.createElement('div');
gbar.before(sentinel);
new IntersectionObserver(([e]) => gbar.classList.toggle('stuck', !e.isIntersecting && e.boundingClientRect.top < innerHeight / 2),
  { rootMargin: `-${hdr.offsetHeight + 1}px 0px 0px 0px` }).observe(sentinel);

init();

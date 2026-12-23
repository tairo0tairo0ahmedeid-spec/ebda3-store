// قسم الزوار: كام واحد دخل، اختار كتب، وحجز
import { GRADES } from './config.js';
import { escapeHtml as esc, formatNumber as num, formatPrice } from './utils.js';

const $ = s => document.querySelector(s);
const GRADE = Object.fromEntries(GRADES.map(g => [g.id, g]));
const SRC = { direct: 'فتحوا اللينك على طول', facebook: 'فيسبوك', instagram: 'إنستجرام', whatsapp: 'واتساب', tiktok: 'تيك توك', google: 'جوجل', other: 'مواقع تانية' };
const RANGES = { today: 'النهارده', yesterday: 'امبارح', week: 'آخر 7 أيام', month: 'آخر 30 يوم', prev: 'الشهر اللي فات', all: 'الكل' };
const day = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const monthDay = (m, d) => { const n = new Date(); const x = new Date(n.getFullYear(), n.getMonth() + m, d); return day(Math.round((x - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5)); };
const SPAN = {
  prev: () => [monthDay(-1, 1), monthDay(0, 0)], today: () => [day(), day()], yesterday: () => [day(-1), day(-1)], week: () => [day(-6), day()], month: () => [day(-29), day()], all: () => [null, day()] };
const fmt = o => new Intl.DateTimeFormat('ar-EG-u-nu-latn', o);
const LONG = { hour: fmt({ hour: 'numeric' }), day: fmt({ weekday: 'long', day: 'numeric', month: 'long' }), month: fmt({ month: 'long', year: 'numeric' }) };
const SHORT = { hour: fmt({ hour: 'numeric' }), day: fmt({ day: 'numeric', month: 'short' }), month: fmt({ month: 'short' }) };
const people = n => (n === 1 ? 'زائر واحد' : n === 2 ? 'زائرين' : n >= 3 && n <= 10 ? `${n} زوار` : `${num(n)} زائر`);
const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0) + '%';

let ctx, range = 'today', seq = 0;
const paintRange = () => { $('#vRange').innerHTML = Object.entries(RANGES).map(([k, l]) => `<button type="button" class="chip" data-r="${k}" aria-pressed="${k === range}">${l}</button>`).join(''); };
export function setRange(r) { if (RANGES[r]) { range = r; if (ctx) paintRange(); } }
export function initStats(c) {
  ctx = c;
  paintRange();
  $('#vRange').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    range = b.dataset.r;
    document.querySelectorAll('#vRange .chip').forEach(x => x.setAttribute('aria-pressed', x === b));
    loadStats();
  });
  $('#vRefresh').addEventListener('click', () => loadStats());
  const out = $('#vOut');
  out.addEventListener('pointerover', tip);
  out.addEventListener('pointerdown', tip);
  out.addEventListener('pointerleave', () => { const t = $('#vTip'); if (t) t.hidden = true; });
  loadStats();
}
export async function loadStats() {
  const my = ++seq, out = $('#vOut');
  if (!out.children.length) out.innerHTML = '<div class="sk"></div><div class="sk"></div>';
  out.setAttribute('aria-busy', 'true');
  try {
    const [a, b] = SPAN[range](), from = a && new Date(a + 'T00:00:00'), to = new Date(b + 'T00:00:00');
    to.setDate(to.getDate() + 1);
    // المقارنة: نفس الطول قبلها، ولو الفترة لسه شغالة فلحد نفس الساعة
    const end = new Date(Math.min(to, Date.now())), len = from && to - from;
    const [s, now, old] = await Promise.all([ctx.api.siteStats(a, b), ctx.api.summary(from && from.toISOString(), to.toISOString()),
      from && ctx.api.summary(new Date(from - len).toISOString(), new Date(end - len).toISOString())]);
    if (my === seq) out.innerHTML = summary(now, old) + '<h2 class="v-h">زوار الموقع</h2>' + view(s);
  } catch (e) {
    if (my !== seq) return;
    out.innerHTML = '<div class="empty"><b>مش قادرين نحمّل الإحصائيات</b></div>';
    ctx.handle(e);
  } finally { if (my === seq) out.removeAttribute('aria-busy'); }
}
function tip(e) {
  const col = e.target.closest('.v-col'), t = $('#vTip');
  if (!t) return;
  if (!col) { t.hidden = true; return; }
  t.querySelector('b').textContent = people(Number(col.dataset.n));
  t.querySelector('span').textContent = col.dataset.l;
  t.hidden = false;
  const box = t.parentElement.getBoundingClientRect(), r = col.getBoundingClientRect(), w = t.offsetWidth;
  t.style.left = Math.max(0, Math.min(box.width - w, r.left - box.left + r.width / 2 - w / 2)) + 'px';
}

const bar = (label, n, max, extra = '', pre = '') => `<li><div class="v-l"><span>${pre}${esc(label)}</span><span class="v-n"><b>${num(n)}</b>${extra ? ` <small>${extra}</small>` : ''}</span></div>
  <div class="v-track"><i style="width:${max ? (n / max) * 100 : 0}%"></i></div></li>`;
function summary(s, old) {
  const money = s.cash + s.instapay, was = v => (old ? `قبلها: ${v}` : '');
  const tile = (l, v, sub) => `<div class="m-tile"><span>${l}</span><b>${v}</b><small>${sub}</small></div>`;
  return `<div class="m-tiles">
    ${tile('الطلبات', num(s.orders), [was(old && num(old.orders)), s.cancelled ? `ملغي: ${num(s.cancelled)}` : ''].filter(Boolean).join(' · '))}
    ${tile('الكتب المطلوبة', num(s.books), was(old && num(old.books)))}
    ${tile('قيمة الطلبات', formatPrice(s.value), was(old && num(old.value)))}
    ${tile('اتحصّل', formatPrice(money), money ? `كاش ${num(s.cash)} · إنستاباي ${num(s.instapay)}` : was(old && num(old.cash + old.instapay)))}
    ${tile('مكالمات العملاء', num(s.calls), s.converted ? `${num(s.converted)} بقوا عملاء` : '')}
  </div>${s.top.length ? `<section class="card v-top"><h2>أكتر كتب اتطلبت</h2><ul class="v-bars">${s.top.map(b => bar(b.name, b.n, s.top[0].n, '', `<em class="kid" style="${ctx.stageVars(b.grade_id)}">${esc(GRADE[b.grade_id]?.short || '')}</em> `)).join('')}</ul></section>` : ''}`;
}
function view(s) {
  if (!s.visitors) return `<div class="empty"><b>مفيش زوار في الفترة دي</b>${range === 'all' ? 'العدّ بيبدأ من يوم ما القسم ده اتنشر' : 'جرّب فترة أطول'}</div>`;
  const steps = [['دخلوا الموقع', s.visitors], ['اختاروا كتاب أو أكتر', s.added], ['فتحوا بيانات الحجز', s.form], ['حجزوا', s.ordered]];
  const sizes = [['كتاب واحد', 0], ['من 2 لـ 3 كتب', 1], ['من 4 لـ 6 كتب', 2], ['7 كتب أو أكتر', 3]];
  const src = Object.entries(s.sources).sort((a, b) => b[1] - a[1]);
  const top = s.books[0]?.n || 0;
  const book = b => bar(b.name, b.n, top, '', `<em class="kid" style="${ctx.stageVars(b.grade_id)}">${esc(GRADE[b.grade_id]?.short || '')}</em> `);
  return `<div class="v-grid">
    <section class="card"><h2>من الدخول للحجز</h2>
      <ul class="v-bars big">${steps.map(([l, n], i) => bar(l, n, s.visitors, i ? pct(n, s.visitors) : '')).join('')}</ul>
      <p class="hint">كل زائر بيتعدّ مرة واحدة في الفترة، حتى لو دخل كذا مرة. الصفحة اتفتحت ${num(s.views)} مرة، و${pct(s.mobile, s.visitors)} منهم من الموبايل.</p></section>
    <section class="card"><h2>الزوار ${s.unit === 'hour' ? 'بالساعة' : s.unit === 'day' ? 'باليوم' : 'بالشهر'}</h2>${chart(s)}</section>
    <section class="card v-wide"><h2>الكتب اللي اختاروها</h2>
      ${s.books.length ? `<p class="hint">الرقم = كام واحد حط الكتاب في السلة، حتى لو ماكمّلش الحجز.</p>
      <ul class="v-bars v-books">${s.books.slice(0, 10).map(book).join('')}</ul>
      ${s.books.length > 10 ? `<details><summary>باقي الكتب (${s.books.length - 10})</summary><ul class="v-bars v-books">${s.books.slice(10).map(book).join('')}</ul></details>` : ''}` : '<p class="hint">محدش اختار كتب في الفترة دي.</p>'}</section>
    ${s.added ? `<section class="card"><h2>كل واحد اختار كام كتاب؟</h2><ul class="v-bars">${sizes.map(([l, i]) => bar(l, s.sizes[i], Math.max(...s.sizes), pct(s.sizes[i], s.added))).join('')}</ul></section>` : ''}
    <section class="card"><h2>جم منين؟</h2><ul class="v-bars">${src.map(([k, n]) => bar(SRC[k] || k, n, src[0][1], pct(n, s.visitors))).join('')}</ul>
      <p class="hint">عشان تعرف مين جه من واتساب، ابعت اللينك كده: <bdi dir="ltr">ebda3-store.vercel.app/?src=whatsapp</bdi></p></section>
  </div>`;
}
function chart(s) {
  const max = Math.max(1, ...s.series.map(p => p.n)), peak = s.series.findIndex(p => p.n === max);
  const every = Math.ceil(s.series.length / 6);
  const rows = s.series.map((p, i) => ({ ...p, i, d: new Date(p.t) }));
  return `<div class="v-chart" role="img" aria-label="أعلى رقم ${people(max)}، ${esc(LONG[s.unit].format(rows[peak].d))}. الأرقام كلها في الجدول.">
      <div class="v-cols">${rows.map(p => `<div class="v-col" data-n="${p.n}" data-l="${esc(LONG[s.unit].format(p.d))}"><i style="height:${(p.n / max) * 100}%">${p.i === peak ? `<b>${num(p.n)}</b>` : ''}</i></div>`).join('')}</div>
      <div class="v-x">${rows.map(p => `<span>${p.i % every === 0 ? esc(SHORT[s.unit].format(p.d)) : ''}</span>`).join('')}</div>
      <div class="v-tip" id="vTip" hidden><b></b><span></span></div></div>
    <details><summary>الأرقام في جدول</summary><table class="v-t"><tr><th>الوقت</th><th>الزوار</th></tr>${rows.filter(p => p.n).map(p => `<tr><td>${esc(LONG[s.unit].format(p.d))}</td><td>${num(p.n)}</td></tr>`).join('')}</table></details>`;
}

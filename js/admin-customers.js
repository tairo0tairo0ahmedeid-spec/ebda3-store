// قسم العملاء في لوحة الإدارة: محتملون ← مكالمات ومتابعة ← عملاء
import { GRADES } from './config.js';
import { escapeHtml as esc, formatNumber, formatPrice, normalizePhone, isValidPhone, debounce } from './utils.js';
import { FIELDS, guessColumns, buildPeople, mergeChildren, mergeNotes, textToRows, fileToSheets, downloadTemplate } from './customers-import.js';

const $ = s => document.querySelector(s);
const SITE = 'https://ebda3-store.vercel.app';
const GRADE = Object.fromEntries(GRADES.map(g => [g.id, g]));
const ORDER_ST = { new: 'جديد', contacted: 'تم التواصل', delivered: 'تم التسليم', cancelled: 'ملغي' };
// days = الميعاد المقترح للمكالمة الجاية (null = من غير ميعاد)
const OUT = {
  new:   { label: 'لسه ماتكلمش', tip: 'اتصل بيه وسجّل النتيجة' },
  yes:   { label: 'اقتنع', tip: 'ابعتله لينك الموقع على واتساب، وتابعه لو ماطلبش', days: 2 },
  think: { label: 'بيفكر', tip: 'كلمه تاني', days: 3 },
  price: { label: 'مستني الأسعار', tip: 'كلمه أول ما أسعار الترم التاني تنزل', days: null },
  noans: { label: 'ماردش', tip: 'جرّب تاني في وقت مختلف', days: 1 },
  no:    { label: 'مش مهتم', tip: 'ماتكلموش تاني', days: null },
};
const day = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDay = s => (s === day() ? 'النهارده' : s === day(1) ? 'بكرة' : new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(s + 'T00:00:00')));
const gradeOptions = (sel, first) => `<option value="">${first}</option>` + GRADES.map(g => `<option value="${g.id}"${g.id === sel ? ' selected' : ''}>${esc(g.label)}</option>`).join('');

let ctx, api;
const f = { kind: 'lead', status: 'all', grade: '', q: '' };
const PAGE = 50;
let offset = 0, seq = 0;
const rows = new Map();          // العملاء المعروضين
let orders = {};                 // تليفون ← طلباته
const args = (over = {}) => ({ ...f, today: day(), ...over });

/* عدد مواعيد النهارده على زرار القسم */
export async function refreshDue(c) {
  if (c) { ctx = c; api = c.api; }
  try {
    const n = await api.countCustomers({ kind: 'lead', status: 'due', today: day() });
    $('#dueBadge').hidden = !n; $('#dueBadge').textContent = n;
  } catch { /* العدد مش ضروري */ }
}

export function reloadCustomers() { counts(); load(true); }

export function initCustomers() {
  $('#cGrade').innerHTML = gradeOptions('', 'كل الصفوف');
  $('#cq').addEventListener('input', debounce(() => { f.q = $('#cq').value.trim(); reloadCustomers(); }, 300));
  $('#cGrade').addEventListener('change', () => { f.grade = $('#cGrade').value; reloadCustomers(); });
  $('#cKind').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; f.kind = b.dataset.k; f.status = 'all'; reloadCustomers(); });
  $('#cChips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; f.status = b.dataset.o; reloadCustomers(); });
  $('#cMore').addEventListener('click', () => load(false));
  $('#cAdd').addEventListener('click', () => openForm());
  $('#cImport').addEventListener('click', openImport);
  $('#clist').addEventListener('click', onClick);
  $('#clist').addEventListener('change', onChange);
  initForm();
  initImport();
  reloadCustomers();
}

/* ===================== القايمة ===================== */
async function counts() {
  refreshDue();
  const keys = ['all', 'due', ...Object.keys(OUT)];
  const label = k => (k === 'all' ? 'الكل' : k === 'due' ? 'مواعيد النهارده' : OUT[k].label);
  const seg = n => { $('#cKind').innerHTML = [['lead', 'محتملون'], ['customer', 'عملاء']].map(([k, l], i) => `<button type="button" data-k="${k}" aria-pressed="${f.kind === k}">${l}${n ? ` (${formatNumber(n[i])})` : ''}</button>`).join(''); };
  const chips = n => { $('#cChips').innerHTML = keys.map((k, i) => `<button type="button" class="chip" data-o="${k}" aria-pressed="${f.status === k}">${label(k)}${n ? `<span class="n">${formatNumber(n[i])}</span>` : ''}</button>`).join(''); };
  $('#cChips').hidden = f.kind !== 'lead';
  if (!$('#cKind').children.length) { seg(); chips(); }
  document.querySelectorAll('#cKind button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === f.kind));
  document.querySelectorAll('#cChips .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.o === f.status));
  try {
    const [k, o] = await Promise.all([
      Promise.all(['lead', 'customer'].map(kind => api.countCustomers(args({ kind, status: 'all' })))),
      f.kind === 'lead' ? Promise.all(keys.map(status => api.countCustomers(args({ status })))) : null,
    ]);
    seg(k); if (o) chips(o);
  } catch { /* العدد مش ضروري */ }
}

async function load(reset) {
  const my = ++seq, list = $('#clist'), more = $('#cMore');
  if (reset) { offset = 0; list.innerHTML = '<div class="sk"></div><div class="sk"></div>'; more.hidden = true; }
  more.disabled = true;
  try {
    const data = await api.listCustomers(args(), offset, PAGE);
    const ord = await api.ordersByPhones(data.map(c => c.phone));
    if (my !== seq) return;      // فلتر أحدث اتطلب
    if (reset) { list.innerHTML = ''; rows.clear(); orders = {}; }
    ord.forEach(o => (orders[o.phone] ||= []).push(o));
    offset += data.length;
    const fresh = data.filter(c => !rows.has(c.id));
    data.forEach(c => rows.set(c.id, c));
    list.insertAdjacentHTML('beforeend', fresh.map(cardHTML).join(''));
    more.hidden = data.length < PAGE;
    if (!rows.size) list.innerHTML = emptyHTML();
  } catch (e) {
    if (my !== seq) return;
    if (reset) list.innerHTML = '<div class="empty"><b>مش قادرين نحمّل العملاء</b></div>';
    ctx.handle(e);
  } finally { if (my === seq) more.disabled = false; }
}
function emptyHTML() {
  if (f.q || f.grade) return '<div class="empty"><b>مفيش نتايج</b>جرّب تغيّر البحث أو الصف</div>';
  if (f.kind === 'customer') return '<div class="empty"><b>لسه مفيش عملاء</b>أول ما طلب يبقى "تم التسليم" صاحبه هيظهر هنا لوحده</div>';
  if (f.status === 'due') return '<div class="empty"><b>مفيش مواعيد النهارده</b></div>';
  if (f.status !== 'all') return '<div class="empty"><b>مفيش حد هنا</b></div>';
  return '<div class="empty"><b>لسه مفيش أرقام</b>استورد ملف الإكسل بتاعك، أو ضيف رقم رقم</div>';
}

const kidText = k => [k.name, GRADE[k.grade_id]?.label].filter(Boolean).join(' · ');
function waLink(c) {
  const hi = `أهلاً${c.name ? ' ' + c.name : ''}، معاك ${ctx.storeName()}`;
  const msg = c.kind === 'lead' && c.outcome === 'yes' ? `${hi}. تقدر تحجز كتب الترم التاني من هنا:\n${SITE}` : hi;
  return `https://wa.me/2${c.phone}?text=${encodeURIComponent(msg)}`;
}
function cardHTML(c) {
  const lead = c.kind === 'lead', o = OUT[c.outcome] || OUT.new, id = esc(c.id);
  const calls = [...(c.customer_calls || [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const mine = orders[c.phone] || [];
  const late = lead && c.next_call && c.next_call < day();
  return `<article class="order cust" data-id="${id}" data-kind="${esc(c.kind)}" data-o="${esc(c.outcome)}">
    <div class="o-top">
      <div class="o-who"><b>${esc(c.name || 'من غير اسم')}</b>
        <div class="ph"><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>
          <a class="wa-l" href="tel:${esc(c.phone)}">اتصال</a>
          <a class="wa-l" href="${esc(waLink(c))}" target="_blank" rel="noopener">واتساب</a></div></div>
      <span class="obadge">${lead ? o.label : 'عميل'}</span>
    </div>
    ${c.children.length ? `<div class="kidl">${c.children.map(k => `<span class="kid"${GRADE[k.grade_id] ? ` style="${ctx.stageVars(k.grade_id)}"` : ''}>${esc(kidText(k))}</span>`).join('')}</div>` : ''}
    ${lead ? `<div class="outs" role="group" aria-label="نتيجة المكالمة"><span>كلمته؟</span>${Object.keys(OUT).slice(1).map(k => `<button type="button" class="chip" data-call="${k}" aria-pressed="${c.outcome === k}">${OUT[k].label}</button>`).join('')}</div>
    <div class="nexts${late ? ' late' : ''}"><span><b>الخطوة الجاية:</b> ${o.tip}${c.next_call ? ` — ${esc(fmtDay(c.next_call))}${late ? ' (الميعاد فات)' : ''}` : ''}</span>
      <label>ميعاد المكالمة <input type="date" data-f="next" value="${esc(c.next_call || '')}"></label></div>` : ''}
    <label class="sr" for="cn-${id}">ملاحظات</label>
    <textarea id="cn-${id}" data-f="notes" rows="1" maxlength="4000" placeholder="ملاحظات">${esc(c.notes)}</textarea>
    ${mine.length ? `<details${lead ? '' : ' open'}><summary>طلباته (${mine.length})</summary><ul>${mine.map(x => `<li>#${esc(x.order_no)} · ${esc(ORDER_ST[x.status] || x.status)}${x.total ? ' · ' + formatPrice(x.total) : ''} · ${esc(ctx.fmtDate(x.created_at))}</li>`).join('')}</ul></details>` : ''}
    ${calls.length ? `<details><summary>المكالمات (${calls.length})، آخرها ${esc(ctx.ago(calls[0].created_at))}</summary><ul>${calls.map(k => `<li>${esc(OUT[k.outcome]?.label || k.outcome)} · ${esc(ctx.fmtDate(k.created_at))}</li>`).join('')}</ul></details>` : ''}
    <div class="c-foot">
      ${lead ? '<button type="button" class="btn sm" data-act="convert">اشترى، حوّله لعميل</button>' : c.converted_by === 'manual' ? '<button type="button" class="link" data-act="back">رجّعه محتمل</button>' : ''}
      <button type="button" class="link" data-act="edit">تعديل البيانات والأبناء</button>
      <span class="saved" aria-live="polite"></span>
    </div>
  </article>`;
}
const cardOf = id => $(`#clist [data-id="${CSS.escape(id)}"]`);
function repaint(c) {
  rows.set(c.id, c);
  const el = cardOf(c.id);
  if (!el) return;
  el.outerHTML = cardHTML(c);
  const s = cardOf(c.id).querySelector('.saved');
  s.textContent = 'اتحفظ ✓';
  setTimeout(() => { s.textContent = ''; }, 2000);
}
function drop(id) {
  cardOf(id)?.remove(); rows.delete(id); offset = Math.max(0, offset - 1);
  if (!rows.size) load(true);
}

/* كل حفظ لنفس العميل بيستنى اللي قبله (ملاحظة + ضغطة نتيجة ورا بعض) */
const queue = new Map();
function inOrder(id, fn) {
  const p = (queue.get(id) || Promise.resolve()).then(fn).catch(e => { ctx.handle(e); const c = rows.get(id); if (c && cardOf(id)) cardOf(id).outerHTML = cardHTML(c); });
  queue.set(id, p);
  return p;
}
function onClick(e) {
  const b = e.target.closest('button'), card = e.target.closest('.cust');
  if (!b || !card) return;
  const id = card.dataset.id;
  if (b.dataset.act === 'edit') return openForm(rows.get(id));
  if (b.dataset.call) {
    card.querySelectorAll('[data-call]').forEach(x => { x.disabled = true; });
    return inOrder(id, () => logCall(id, b.dataset.call));
  }
  if (b.dataset.act) { b.disabled = true; inOrder(id, () => setKind(id, b.dataset.act === 'convert')); }
}
function onChange(e) {
  const k = e.target.dataset.f, id = e.target.closest('.cust')?.dataset.id;
  if (!k || !id) return;
  const patch = k === 'notes' ? { notes: e.target.value.trim() } : { next_call: e.target.value || null };
  inOrder(id, async () => { repaint(await api.updateCustomer(id, patch)); if (k === 'next') counts(); });
}
async function logCall(id, outcome) {
  const before = rows.get(id), days = OUT[outcome].days;
  const next = days == null ? null : day(days);
  const callId = await api.logCall(id, outcome, next);
  repaint({ ...before, outcome, next_call: next, customer_calls: [...before.customer_calls, { id: callId, outcome, created_at: new Date().toISOString() }] });
  counts();
  ctx.toast(`اتسجلت: ${OUT[outcome].label}${next ? `، الميعاد الجاي ${fmtDay(next)}` : ''}`, {
    ms: 6000, action: 'تراجع', onAction: () => inOrder(id, async () => {
      await api.deleteCall(callId);
      repaint(await api.updateCustomer(id, { outcome: before.outcome, next_call: before.next_call }));
      counts();
    }),
  });
}
async function setKind(id, toCustomer) {
  const before = rows.get(id);
  const patch = toCustomer ? { kind: 'customer', next_call: null, converted_at: new Date().toISOString(), converted_by: 'manual' }
    : { kind: 'lead', converted_at: null, converted_by: null };
  await api.updateCustomer(id, patch);
  drop(id); counts();
  ctx.toast(toCustomer ? `${before.name || before.phone} بقى عميل` : `${before.name || before.phone} رجع محتمل`, {
    ms: 6000, action: 'تراجع', onAction: async () => {
      const { kind, next_call, converted_at, converted_by } = before;
      try { await api.updateCustomer(id, { kind, next_call, converted_at, converted_by }); reloadCustomers(); } catch (e) { ctx.handle(e); }
    },
  });
}

/* ===================== إضافة / تعديل ===================== */
let editing = null;
const kidRow = (k = {}) => `<div class="kidrow"><input aria-label="اسم الابن" maxlength="60" placeholder="الاسم (اختياري)" value="${esc(k.name || '')}">
  <select aria-label="الصف">${gradeOptions(k.grade_id, 'اختار الصف')}</select>
  <button type="button" class="icon-btn" data-rm aria-label="شيل الابن">✕</button></div>`;
function openForm(c = null) {
  editing = c;
  $('#custTitle').textContent = c ? 'تعديل العميل' : 'إضافة عميل محتمل';
  $('#cuName').value = c?.name || '';
  $('#cuPhone').value = c?.phone || '';
  $('#cuNotes').value = c?.notes || '';
  $('#cuKids').innerHTML = (c?.children.length ? c.children : [{}]).map(kidRow).join('');
  $('#cuErr').textContent = '';
  $('#cuDelete').hidden = !c;
  $('#custDlg').showModal();
}
function initForm() {
  $('#cuAddKid').addEventListener('click', () => { $('#cuKids').insertAdjacentHTML('beforeend', kidRow()); $('#cuKids').lastElementChild.querySelector('input').focus(); });
  $('#cuKids').addEventListener('click', e => { if (e.target.closest('[data-rm]')) e.target.closest('.kidrow').remove(); });
  $('#cuDelete').addEventListener('click', async () => {
    const c = editing;
    if (!await ctx.confirmBox(`هتحذف ${c.name || c.phone} ومعاه الملاحظات وسجل المكالمات. مش هينفع ترجّعه.`, 'احذف')) return;
    try { await api.deleteCustomer(c.id); $('#custDlg').close(); drop(c.id); counts(); ctx.toast('اتحذف'); } catch (e) { ctx.handle(e); }
  });
  $('#custForm').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#cuErr'), btn = $('#cuSave'), phone = normalizePhone($('#cuPhone').value);
    err.textContent = '';
    if (!isValidPhone(phone)) { err.textContent = 'اكتب رقم موبايل صحيح: 11 رقم ويبدأ بـ 01.'; return $('#cuPhone').focus(); }
    const children = [...document.querySelectorAll('#cuKids .kidrow')]
      .map(r => ({ name: r.querySelector('input').value.trim(), grade_id: r.querySelector('select').value })).filter(k => k.name || k.grade_id);
    const row = { name: $('#cuName').value.trim(), phone, notes: $('#cuNotes').value.trim(), children };
    ctx.busy(btn, true, 'جاري الحفظ…');
    try {
      if (editing) {
        const c = await api.updateCustomer(editing.id, row);
        if (c.phone !== editing.phone) reloadCustomers(); else repaint(c);
      } else {
        await api.addCustomer(row);
        Object.assign(f, { kind: 'lead', status: 'all', grade: '', q: '' }); $('#cq').value = ''; $('#cGrade').value = '';
        reloadCustomers(); ctx.toast('اتضاف ✓');
      }
      $('#custDlg').close();
    } catch (x) {
      if (x.code === 'duplicate') { err.textContent = 'الرقم ده موجود عندك قبل كده. دوّر عليه في البحث.'; $('#cuPhone').focus(); } else ctx.handle(x);
    } finally { ctx.busy(btn, false); }
  });
}

/* ===================== الاستيراد ===================== */
let sheets = [], sheetNo = 0, table = null, plan = null, planSeq = 0;
function openImport() { step(1); $('#impText').value = ''; $('#impDlg').showModal(); }
function step(n) {
  $('#impStep1').hidden = n !== 1; $('#impStep2').hidden = n !== 2;
  $('#impBack').hidden = n !== 2; $('#impGo').hidden = n !== 2;
  $('#impErr').textContent = '';
  if (n === 1) { $('#impFile').value = ''; planSeq++; plan = null; }
}
function initImport() {
  const dropBox = $('#impDrop');
  $('#impFile').addEventListener('change', e => e.target.files[0] && readFile(e.target.files[0]));
  ['dragover', 'dragleave', 'drop'].forEach(t => dropBox.addEventListener(t, e => {
    e.preventDefault(); dropBox.classList.toggle('over', t === 'dragover');
    if (t === 'drop' && e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
  }));
  $('#impTpl').addEventListener('click', () => downloadTemplate().catch(() => { $('#impErr').textContent = 'مش قادرين نجهّز النموذج. اتأكد من الإنترنت.'; }));
  $('#impParse').addEventListener('click', () => {
    if (!$('#impText').value.trim()) { $('#impErr').textContent = 'الصق الأرقام الأول، أو اختار ملف.'; return $('#impText').focus(); }
    showSheets([{ name: '', rows: textToRows($('#impText').value) }]);
  });
  $('#impBack').addEventListener('click', () => step(1));
  $('#impStep2').addEventListener('change', e => {
    if (e.target.id === 'impSheet') { sheetNo = Number(e.target.value); pickSheet(); }
    else if (e.target.dataset.col) { table.cols[e.target.dataset.col] = e.target.value; makePlan(); }
  });
  $('#impForm').addEventListener('submit', e => { e.preventDefault(); if (plan) runImport(); });
}
async function readFile(file) {
  const err = $('#impErr'), title = $('#impDrop b');
  err.textContent = ''; title.textContent = 'جاري قراءة الملف…';
  try {
    if (file.size > 15e6) { err.textContent = 'الملف أكبر من 15 ميجا.'; return; }
    const s = await fileToSheets(file);
    if (!s.length) { err.textContent = 'الملف فاضي.'; return; }
    showSheets(s);
  } catch (e) {
    console.error(e);
    err.textContent = e.message === 'xlsx' ? 'مش قادرين نحمّل قارئ الإكسل. اتأكد من الإنترنت.' : 'مش قادرين نقرا الملف. اتأكد إنه ملف Excel ومش مقفول بكلمة سر.';
  } finally { title.textContent = 'اختار ملف الإكسل'; $('#impFile').value = ''; }
}
function showSheets(s) { sheets = s; sheetNo = 0; step(2); pickSheet(); }
function pickSheet() { table = guessColumns(sheets[sheetNo].rows); makePlan(); }

// بيقارن الملف باللي متسجل: مين جديد، ومين موجود وهتتضاف له بيانات
async function makePlan() {
  const my = ++planSeq, go = $('#impGo'), err = $('#impErr');
  plan = null; err.textContent = ''; go.disabled = true; go.textContent = 'جاري المراجعة…';
  const res = buildPeople(table.body, table.cols);
  paintPlan(res, null);
  if (!table.cols.includes('phone')) { err.textContent = 'اختار العمود اللي فيه أرقام التليفون.'; go.textContent = 'استيراد'; return; }
  try {
    const old = new Map((await api.customersByPhones(res.people.map(p => p.phone))).map(c => [c.phone, c]));
    if (my !== planSeq) return;
    const add = [], edit = [];
    for (const p of res.people) {
      const c = old.get(p.phone);
      if (!c) { add.push(p); continue; }
      const patch = { name: c.name || p.name, children: mergeChildren(c.children, p.children), notes: mergeNotes(c.notes, p.notes) };
      if (patch.name !== c.name || patch.notes !== c.notes || JSON.stringify(patch.children) !== JSON.stringify(mergeChildren(c.children, []))) edit.push({ id: c.id, patch });
    }
    plan = { add, edit };
    paintPlan(res, { add: add.length, edit: edit.length, same: old.size - edit.length });
    const n = add.length + edit.length;
    go.disabled = !n; go.textContent = n ? `استيراد ${formatNumber(n)} عميل` : 'مفيش جديد';
  } catch (e) { if (my === planSeq) { ctx.handle(e); go.textContent = 'استيراد'; } }
}
function paintPlan(res, n) {
  const num = v => (n ? formatNumber(v) : '…');
  const focus = document.activeElement?.dataset?.col;
  $('#impStep2').innerHTML = `
    ${sheets.length > 1 ? `<div class="field"><label for="impSheet">الورقة</label><select id="impSheet">${sheets.map((s, i) => `<option value="${i}"${i === sheetNo ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>` : ''}
    <div class="imp-sum"><div><b>${num(n?.add)}</b>جديد هيتضاف</div><div><b>${num(n?.edit)}</b>موجود وهتتكمّل بياناته</div><div><b>${num(n?.same)}</b>موجود زي ما هو</div><div><b>${formatNumber(res.bad.length)}</b>مش هيتضاف</div></div>
    ${res.bad.length ? `<details class="imp-bad"><summary>شوف اللي مش هيتضاف</summary><ul>${res.bad.slice(0, 100).map(b => `<li>${esc(b.why)}: ${esc(b.text)}</li>`).join('')}</ul></details>` : ''}
    ${res.unknownGrades ? `<p class="sm">في ${formatNumber(res.unknownGrades)} صف مش مفهوم، هيتكتب في ملاحظات العميل عشان مايضيعش.</p>` : ''}
    <b>الأعمدة</b> <span class="muted sm">اتعرفنا عليها لوحدنا، غيّر أي واحد لو غلط</span>
    <div class="imp-t"><table><tr>${table.cols.map((k, i) => `<th><select data-col="${i}" aria-label="نوع العمود ${i + 1}">${Object.entries(FIELDS).map(([v, l]) => `<option value="${v}"${v === k ? ' selected' : ''}>${l}</option>`).join('')}</select></th>`).join('')}</tr>
      ${table.header.some(Boolean) ? `<tr>${table.header.map(h => `<th>${esc(h)}</th>`).join('')}</tr>` : ''}
      ${table.body.slice(0, 3).map(r => `<tr>${table.cols.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</table></div>
    <b>النتيجة</b> <span class="muted sm">أول 5</span>
    <div class="imp-t"><table><tr><th>الاسم</th><th>التليفون</th><th>الأبناء</th><th>ملاحظات</th></tr>
      ${res.people.slice(0, 5).map(p => `<tr><td>${esc(p.name || 'من غير اسم')}</td><td dir="ltr">${esc(p.phone)}</td><td>${esc(p.children.map(kidText).join('، '))}</td><td>${esc(p.notes)}</td></tr>`).join('')}</table></div>`;
  if (focus) $(`#impStep2 [data-col="${focus}"]`)?.focus();
}
async function runImport() {
  const { add, edit } = plan, btn = $('#impGo');
  ctx.busy(btn, true, 'جاري الاستيراد…');
  try {
    if (add.length) await api.insertCustomers(add.map(p => ({ name: p.name, phone: p.phone, children: p.children, notes: p.notes.slice(0, 4000) })));
    for (let i = 0; i < edit.length; i += 5) await Promise.all(edit.slice(i, i + 5).map(x => api.updateCustomer(x.id, x.patch)));
    $('#impDlg').close();
    ctx.toast(`اتضاف ${formatNumber(add.length)} عميل${edit.length ? ` واتكمّلت بيانات ${formatNumber(edit.length)}` : ''}`, { ms: 6000 });
  } catch (e) { ctx.handle(e); makePlan(); }
  finally { ctx.busy(btn, false); reloadCustomers(); }
}

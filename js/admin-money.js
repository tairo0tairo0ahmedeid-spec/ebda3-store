// متابعة الفلوس (الدفعات) + قايمة "الأسعار نزلت"
import { GRADES, DEFAULT_SETTINGS, fillTemplate } from './config.js';
import { escapeHtml as esc, formatNumber as num, formatPrice } from './utils.js';

const $ = s => document.querySelector(s);
const GRADE = Object.fromEntries(GRADES.map(g => [g.id, g]));
const METHOD = { cash: 'كاش', instapay: 'إنستاباي' };
const count = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${num(n)} ${few}` : `${num(n)} ${many}`);
export const ordersCount = n => count(n, 'طلب واحد', 'طلبين', 'طلبات', 'طلب');
const day = iso => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' }).format(new Date(iso));
let ctx;

/* ===================== سطر الفلوس في كارت الطلب ===================== */
export function moneyHTML(o) {
  const paid = o.paid || 0, due = o.total - paid, off = o.status === 'cancelled';
  if (off && !paid) return '';
  const state = off ? `<b class="m-due">الطلب ملغي ودافع ${formatPrice(paid)}</b>`
    : !o.total ? (paid ? `دفع <b>${formatPrice(paid)}</b> · السعر لسه` : 'السعر لسه ماتحددش')
    : due > 0 ? (paid ? `دفع <b>${num(paid)}</b> من ${num(o.total)} · <b class="m-due">فاضل ${formatPrice(due)}</b>` : `<b class="m-due">لسه مادفعش</b>`)
    : due < 0 ? `<b class="m-ok">مدفوع بالكامل ✓</b> وليه ${formatPrice(-due)} زيادة` : '<b class="m-ok">مدفوع بالكامل ✓</b>';
  const pays = [...(o.order_payments || [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return `<div class="o-money"><div class="m-row"><span>${state}</span>${off ? '' : `<button type="button" class="btn sm" data-m="open" aria-expanded="false">+ سجّل دفعة</button>`}</div>
    ${pays.length ? `<ul class="m-pays">${pays.map(p => `<li>${num(p.amount)} ${METHOD[p.method] || ''} · ${esc(day(p.created_at))}<button type="button" data-m="del" data-pay="${esc(p.id)}" data-amount="${p.amount}" aria-label="حذف دفعة ${num(p.amount)} جنيه">✕</button></li>`).join('')}</ul>` : ''}
    ${off ? '' : `<form class="m-form" data-due="${o.total ? Math.max(due, 0) : ''}" hidden novalidate>
      <label><span class="sr">المبلغ بالجنيه</span><input name="amount" type="number" inputmode="numeric" min="1" step="1" placeholder="المبلغ" value="${o.total && due > 0 ? due : ''}"></label>
      <label><span class="sr">طريقة الدفع</span><select name="method"><option value="cash">كاش</option><option value="instapay">إنستاباي</option></select></label>
      <button type="submit" class="btn sm primary">حفظ</button></form>`}</div>`;
}

/* ===================== المربعات اللي فوق الطلبات ===================== */
export async function loadMoney() {
  try {
    const [m, w] = await Promise.all([ctx.api.moneySummary(), ctx.api.priceWaiting()]);
    const tile = (label, n, sub = '', cls = '') => `<div class="m-tile ${cls}"><span>${label}</span><b>${formatPrice(n)}</b><small>${sub}</small></div>`;
    $('#moneyBox').innerHTML = tile('اتحصّل', m.cash + m.instapay, `كاش ${num(m.cash)} · إنستاباي ${num(m.instapay)}`)
      + tile('اتحصّل النهارده', m.today)
      + tile('لسه عند الناس', m.due, m.due_orders ? ordersCount(m.due_orders) : 'مفيش')
      + (m.refund ? tile('مدفوع في طلبات ملغية', m.refund, 'محتاج يرجع لأصحابه', 'bad') : '');
    waiting = w;
    const todo = w.filter(o => !o.price_msg_at), ready = todo.filter(isReady).length;
    $('#priceBar').hidden = !w.length;
    $('#priceBarTxt').textContent = ready ? `الأسعار نزلت — جاهز للإرسال: ${ordersCount(ready)}`
      : todo.length ? `مستنيين الأسعار: ${ordersCount(todo.length)}` : 'كل اللي كانوا مستنيين الأسعار اتبعتلهم ✓';
    $('#priceOpen').className = ready ? 'btn sm primary' : 'btn sm';
  } catch (e) { console.error(e); }
}

/* ===================== قايمة الأسعار نزلت ===================== */
let waiting = [], view = 'ready';
const isReady = o => (o.items || []).length > 0 && o.items.every(i => i.price > 0);
const total = o => o.items.reduce((t, i) => t + i.price * i.qty, 0);
const VIEWS = { ready: ['جاهز للإرسال', o => !o.price_msg_at && isReady(o)], wait: ['مستني أسعار', o => !o.price_msg_at && !isReady(o)], sent: ['اتبعتلهم', o => !!o.price_msg_at] };

function message(o) {
  const s = ctx.settings(), t = total(o), pay = s.instapay_enabled === 'true' && s.instapay_number;
  const amount = o.paid > 0 ? `${formatPrice(t)} (دفعت ${num(o.paid)}، فاضل ${num(Math.max(t - o.paid, 0))})` : formatPrice(t);
  const books = o.items.map(i => `• ${i.book_name} (${GRADE[i.grade_id]?.label || ''})${i.qty > 1 ? ` × ${i.qty}` : ''}: ${formatPrice(i.price * i.qty)}`).join('\n');
  // من غير بيانات تحويل: السطر كله بيتشال
  const tpl = (s.price_msg || DEFAULT_SETTINGS.price_msg).split('\n').filter(l => pay || !l.includes('{بيانات_التحويل}')).join('\n');
  return fillTemplate(tpl.replaceAll('{الكتب}', () => books).replaceAll('{بيانات_التحويل}', () => `${s.instapay_number} باسم ${s.instapay_name}`), { orderNo: o.order_no, amount, name: o.customer_name });
}
function renderPrices() {
  const n = Object.fromEntries(Object.entries(VIEWS).map(([k, [, f]]) => [k, waiting.filter(f).length]));
  $('#priceTabs').innerHTML = Object.entries(VIEWS).map(([k, [l]]) => `<button type="button" class="chip" data-v="${k}" aria-pressed="${k === view}">${l}<span class="n">${num(n[k])}</span></button>`).join('');
  const rows = waiting.filter(VIEWS[view][1]);
  $('#priceList').innerHTML = rows.length ? rows.map(o => `<article class="p-row" data-id="${esc(o.id)}">
      <div class="p-h"><b>#${esc(o.order_no)} ${esc(o.customer_name)}</b>${view === 'wait' ? '' : `<span class="tot">${formatPrice(total(o))}</span>`}</div>
      <ul>${o.items.map(i => `<li><span>${esc(i.book_name)} <small>${esc(GRADE[i.grade_id]?.short || '')}</small>${i.qty > 1 ? ` × ${i.qty}` : ''}</span><span>${i.price > 0 ? num(i.price * i.qty) : '<b class="m-due">من غير سعر</b>'}</span></li>`).join('')}</ul>
      ${view === 'wait' ? '' : `<div class="p-f"><a class="btn sm${view === 'ready' ? ' primary' : ''}" data-send href="https://wa.me/2${esc(o.phone.replace(/\D/g, ''))}?text=${encodeURIComponent(message(o))}" target="_blank" rel="noopener">${view === 'ready' ? 'ابعت السعر على واتساب' : 'ابعت تاني'}</a>${view === 'sent' ? `<small>اتفتحت ${esc(day(o.price_msg_at))}</small>` : ''}</div>`}
    </article>`).join('')
    : `<div class="empty"><b>${view === 'ready' ? 'مفيش طلبات جاهزة' : view === 'wait' ? 'مفيش طلبات مستنية أسعار' : 'لسه مابعتش لحد'}</b>${view === 'ready' && n.wait ? 'حط أسعار الكتب من قسم الكتب، والطلبات هتظهر هنا لوحدها.' : ''}</div>`;
}

/* ===================== التشغيل ===================== */
export function initMoney(c) {
  ctx = c;
  const list = $('#olist');
  list.addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    const card = b.closest('.order');
    if (b.dataset.m === 'open') {
      const f = card.querySelector('.m-form');
      f.hidden = !f.hidden; b.setAttribute('aria-expanded', !f.hidden);
      if (!f.hidden) f.elements.amount.select();
      return;
    }
    if (!await ctx.confirmBox(`تحذف دفعة ${formatPrice(b.dataset.amount)}؟`, 'احذف')) return;
    b.disabled = true;
    try { await ctx.api.deletePayment(b.dataset.pay); await ctx.refreshOrder(card.dataset.id); loadMoney(); }
    catch (x) { b.disabled = false; ctx.handle(x); }
  });
  list.addEventListener('submit', async e => {
    const f = e.target.closest('.m-form'); if (!f) return;
    e.preventDefault();
    const btn = f.querySelector('button'), id = f.closest('.order').dataset.id, amount = Number(f.elements.amount.value), due = f.dataset.due;
    if (btn.disabled) return;
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) { ctx.toast('اكتب المبلغ رقم صحيح.', { type: 'err' }); return f.elements.amount.focus(); }
    ctx.busy(btn, true);
    try {
      if (due !== '' && amount > Number(due) && !await ctx.confirmBox(`المبلغ أكتر من الفاضل (${formatPrice(due)}). تسجّله برضه؟`, 'سجّل')) return;
      await ctx.api.addPayment(id, amount, f.elements.method.value);
      await ctx.refreshOrder(id);
      ctx.toast(`اتسجّل ${formatPrice(amount)} ✓`); loadMoney();
    } catch (x) { ctx.handle(x); }
    finally { ctx.busy(btn, false); }
  });

  $('#priceOpen').addEventListener('click', async () => {
    await loadMoney();
    view = Object.keys(VIEWS).find(k => waiting.some(VIEWS[k][1])) || 'ready';
    renderPrices(); $('#priceDlg').showModal();
  });
  $('#priceTabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { view = b.dataset.v; renderPrices(); } });
  $('#priceDlg').addEventListener('close', () => ctx.reload());
  // الرابط بيفتح واتساب على طول، وفي نفس الوقت السعر بيتثبّت على الطلب
  $('#priceList').addEventListener('click', async e => {
    const a = e.target.closest('[data-send]'); if (!a) return;
    const o = waiting.find(x => x.id === a.closest('.p-row').dataset.id);
    if (o.price_msg_at) return;
    const said = total(o);
    try {
      const saved = await ctx.api.priceOrder(o.id);
      if (saved !== said) ctx.toast(`سعر طلب #${o.order_no} اتغيّر: بقى ${formatPrice(saved)}. راجع الرسالة قبل ما تبعتها.`, { type: 'err', ms: 9000 });
      await loadMoney();
    } catch (x) {
      ctx.toast(`السعر ماتسجلش على طلب #${o.order_no}. دوس على الزرار تاني.`, { type: 'err', ms: 8000 });
      if (x.code === 'auth') ctx.handle(x);
    }
    renderPrices();
  });
}

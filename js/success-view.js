// رسالة تأكيد الطلب — مشتركة بين الموقع والمعاينة في لوحة الإدارة
import { fillTemplate } from './config.js';
import { escapeHtml as esc, formatPrice } from './utils.js';

const WA_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z" opacity=".25"/><path d="M9 7.5c.3 0 .5 0 .7.5l.8 1.9c.1.2 0 .4-.1.6l-.5.6c-.1.2-.2.3 0 .6a7 7 0 0 0 3.4 3c.2.1.4.1.5-.1l.7-.8c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.3.4.5 0 .8-.6 1.6-1.6 1.8-.9.2-2.2 0-4-1a9.5 9.5 0 0 1-3.7-4.2c-.6-1.4-.4-2.5.2-3.2.3-.3.5-.3.8-.3Z"/></svg>';

// نص من الإعدادات → HTML آمن (المتغيرات بتتعوض، والسطور الجديدة بتفضل سطور)
const text = (t, vars) => esc(fillTemplate(t, vars)).replace(/\n/g, '<br>');

// 01095619865 → 010 9561 9865
export const spacedPhone = p => String(p).replace(/^(\d{3})(\d{4})(\d+)$/, '$1 $2 $3');

export function successHTML(s, { orderNo, total, name }) {
  const vars = { orderNo, amount: formatPrice(total), name };
  const num = String(s.instapay_number || '').replace(/\D/g, '');
  const wa = String(s.whatsapp_number || '').replace(/\D/g, '');
  let pay = '';
  if (s.instapay_enabled === 'true' && num && Number(total) > 0) {   // مفيش تحويل لو السعر لسه ماتحددش
    const msg = fillTemplate(s.instapay_wa_text, vars);
    pay = `<div class="pay">
      <div class="pay-h"><span class="ip" aria-hidden="true">InstaPay</span>${s.instapay_title ? `<b>${text(s.instapay_title, vars)}</b>` : ''}</div>
      <div class="pay-n"><span dir="ltr" class="ip-num">${esc(spacedPhone(num))}</span>
        <button type="button" class="copy" data-num="${esc(num)}">نسخ الرقم</button></div>
      ${s.instapay_name ? `<div class="pay-name">باسم: <b>${esc(s.instapay_name)}</b></div>` : ''}
      ${s.instapay_note ? `<p>${text(s.instapay_note, vars)}</p>` : ''}
      ${wa ? `<a class="btn btn-wa" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${WA_ICON} ابعت صورة التحويل</a>` : ''}
    </div>`;
  }
  return `<svg class="ck" viewBox="0 0 100 100" aria-hidden="true"><circle class="c1" cx="50" cy="50" r="44"/><path class="c2" d="M30 52l13 13 27-29"/></svg>
    <h4>${text(s.success_title || 'تم استلام طلبك بنجاح', vars)}</h4>
    <div class="no">#${esc(orderNo)}</div>
    ${pay}
    ${s.success_message ? `<p>${text(s.success_message, vars)}</p>` : ''}
    <p class="sl">${esc(s.slogan)}</p>`;
}

// زرار "نسخ الرقم"
export function bindCopy(root) {
  root.querySelector('.pay .copy')?.addEventListener('click', async e => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(b.dataset.num); }
    catch {
      const r = document.createRange(); r.selectNodeContents(root.querySelector('.ip-num'));
      getSelection().removeAllRanges(); getSelection().addRange(r);
    }
    b.textContent = 'اتنسخ ✓';
    setTimeout(() => { b.textContent = 'نسخ الرقم'; }, 2000);
  });
}

// أدوات مشتركة بين الموقع ولوحة الإدارة

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

// الأسعار أرقام صحيحة بالجنيه، بأرقام إنجليزية دايماً (مهما كانت لغة الجهاز)
export const formatNumber = n => Number(n || 0).toLocaleString('en-US');
export const formatPrice = n => formatNumber(n) + ' جنيه';

// ٠١٢ → 012 ، يشيل المسافات والرموز، و +20 / 0020 / 20 في الأول → 0
export function normalizePhone(v) {
  const s = String(v ?? '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[^\d+]/g, '');
  return s.replace(/^(\+20|0020|20)(?=1)/, '0').replace(/\+/g, '');
}
export const isValidPhone = p => /^01[0-9]{9}$/.test(p);

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// localStorage آمن (وضع التصفح الخفي أو التخزين المقفول مايكسرش الموقع)
export const store = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* تجاهل */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* تجاهل */ } },
};

// تظليل كلمة البحث بأمان: النص بيتهرّب حتة حتة (مفيش HTML خام)
export function highlight(text, query) {
  const t = String(text ?? '');
  if (!query) return escapeHtml(t);
  const lower = foldArabic(t), q = foldArabic(query);
  let out = '', i = 0, j;
  while ((j = lower.indexOf(q, i)) !== -1) {
    out += escapeHtml(t.slice(i, j)) + '<mark>' + escapeHtml(t.slice(j, j + q.length)) + '</mark>';
    i = j + q.length;
  }
  return out + escapeHtml(t.slice(i));
}

// للبحث: يوحّد الهمزات والتاء المربوطة والياء عشان "الاضواء" تلاقي "الأضواء"
// (حرف بحرف، فطول النص مابيتغيرش ومواضع التظليل بتفضل صح)
export function foldArabic(s) {
  return String(s ?? '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
}

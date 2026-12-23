// نسخة احتياطية: كل البيانات في ملف إكسيل واحد
import { GRADES } from './config.js';
import { loadXlsx } from './customers-import.js';

const G = Object.fromEntries(GRADES.map(g => [g.id, g.label]));
const p2 = n => String(n).padStart(2, '0');
const date = iso => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const STATUS = { new: 'جديد', contacted: 'تم التواصل', delivered: 'تم التسليم', cancelled: 'ملغي' };
const OUT = { new: 'لسه ماتكلمش', yes: 'اقتنع', think: 'بيفكر', price: 'مستني الأسعار', noans: 'ماردش', no: 'مش مهتم' };
const METHOD = { cash: 'كاش', instapay: 'إنستاباي' };

// بيجيب كل الصفحات. لو صف اتضاف في النص مايتكررش
async function all(page) {
  const m = new Map();
  for (let off = 0; ; off += 500) {
    const rows = await page(off, 500);
    rows.forEach(r => m.set(r.id, r));
    if (rows.length < 500) return [...m.values()];
  }
}
export async function downloadBackup(api) {
  const [X, orders, leads, clients, books, settings, nOrders] = await Promise.all([
    loadXlsx(), all((o, l) => api.listOrders({}, o, l)), all((o, l) => api.listCustomers({ kind: 'lead' }, o, l)),
    all((o, l) => api.listCustomers({ kind: 'customer' }, o, l)), api.listBooks(), api.getSettings(), api.countOrders({})]);
  if (orders.length < nOrders) throw new Error('incomplete');
  const people = [...leads, ...clients];
  const sheets = {
    'الطلبات': [['رقم الطلب', 'التاريخ', 'الاسم', 'التليفون', 'الحالة', 'الإجمالي', 'المدفوع', 'الفاضل', 'ملاحظة'],
      ...orders.map(o => [o.order_no, date(o.created_at), o.customer_name, o.phone, STATUS[o.status] || o.status, o.total, o.paid, o.total - o.paid, o.admin_note || ''])],
    'كتب الطلبات': [['رقم الطلب', 'الصف', 'الكتاب', 'العدد', 'سعر النسخة'],
      ...orders.flatMap(o => o.order_items.map(i => [o.order_no, G[i.grade_id] || i.grade_id, i.book_name, i.qty, i.unit_price]))],
    'المدفوعات': [['رقم الطلب', 'التاريخ', 'المبلغ', 'الطريقة'],
      ...orders.flatMap(o => (o.order_payments || []).map(p => [o.order_no, date(p.created_at), p.amount, METHOD[p.method] || p.method]))],
    'العملاء': [['الاسم', 'التليفون', 'النوع', 'النتيجة', 'المكالمة الجاية', 'الأبناء', 'ملاحظات', 'اتضاف يوم'],
      ...people.map(c => [c.name, c.phone, c.kind === 'customer' ? 'عميل' : 'محتمل', OUT[c.outcome] || c.outcome, c.next_call || '',
        c.children.map(k => [k.name, G[k.grade_id]].filter(Boolean).join(' - ')).join(' | '), c.notes || '', date(c.created_at)])],
    'المكالمات': [['التليفون', 'التاريخ', 'النتيجة'], ...people.flatMap(c => c.customer_calls.map(k => [c.phone, date(k.created_at), OUT[k.outcome] || k.outcome]))],
    'الكتب': [['الصف', 'الكتاب', 'السعر', 'ظاهر', 'النوع', 'الوصف', 'صورة الغلاف'],
      ...books.map(b => [G[b.grade_id] || b.grade_id, b.name, b.price ?? '', b.is_active ? 'أيوه' : 'لا', b.kind === 'package' ? 'باكدج' : 'كتاب', b.description || '', b.image_url || ''])],
    'الإعدادات': [['الإعداد', 'القيمة'], ...Object.entries(settings)],
  };
  const wb = X.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = X.utils.aoa_to_sheet(rows);
    ws['!cols'] = rows[0].map((_, c) => ({ wch: Math.min(45, Math.max(10, ...rows.slice(0, 200).map(r => String(r[c] ?? '').length + 2))) }));
    X.utils.book_append_sheet(wb, ws, name);
  }
  const d = new Date();
  X.writeFile(wb, `نسخة-احتياطية-إبداع-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.xlsx`);
  return { orders: orders.length, customers: people.length, books: books.length };
}

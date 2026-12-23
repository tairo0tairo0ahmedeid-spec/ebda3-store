// تحويل جدول (إكسل أو نص ملصوق) لعملاء: من غير أي DOM عشان يتجرّب لوحده
import { GRADES } from './config.js';
import { foldArabic, normalizePhone, isValidPhone } from './utils.js';

export const FIELDS = { skip: 'تجاهل', name: 'اسم ولي الأمر', phone: 'التليفون', child: 'اسم الابن', grade: 'الصف', notes: 'ملاحظات' };

const clean = v => String(v ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const latin = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const norm = v => foldArabic(latin(clean(v)));

/* ---------- التليفون ---------- */
// الإكسل بيشيل الصفر اللي في الأول: 1012345678 → 01012345678
function fixPhone(v) {
  let p = normalizePhone(v);
  if (/^1[0-9]{9}$/.test(p)) p = '0' + p;
  return isValidPhone(p) ? p : '';
}
// خانة ممكن يكون فيها أكتر من رقم أو رقم ومعاه اسم
export function readPhones(v) {
  const s = latin(clean(v));
  const out = [];
  const rest = s.replace(/\+?\d(?:[\s().-]?\d){8,13}/g, m => { const p = fixPhone(m); if (p) { out.push(p); return ' '; } return m; });
  if (!out.length) { const p = fixPhone(s); if (p && !/[^\d\s+().-]/.test(s)) return { phones: [p], rest: '' }; }
  return { phones: [...new Set(out)], rest: clean(rest.replace(/[\/|,،:;-]+/g, ' ')) };
}

/* ---------- الصف ---------- */
const NUMS = [
  [/سادس|سته/, 6], [/خامس|خمسه/, 5], [/رابع|اربعه/, 4], [/ثالث|تالت|ثلاثه|تلاته/, 3], [/ثاني|تاني/, 2], [/اول|واحد/, 1],
];
const HIGH = [[/سابع/, 7], [/ثامن|تامن/, 8], [/تاسع/, 9], [/عاشر/, 10]];
function part(text) {
  const s = norm(text);
  if (!s) return {};
  const stage = /kg|كي ?جي|رياض|حضان/.test(s) ? 'kg'
    : /ابتدا|ابتدئ|بتدائ|prim|(^|[\s\d])(ب|اب)$/.test(s) ? 'pri'
    : /عداد|prep|(^|[\s\d])(ع|اع)$/.test(s) ? 'prep'
    : /ثانو|تانو|sec|(^|[\s\d])ث$/.test(s) ? 'sec' : '';
  const abs = HIGH.find(([re]) => re.test(s));
  if (abs && !stage) return { id: 'grade' + abs[1] };
  const d = s.match(/\d+/);
  const n = d ? Number(d[0]) : (NUMS.find(([re]) => re.test(s)) || [])[1];
  if (/grade|جريد/.test(s) && n >= 1 && n <= 12 && !stage) return { id: 'grade' + n };
  return { stage, n };
}
function toId({ id, stage, n }) {
  if (id) return id;
  if (!stage || !n) return '';
  const max = { kg: 2, pri: 6, prep: 3, sec: 3 }[stage];
  if (n > max) return '';
  return stage === 'kg' ? 'kg' + n : 'grade' + (n + { pri: 0, prep: 6, sec: 9 }[stage]);
}
// "ثالث وخامس ابتدائي" → [grade3, grade5]
export function readGrades(v) {
  const s = clean(v);
  if (!s) return { ids: [], bad: false };
  const exact = GRADES.find(g => norm(g.label) === norm(s) || norm(g.short) === norm(s));
  if (exact) return { ids: [exact.id], bad: false };
  const parts = s.split(/[,،+&\/\\|؛;\n-]+|\s+و\s*/).map(part).filter(p => p.id || p.stage || p.n);
  for (let i = parts.length - 2; i >= 0; i--) if (!parts[i].id && !parts[i].stage) parts[i].stage = parts[i + 1].stage;
  const wanted = parts.filter(p => p.id || p.n);
  const ids = [...new Set(wanted.map(toId).filter(Boolean))];
  return { ids, bad: !ids.length || wanted.some(p => !toId(p)) };
}

/* ---------- الأعمدة ---------- */
function headerField(h) {
  const s = norm(h);
  if (!s || /مسلسل|^م$|^#$|كود|عنوان|تاريخ/.test(s)) return '';
  if (/تلي?فون|موبايل|موبيل|محمول|هاتف|جوال|واتس|phone|mobile|whats|^رقم( ولي.*)?$/.test(s)) return 'phone';
  if (/ملاحظ|تعليق|note/.test(s)) return 'notes';
  if (/صف|سنه|مرحله|فرقه|grade|class/.test(s)) return 'grade';
  if (/ابن|ابناء|اولاد|طالب|طفل|تلميذ|child|student/.test(s)) return 'child';
  if (/اسم|ولي|عميل|name/.test(s)) return 'name';
  return '';
}
const filled = r => r.some(c => clean(c));

// بيرجع: هل أول صف عناوين، ونوع كل عمود
export function guessColumns(rows) {
  rows = rows.filter(filled);
  const width = Math.max(0, ...rows.map(r => r.length));
  // ممكن يكون فيه سطر عنوان كبير فوق الجدول، فبندوّر على سطر العناوين في أول 6
  let head = -1, best = 0;
  for (let i = 0; i < Math.min(6, rows.length); i++) {
    const row = Array.from(rows[i], clean);
    if (row.some(c => readPhones(c).phones.length)) break;      // البيانات بدأت
    const hits = row.filter(headerField).length;
    if (hits > best) { best = hits; head = i; }
  }
  const body = rows.slice(head + 1), sample = body.slice(0, 200);
  const cols = Array.from({ length: width }, (_, c) => (head >= 0 && headerField(rows[head][c])) || 'skip');
  // المحتوى أصدق من العنوان في التليفون والصف
  const rate = (c, ok) => { const v = sample.map(r => clean(r[c])).filter(Boolean); return v.length ? v.filter(ok).length / v.length : 0; };
  for (let c = 0; c < width; c++) {
    if (rate(c, v => readPhones(v).phones.length) >= .5) cols[c] = 'phone';
    else if (cols[c] === 'skip' && rate(c, v => { const g = readGrades(v); return g.ids.length && !g.bad; }) >= .6) cols[c] = 'grade';
  }
  if (!cols.includes('name')) {
    const c = cols.findIndex((k, i) => k === 'skip' && !(head >= 0 && clean(rows[head][i])) && rate(i, v => /[a-z\u0621-\u064a]{2}/i.test(v)) > .6);
    if (c >= 0) cols[c] = 'name';
  }
  return { cols, body, header: head >= 0 ? Array.from({ length: width }, (_, c) => clean(rows[head][c])) : Array(width).fill('') };
}

/* ---------- الدمج ---------- */
export function mergeChildren(a, b) {
  const out = (a || []).map(x => ({ name: x.name || '', grade_id: x.grade_id || '' }));
  for (const k of b || []) {
    const name = k.name || '', grade_id = k.grade_id || '';
    if (!name && !grade_id) continue;
    const same = out.find(x => name && x.name ? foldArabic(x.name) === foldArabic(name) && (!x.grade_id || !grade_id || x.grade_id === grade_id)
      : x.grade_id === grade_id);
    if (same) { same.name = same.name || name; same.grade_id = same.grade_id || grade_id; } else out.push({ name, grade_id });
  }
  return out;
}
export const mergeNotes = (a, b) => (!b || String(a || '').includes(b) ? a || '' : a ? a + '\n' + b : b);

// بيرجع { people: [{name, phone, children, notes}], bad: [{row, why}], unknownGrades }
export function buildPeople(body, cols) {
  const at = k => cols.flatMap((c, i) => (c === k ? [i] : []));
  const [P, N, C, G, T] = ['phone', 'name', 'child', 'grade', 'notes'].map(at);
  const map = new Map(), bad = [];
  let unknownGrades = 0, last = null;
  for (const r of body) {
    if (!filled(r)) continue;
    const read = P.map(i => readPhones(r[i]));
    const phones = [...new Set(read.flatMap(x => x.phones))];
    const name = N.map(i => clean(r[i])).filter(v => /\D/.test(v)).join(' ') || read.map(x => (/[a-z\u0621-\u064a]/i.test(x.rest) ? x.rest : '')).find(Boolean) || '';
    const notes = T.map(i => clean(r[i])).filter(Boolean);
    const names = C.map(i => clean(r[i])), children = [];
    const grades = G.map(i => { const g = readGrades(r[i]); if (g.bad) { unknownGrades++; notes.push('الصف: ' + clean(r[i])); } return g.ids; });
    for (let i = 0; i < Math.max(names.length, grades.length); i++) {
      const ids = grades[i] || [];
      // "يوسف ومريم" قدام صفين = كل اسم مع صفّه
      const split = (names[i] || '').split(/[,،+\/\n]+|\s+و\s*/).map(clean).filter(Boolean);
      if (split.length > 1 && split.length === ids.length) split.forEach((n, j) => children.push({ name: n, grade_id: ids[j] }));
      else if (ids.length > 1) { ids.forEach(id => children.push({ name: '', grade_id: id })); if (names[i]) notes.push('الأبناء: ' + names[i]); }
      else if (names[i] || ids[0]) children.push({ name: names[i] || '', grade_id: ids[0] || '' });
    }
    if (!phones.length) {
      const empty = P.every(i => !clean(r[i]));
      // سطر من غير رقم ولا اسم = ابن تاني لنفس ولي الأمر اللي فوقه (خانات مدموجة)
      if (empty && !name && last && children.length) { last.children = mergeChildren(last.children, children); notes.forEach(n => { last.notes = mergeNotes(last.notes, n); }); continue; }
      bad.push({ text: r.map(clean).filter(Boolean).join(' · ').slice(0, 90), why: empty ? 'مفيش رقم' : 'رقم غلط' });
      last = null;
      continue;
    }
    if (phones.length > 1) notes.push('رقم تاني: ' + phones.slice(1).join(' / '));
    const p = map.get(phones[0]) || { name: '', phone: phones[0], children: [], notes: '' };
    p.name = p.name || name.slice(0, 120);
    p.children = mergeChildren(p.children, children);
    notes.forEach(n => { p.notes = mergeNotes(p.notes, n); });
    map.set(p.phone, p);
    last = p;
  }
  return { people: [...map.values()], bad, unknownGrades };
}

// نص ملصوق: سطر لكل عميل، والأعمدة بينها Tab (نسخ من إكسل) أو فاصلة
export const textToRows = t => String(t || '').split(/\r?\n/).map(l => l.split(l.includes('\t') ? '\t' : /[,،]/));

/* ---------- قراءة ملف الإكسل (المكتبة بتتحمل وقت الحاجة بس) ---------- */
let lib;
export function loadXlsx() {
  return lib ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    s.integrity = 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT';
    s.crossOrigin = 'anonymous';
    s.onload = () => ok(window.XLSX);
    s.onerror = () => { lib = null; s.remove(); no(new Error('xlsx')); };
    document.head.appendChild(s);
  });
}
export async function fileToSheets(file) {
  const X = await loadXlsx();
  const csv = /\.(csv|txt)$/i.test(file.name);
  let wb;
  if (csv) {
    const buf = await file.arrayBuffer();
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1256').decode(buf); }
    wb = X.read(text, { type: 'string', raw: true });
  } else wb = X.read(await file.arrayBuffer(), { type: 'array', cellFormula: false, cellHTML: false });
  return wb.SheetNames.map(name => ({
    name,
    // raw: الرقم الأصلي، مش شكله في الإكسل (1.01E+09)
    rows: X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false }),
  })).filter(s => s.rows.some(filled));
}
export async function downloadTemplate() {
  const X = await loadXlsx();
  const ws = X.utils.aoa_to_sheet([
    ['اسم ولي الأمر', 'التليفون', 'اسم الابن 1', 'الصف 1', 'اسم الابن 2', 'الصف 2', 'اسم الابن 3', 'الصف 3', 'ملاحظات'],
    ['مثال: أم يوسف', '01000000000', 'يوسف', 'ثالث ابتدائي', 'مريم', 'أول إعدادي', '', '', 'امسح السطر ده واكتب بياناتك'],
  ]);
  ws['!cols'] = [22, 16, 16, 16, 16, 16, 16, 16, 30].map(wch => ({ wch }));
  const wb = X.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  X.utils.book_append_sheet(wb, ws, 'العملاء');
  X.writeFile(wb, 'نموذج-العملاء.xlsx');
}

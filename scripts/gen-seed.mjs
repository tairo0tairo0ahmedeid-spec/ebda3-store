// أداة تطوير فقط (مش جزء من الموقع): بتولّد supabase/seed.sql و js/demo-data.js
// من بيانات الموقع القديم (index.html على فرع main).
//   git show main:index.html > old.html
//   node scripts/gen-seed.mjs old.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(process.argv[2], 'utf8');
const js = src.split('<script>')[1].split('// cart:')[0]; // البيانات بس (قبل منطق السلة)
const { grades, books3rd, packages3rd } = new Function(js + '; return { grades, books3rd, packages3rd };')();

// توحيد الأسماء (متفق عليه مع صاحب المطبعة)
const FIX = [
  [/^الاضواء انجليزي GEM$/, 'GEM'],
  [/^الاضواء /, 'الأضواء '],
  [/^التاسيس /, 'التأسيس '],
  [/^الابرار /, 'الأبرار '],
  [/^CONECT \+$/, 'CONNECT +'],
  [/^HALLO \+$/, 'HELLO +'],
];
const fix = n => FIX.reduce((s, [re, to]) => s.replace(re, to), n.trim());

const THEME = { math: 'math', physics: 'physics', bio: 'bio' };
const rows = [];
for (const g of grades) {
  g.books.forEach((b, i) => rows.push({ grade_id: g.id, name: fix(b.name), price: b.price, kind: 'book', theme: null, description: null, is_offer: false, is_active: true, sort_order: (i + 1) * 10 }));
}
// ثالث ثانوي: موجود بس مخفي لحد ما يتفعّل من لوحة الإدارة
books3rd.forEach((b, i) => rows.push({ grade_id: 'grade12', name: fix(b.name), price: b.price, kind: 'book', theme: null, description: null, is_offer: false, is_active: false, sort_order: (i + 1) * 10 }));
packages3rd.forEach((p, i) => rows.push({ grade_id: 'grade12', name: fix(p.name), price: p.price, kind: 'package', theme: THEME[p.type] || null, description: p.desc, is_offer: true, is_active: false, sort_order: (books3rd.length + i + 1) * 10 }));

// تأكد إن مفيش تكرار بعد التوحيد
const seen = new Set();
for (const r of rows) { const k = r.grade_id + '|' + r.name; if (seen.has(k)) throw new Error('duplicate after fix: ' + k); seen.add(k); }

const q = v => v === null || v === undefined ? 'null' : typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v);
const values = rows.map(r => `  (${[r.grade_id, r.name, r.price, r.kind, r.theme, r.description, r.is_offer, r.is_active, r.sort_order].map(q).join(', ')})`).join(',\n');
const counts = {};
rows.forEach(r => { counts[r.grade_id] = (counts[r.grade_id] || 0) + 1; });

const sql = `-- =====================================================================
-- Ebda3 Store - البيانات الأولية (${rows.length} صف: ${rows.filter(r => r.kind === 'book').length} كتاب + ${rows.filter(r => r.kind === 'package').length} باكدج)
-- متولّد تلقائياً من الموقع القديم بـ scripts/gen-seed.mjs — ماتعدّلهوش بإيدك.
-- شغّله مرة واحدة بعد schema.sql في Supabase > SQL Editor > Run.
-- ملحوظة: لو اتشغّل تاني هيرجّع الأسعار والترتيب والإظهار للقيم دي.
-- كتب وباكدجات ثالث ثانوي داخلة مخفية (is_active = false).
-- =====================================================================

insert into public.books (grade_id, name, price, kind, theme, description, is_offer, is_active, sort_order) values
${values}
on conflict (grade_id, name) do update set
  price       = excluded.price,
  kind        = excluded.kind,
  theme       = excluded.theme,
  description = excluded.description,
  is_offer    = excluded.is_offer,
  is_active   = excluded.is_active,
  sort_order  = excluded.sort_order;

-- للتأكد بعد التشغيل (المفروض الإجمالي ${rows.length}):
-- select grade_id, count(*) from public.books group by grade_id order by grade_id;
-- المتوقع: ${Object.entries(counts).map(([k, v]) => k + '=' + v).join(', ')}
`;
fs.writeFileSync(path.join(root, 'supabase', 'seed.sql'), sql);

// نسخة للعرض التجريبي لحد ما يتربط Supabase (الكتب الظاهرة بس، زي ما الزائر بيشوفها)
const demo = rows.filter(r => r.is_active).map((r, i) => ({ id: 'demo-' + (i + 1), grade_id: r.grade_id, name: r.name, price: r.price, image_url: null, description: r.description, kind: r.kind, theme: r.theme, is_offer: r.is_offer, sort_order: r.sort_order }));
fs.writeFileSync(path.join(root, 'js', 'demo-data.js'),
`// متولّد بـ scripts/gen-seed.mjs — بيانات عرض تجريبي بتشتغل بس لو Supabase لسه مش متربط في js/config.js
export const DEMO_BOOKS = ${JSON.stringify(demo)};
`);
console.log('rows', rows.length, JSON.stringify(counts), 'demo', demo.length);

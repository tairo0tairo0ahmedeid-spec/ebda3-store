# مطبعة إبداع — حجز الكتب المدرسية

موقع حجز كتب: الزبون يختار كتبه ويسيب اسمه ورقمه، والطلب يتسجل في Supabase ويظهر في لوحة الإدارة.

- **الموقع:** https://ebda3-store.vercel.app
- **لوحة الإدارة:** https://ebda3-store.vercel.app/admin (مش متلينكة من الموقع، ومقفولة على محركات البحث)

## من غير build
HTML + CSS + JavaScript عادي (ES Modules). مفيش npm ولا خطوة بناء. أي تعديل على `main` بيتنشر على Vercel لوحده.

| الملف | الوظيفة |
|---|---|
| `index.html` + `css/store.css` + `js/store.js` | صفحة الزبون |
| `admin.html` + `css/admin.css` + `js/admin.js` | لوحة الإدارة |
| `js/config.js` | رابط Supabase والمفتاح العام والصفوف والإعدادات الافتراضية |
| `js/api.js` | اتصال صفحة الزبون بـ Supabase (fetch) |
| `js/admin-data.js` | اتصال اللوحة (supabase-js) + الوضع التجريبي |
| `js/admin-app.js` + `admin-sw.js` + `admin-manifest.json` | اللوحة كتطبيق: التثبيت، التنبيهات، وصوت الطلب |
| `js/admin-customers.js` | قسم العملاء: محتملون، مكالمات، متابعة، تحويل لعميل |
| `js/admin-money.js` | الدفعات + قايمة "الأسعار نزلت" |
| `js/admin-backup.js` | النسخة الاحتياطية (إكسيل) |
| `js/admin-stats.js` + `js/track.js` | قسم الزوار + عدّاد الزيارات في صفحة الزباين (رقم عشوائي، من غير بيانات شخصية) |
| `js/customers-import.js` | قراءة ملف الإكسل وفهم الأعمدة والصفوف |
| `js/success-view.js` | رسالة تأكيد الطلب (مشتركة بين الموقع ومعاينة اللوحة) |
| `js/image-tool.js` | توحيد صور الأغلفة (قص + 3:4 + WebP) |
| `supabase/schema.sql` | الجداول والصلاحيات والدوال (يتشغل مرة في SQL Editor) |
| `supabase/customers.sql` | جداول العملاء (يتشغل بعد `schema.sql`) |
| `supabase/money.sql` | الدفعات، تسعير الطلبات القديمة، والملخصات |
| `supabase/digest-cron.sql` | مواعيد الملخصات |
| `supabase/stats.sql` | جداول الزوار وتقريرهم |
| `supabase/push.sql` + `supabase/functions/order-push` | إرسال تنبيه مع كل طلب (الدالة بتتنشر من Supabase وVerify JWT مقفول) |
| `supabase/seed.sql` | الكتب الأولية |

## الأمان
- الريبو **Public**: الملف `js/config.js` فيه بس الرابط ومفتاح **publishable**. ممنوع نهائياً تحط `service_role` أو أي secret key.
- الحماية بـ RLS: الزائر يقرا الكتب الظاهرة والإعدادات بس، ويسجل الطلب عن طريق دالة `place_order` اللي بتحسب السعر بنفسها.
- الدخول للوحة بكلمة السر عن طريق Supabase Auth (المستخدم `admin@ebda3.test`). التسجيل الجديد مقفول.
- نسيت كلمة السر؟ من Supabase: Authentication ← Users ← المستخدم ← Reset/تغيير كلمة السر.

## تجربة محلية
```
node scripts/dev-server.mjs
```
وافتح http://127.0.0.1:5173 — و `http://127.0.0.1:5173/admin?demo` بيفتح اللوحة ببيانات وهمية.

## Supabase المجاني
المشروع بيقف لو مفيش نشاط 7 أيام. أي زيارة للموقع كفاية، أو شغّل ملف الـ keep-alive (GitHub Actions) لما يترفع.

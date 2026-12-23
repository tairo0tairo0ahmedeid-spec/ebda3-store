// =====================================================================
// إعدادات الموقع — الملف ده Public (أي حد يقدر يشوفه)
// مسموح هنا: Project URL + مفتاح anon/publishable بس (الحماية بـ RLS).
// ممنوع نهائياً: service_role أو أي secret key.
// =====================================================================

export const SUPABASE_URL = 'https://vfmdcgniyjzlldbwayyr.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_tuB107WihGzySALAyB6tGg_wvhu6akd';  // publishable (آمن، الحماية بـ RLS)
// إيميل مستخدم الإدارة: مش إيميل حقيقي عشان الريبو Public.
// النطاق .test محجوز عالمياً ومحدش يقدر يمتلكه، فمحدش يقدر يستلم رسالة "استرجاع كلمة السر" عليه.
export const ADMIN_EMAIL = 'admin@ebda3.test';

// المراحل (الترتيب الرسمي)
export const STAGES = [
  { id: 'kg',   name: 'رياض الأطفال' },
  { id: 'pri',  name: 'ابتدائي' },
  { id: 'prep', name: 'إعدادي' },
  { id: 'sec',  name: 'ثانوي' },
];

// الصفوف ثابتة في الكود (الترتيب ده هو الترتيب في كل مكان)
export const GRADES = [
  { id: 'kg1',     stage: 'kg',   label: 'KG 1',         short: 'KG1' },
  { id: 'kg2',     stage: 'kg',   label: 'KG 2',         short: 'KG2' },
  { id: 'grade1',  stage: 'pri',  label: 'أول ابتدائي',  short: '1ب' },
  { id: 'grade2',  stage: 'pri',  label: 'ثاني ابتدائي', short: '2ب' },
  { id: 'grade3',  stage: 'pri',  label: 'ثالث ابتدائي', short: '3ب' },
  { id: 'grade4',  stage: 'pri',  label: 'رابع ابتدائي', short: '4ب' },
  { id: 'grade5',  stage: 'pri',  label: 'خامس ابتدائي', short: '5ب' },
  { id: 'grade6',  stage: 'pri',  label: 'سادس ابتدائي', short: '6ب' },
  { id: 'grade7',  stage: 'prep', label: 'أول إعدادي',   short: '1ع' },
  { id: 'grade8',  stage: 'prep', label: 'ثاني إعدادي',  short: '2ع' },
  { id: 'grade9',  stage: 'prep', label: 'ثالث إعدادي',  short: '3ع' },
  { id: 'grade10', stage: 'sec',  label: 'أول ثانوي',    short: '1ث' },
  { id: 'grade11', stage: 'sec',  label: 'ثاني ثانوي',   short: '2ث' },
  { id: 'grade12', stage: 'sec',  label: 'ثالث ثانوي',   short: '3ث' },
];

// القيم الافتراضية لو الإعدادات ما اتحمّلتش
export const DEFAULT_SETTINGS = {
  store_name: 'مطبعة إبداع',
  slogan: 'إبداع وراء كل طالب متفوق',
  contact_phone: '01026465145',
  whatsapp_number: '201026465145',
  hero_title: 'احجز كتبك *المدرسية* في دقيقة',
  hero_subtitle: 'كل كتب المراحل الدراسية في مكان واحد. اختار كتبك، سيب اسمك ورقمك، وإحنا نتواصل معاك.',
  announcement_enabled: 'true',
  announcement_text: 'الحجز مفتوح لكتب الفصل الدراسي الثاني — احجز بدري واضمن نسختك',
  show_whatsapp_button: 'true',
  orders_open: 'true',
  // رسالة تأكيد الطلب — المتغيرات: {رقم_الطلب} {المبلغ} {الاسم}
  success_title: 'تم استلام طلبك بنجاح',
  success_message: 'سيتم التواصل معك لمتابعة طلبك في أقرب وقت ممكن.',
  // الدفع بإنستاباي (بيظهر جوه رسالة التأكيد)
  instapay_enabled: 'true',
  instapay_number: '01095619865',
  instapay_name: 'عادل محمد',
  instapay_title: 'لتأكيد الحجز حوّل {المبلغ} على إنستاباي',
  instapay_note: 'بعد التحويل ابعت صورة التحويل ورقم طلبك على واتساب.',
  instapay_wa_text: 'مرحباً، دي صورة تحويل إنستاباي لطلب رقم {رقم_الطلب} ({المبلغ})',
  // رسالة "الأسعار نزلت" — كمان {الكتب} و {بيانات_التحويل}
  price_msg: 'أهلاً {الاسم} 👋\nمعاك مطبعة إبداع. أسعار كتب طلبك رقم {رقم_الطلب} نزلت:\n\n{الكتب}\n\nالإجمالي: {المبلغ}\n\nلتأكيد الحجز حوّل على إنستاباي: {بيانات_التحويل}\nوابعت صورة التحويل هنا.',
};

// تعويض المتغيرات في نصوص الرسالة (النص بيتهرّب بعدها في مكان العرض)
export function fillTemplate(text, { orderNo = '', amount = '', name = '' } = {}) {
  return String(text ?? '')
    .replaceAll('{رقم_الطلب}', orderNo === '' ? '' : '#' + orderNo)
    .replaceAll('{المبلغ}', amount)
    .replaceAll('{الاسم}', name);
}

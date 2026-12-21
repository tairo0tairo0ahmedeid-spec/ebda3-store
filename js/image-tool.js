// توحيد صور الأغلفة: صورة من الموبايل → غلاف نضيف بمقاس ثابت 3:4، WebP خفيف.
// 1) بيقرا الصورة ويصلّح اتجاهها (EXIF) تلقائياً.
// 2) قص تلقائي: بيعرف لون الخلفية من الأطراف ويشيله (لو الكتاب متصور على سطح سادة).
// 3) لف بزاوية 90° لو محتاج.
// 4) بيحط الغلاف في نص لوحة 900×1200 بخلفية الموقع من غير ما يقص أي جزء من الغلاف.

export const OUT_W = 900, OUT_H = 1200;
const BG = '#F2ECE0';

export async function loadImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('not_image');
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* نكمل بالطريقة التانية */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

// يرجع مستطيل الغلاف جوه الصورة (بعد شيل الخلفية السادة)
export function detectBounds(src) {
  const W = src.width, H = src.height;
  const k = Math.min(1, 400 / Math.max(W, H));            // نحلل نسخة صغيرة (سريع)
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const px = (x, y) => { const i = (y * w + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };

  // لون الخلفية = متوسط شريط رفيع على الأطراف الأربعة
  const edge = [];
  for (let x = 0; x < w; x += 2) edge.push(px(x, 1), px(x, h - 2));
  for (let y = 0; y < h; y += 2) edge.push(px(1, y), px(w - 2, y));
  const bg = [0, 1, 2].map(i => edge.reduce((s, p) => s + p[i], 0) / edge.length);
  // لو الأطراف مش سادة (الغلاف مالي الصورة أصلاً) → مفيش قص
  const spread = edge.reduce((s, p) => s + Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]), 0) / edge.length;
  if (spread > 60) return { x: 0, y: 0, w: W, h: H, auto: false };

  const thr = Math.max(38, spread * 2.2);
  const isFg = (x, y) => { const p = px(x, y); return Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > thr; };
  // صف/عمود يعتبر "غلاف" لو أكتر من 8% من نقطه مختلفة عن الخلفية (عشان الظلال والتراب)
  const rowHit = y => { let n = 0; for (let x = 0; x < w; x++) if (isFg(x, y)) n++; return n > w * 0.08; };
  const colHit = x => { let n = 0; for (let y = 0; y < h; y++) if (isFg(x, y)) n++; return n > h * 0.08; };
  let top = 0, bottom = h - 1, left = 0, right = w - 1;
  while (top < bottom && !rowHit(top)) top++;
  while (bottom > top && !rowHit(bottom)) bottom--;
  while (left < right && !colHit(left)) left++;
  while (right > left && !colHit(right)) right--;
  const bw = right - left + 1, bh = bottom - top + 1;
  // نتيجة غريبة (حاجة صغيرة جداً) → سيب الصورة زي ما هي
  if (bw < w * 0.25 || bh < h * 0.25) return { x: 0, y: 0, w: W, h: H, auto: false };
  const pad = 2;
  return {
    x: Math.max(0, (left - pad) / k), y: Math.max(0, (top - pad) / k),
    w: Math.min(W, (bw + pad * 2) / k), h: Math.min(H, (bh + pad * 2) / k), auto: true,
  };
}

// يرسم الغلاف النهائي. rotate: 0 | 90 | 180 | 270
export function renderCover(src, { crop = true, rotate = 0 } = {}) {
  // 1) لف الصورة الأصلية لو مطلوب
  let img = src;
  if (rotate) {
    const r = document.createElement('canvas');
    const swap = rotate % 180 !== 0;
    r.width = swap ? src.height : src.width;
    r.height = swap ? src.width : src.height;
    const rc = r.getContext('2d');
    rc.translate(r.width / 2, r.height / 2);
    rc.rotate(rotate * Math.PI / 180);
    rc.drawImage(src, -src.width / 2, -src.height / 2);
    img = r;
  }
  // 2) القص
  const b = crop ? detectBounds(img) : { x: 0, y: 0, w: img.width, h: img.height, auto: false };
  // 3) لوحة 3:4، الغلاف كامل في النص
  const out = document.createElement('canvas');
  out.width = OUT_W; out.height = OUT_H;
  const ctx = out.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, OUT_W, OUT_H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const s = Math.min(OUT_W / b.w, OUT_H / b.h);
  const dw = b.w * s, dh = b.h * s;
  ctx.drawImage(img, b.x, b.y, b.w, b.h, (OUT_W - dw) / 2, (OUT_H - dh) / 2, dw, dh);
  return { canvas: out, autoCropped: b.auto };
}

export function toWebp(canvas, quality = 0.86) {
  return new Promise((resolve, reject) => canvas.toBlob(b => {
    // Safari القديم مابيعملش WebP وبيرجع PNG — نرجع JPEG بدله عشان الحجم
    if (b && b.type === 'image/webp') return resolve(b);
    canvas.toBlob(j => (j ? resolve(j) : reject(new Error('encode_failed'))), 'image/jpeg', 0.88);
  }, 'image/webp', quality));
}

// اللوحة كتطبيق: التثبيت، تنبيهات الطلبات، وصوت الطلب الجديد
const $ = s => document.querySelector(s);
const ON = 'ebda3_push_on', HIDE = 'ebda3_push_bar_hidden';
const flag = { get: k => { try { return localStorage.getItem(k) === '1'; } catch { return false; } }, set: (k, v) => { try { v ? localStorage.setItem(k, '1') : localStorage.removeItem(k); } catch { /* */ } } };
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/* ===================== الصوت: درج كاشير + رنّة جرس (متولّد، من غير ملفات) ===================== */
let audio;
const wake = () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume(); } catch { /* */ } };
document.addEventListener('pointerdown', wake);
document.addEventListener('keydown', wake);
export function chime() {
  try {
    wake();
    const t0 = audio.currentTime + 0.02, out = audio.createDynamicsCompressor(), vol = audio.createGain();
    vol.gain.value = 0.9; out.connect(vol).connect(audio.destination);
    const click = (t, freq, gain) => {
      const len = Math.floor(audio.sampleRate * 0.06), buf = audio.createBuffer(1, len, audio.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
      const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
      s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2; g.gain.value = gain;
      s.connect(f).connect(g).connect(out); s.start(t);
    };
    const bell = (t, f0, gain, dur) => [[1, 1], [2.0, .55], [2.76, .4], [5.4, .22], [8.9, .1]].forEach(([m, a]) => {
      const o = audio.createOscillator(), g = audio.createGain(), d = dur / Math.sqrt(m);
      o.frequency.value = f0 * m;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain * a, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.02);
    });
    click(t0, 1800, .7); click(t0 + .07, 3200, .6);
    bell(t0 + .13, 1318.5, .30, .5);
    bell(t0 + .24, 1760, .38, 1.5);
    bell(t0 + .245, 2217.5, .16, 1.2);
  } catch { /* مفيش صوت */ }
}

/* ===================== التنبيهات ===================== */
let ctx, reg, installEvt;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; paint(); });
addEventListener('appinstalled', () => { installEvt = null; paint(); });

const bytes = s => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const current = async () => (reg ? reg.pushManager.getSubscription() : null);
const device = () => (ios ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : /Windows/.test(navigator.userAgent) ? 'Windows' : 'جهاز');

async function subscribe() {
  await navigator.serviceWorker.ready;
  const key = bytes(await ctx.api.pushKey());
  let sub = await current();
  const old = sub?.options?.applicationServerKey;
  if (sub && old && String(new Uint8Array(old)) !== String(key)) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  await ctx.api.savePush({ endpoint, p256dh: keys.p256dh, auth: keys.auth, device: device() });
  flag.set(ON, true);
  return endpoint;
}
export async function disablePush() {
  flag.set(ON, false);
  const sub = await current().catch(() => null);
  if (!sub) return;
  try { await ctx.api.deletePush(sub.endpoint); } finally { await sub.unsubscribe(); }
}
async function enable() {
  if (ctx.isDemo) return ctx.toast('التنبيهات بتشتغل في اللوحة الحقيقية بس، مش في الوضع التجريبي.');
  if (ios && !installed()) { ctx.go('settings'); return ctx.toast('على الآيفون لازم تنزّل التطبيق الأول. الخطوات مكتوبة هنا.', { ms: 6000 }); }
  if (!canPush) return ctx.toast('المتصفح ده مش بيدعم التنبيهات. افتح اللوحة من Chrome.', { type: 'err' });
  // لازم يتطلب فوراً مع الضغطة، قبل أي انتظار
  const p = await Notification.requestPermission();
  if (p !== 'granted') { paint(); return ctx.toast('التنبيهات مقفولة من المتصفح. اسمح بيها من إعدادات الموقع وجرّب تاني.', { type: 'err', ms: 7000 }); }
  try { await ctx.api.testPush(await subscribe()); ctx.toast('اتفعّلت ✓ هيوصلك تنبيه تجريبي دلوقتي'); chime(); }
  catch (e) { failed(e); }
}
function failed(e) {
  if (e?.code === 'auth' || e?.code === 'network') return ctx.handle(e);
  console.error(e);
  ctx.toast('مش قادرين نفعّل التنبيهات دلوقتي. حاول تاني بعد شوية.', { type: 'err', ms: 6000 });
}

/* ===================== العرض ===================== */
function paint() {
  if (!ctx) return;
  const allowed = canPush && Notification.permission === 'granted', on = allowed && flag.get(ON);
  $('#appBar').hidden = on || flag.get(HIDE) || (canPush && Notification.permission === 'denied') || (!canPush && !ios);
  $('#pushSw').checked = on;
  $('#pushTest').hidden = !on;
  $('#pushHint').textContent = canPush && Notification.permission === 'denied' ? 'التنبيهات مقفولة من المتصفح. دوس على علامة القفل جنب العنوان، واسمح بالتنبيهات.'
    : ios && !installed() ? 'على الآيفون التنبيهات بتشتغل بعد تنزيل التطبيق.'
    : !canPush ? 'المتصفح ده مش بيدعم التنبيهات. افتح اللوحة من Chrome.'
    : 'بيوصلك حتى لو التطبيق مقفول. فعّلها على كل جهاز عاوز التنبيه يوصله.';
  const has = installed();
  $('#appInstall').hidden = has || !installEvt;
  $('#appState').textContent = has ? 'انت فاتح اللوحة من التطبيق ✓' : installEvt ? 'أيقونة على جهازك وبتفتح من غير متصفح.'
    : ios ? 'من Safari: دوس زرار المشاركة، وبعدها "إضافة إلى الشاشة الرئيسية"، وافتح اللوحة من الأيقونة الجديدة.'
    : 'من قايمة المتصفح (⋮) اختار "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية".';
}
export async function initApp(c) {
  const first = !ctx;
  ctx = c;
  if (first) {
    $('#appInstall').addEventListener('click', async () => { const e = installEvt; if (!e) return; installEvt = null; e.prompt(); await e.userChoice; paint(); });
    $('#pushSw').addEventListener('change', async e => {
      const el = e.target; el.disabled = true;
      try { if (el.checked) await enable(); else { await disablePush(); ctx.toast('التنبيهات اتقفلت على الجهاز ده'); } } catch (x) { failed(x); }
      el.disabled = false; paint();
    });
    $('#pushTest').addEventListener('click', async () => {
      try { const s = await current(); const r = s && await ctx.api.testPush(s.endpoint); if (r?.sent) ctx.toast('اتبعت ✓ هيوصلك خلال ثواني'); else { await subscribe(); ctx.toast('الجهاز اتسجل من جديد. جرّب تاني.'); } } catch (x) { failed(x); }
    });
    $('#digests').addEventListener('change', async e => {
      const el = e.target, key = el.dataset.digest;
      el.disabled = true;
      try { await ctx.api.saveSettings({ [key]: String(el.checked) }); ctx.settings()[key] = String(el.checked); ctx.toast(el.checked ? 'الملخص اتفعّل ✓' : 'الملخص اتقفل'); }
      catch (x) { el.checked = !el.checked; ctx.handle(x); }
      el.disabled = false;
    });
    $('#digests').addEventListener('click', async e => {
      const b = e.target.closest('[data-send]'); if (!b) return;
      if (ctx.isDemo) return ctx.toast('الملخص بيتبعت من اللوحة الحقيقية بس، مش في الوضع التجريبي.');
      if (!$('#pushSw').checked) return ctx.toast('فعّل التنبيهات على الجهاز ده الأول.');
      b.disabled = true;
      try { await ctx.api.sendDigest(b.dataset.send); ctx.toast('اتبعت ✓ هيوصلك خلال ثواني'); } catch (x) { ctx.handle(x); }
      setTimeout(() => { b.disabled = false; }, 4000);
    });
    $('#soundTest').addEventListener('click', chime);
    $('#appBarOn').addEventListener('click', async () => { await enable(); paint(); });
    $('#appBarHide').addEventListener('click', () => { flag.set(HIDE, true); paint(); });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'open') ctx.open(e.data.tab); else if (e.data?.type === 'open-orders') ctx.open('orders'); });
      try { reg = await navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' }); } catch (e) { console.error(e); }
    }
  }
  document.querySelectorAll('[data-digest]').forEach(el => { el.checked = ctx.settings()[el.dataset.digest] !== 'false'; });
  paint();
  // تجديد تسجيل الجهاز (المتصفح ممكن يغيّر عنوانه)
  if (!ctx.isDemo && canPush && Notification.permission === 'granted' && flag.get(ON)) subscribe().catch(e => console.error(e));
}

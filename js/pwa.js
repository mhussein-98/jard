/* تسجيل الـ Service Worker عشان التطبيق يشتغل من غير نت */
(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const hadController = !!navigator.serviceWorker.controller;
  let had = hadController;/* أول تركيب مش تحديث، لكن اللي بعده تحديث */
  const say = t => { const e = document.getElementById('toast'); if (!e) return; e.textContent = t; e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 4000); };
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      // دوّر على نسخة جديدة كل ما التطبيق يرجع قدامك
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {}); });
      // والصفحة اللي سايبينها مفتوحة طول اليوم: كل نص ساعة
      setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {}); }, 30 * 60 * 1000);
    }).catch(() => {});
  });
  /* نسخة جديدة نزلت: التطبيق بيحدّث نفسه لوحده أول ما يبقى فاضي (مفيش شاشة مفتوحة ولا حد بيكتب).
     الجرد كله محفوظ على الموبايل أول بأول، فالتحديث مش بيضيّع حاجة */
  let reloading = false;
  const idle = () => !document.querySelector('.dlg.on,.hist.on,#ov.open,.fx,#tour:not([hidden])') &&
    !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  const go = () => { if (reloading) return; reloading = true; location.reload(); };
  const typing = () => { const e = document.activeElement; return !!e && /^(INPUT|TEXTAREA)$/.test(e.tagName) && !!e.value; };
  /* فيه شاشة مفتوحة أو حد بيكتب: مش هنقفلها عليه، بس يبان فوق إن فيه نسخة جديدة وزرار يحدّث على طول */
  const bar = () => {
    if (document.getElementById('upbar')) return;
    const d = document.createElement('div'), s = document.createElement('span'), b = document.createElement('button');
    d.id = 'upbar'; d.setAttribute('role', 'status'); s.textContent = 'نزلت نسخة جديدة من التطبيق';
    b.type = 'button'; b.textContent = 'حدّث دلوقتي'; b.onclick = go; d.append(s, b); document.body.append(d);
  };
  let pend = false;
  const apply = () => { if (reloading) return; if (document.visibilityState === 'hidden' ? !typing() : idle()) go(); else { bar(); setTimeout(apply, 2000); } };
  // الموبايل بيجمّد الصفحة وهي في الخلفية، فبنحدّث أول ما تتقفل أو ترجع من غير ما نستنى المؤقت
  document.addEventListener('visibilitychange', () => { if (pend) apply1(); });
  const apply1 = () => { if (!reloading && (document.visibilityState === 'hidden' ? !typing() : idle())) go(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }
    pend = true;
    say('نزلت نسخة جديدة — التطبيق بيحدّث نفسه');
    setTimeout(apply, 1500);
  });
  /* رقم النسخة تحت في الإعدادات: نسخة الكود اللي شغال قدامك فعلاً، مش آخر نسخة نزلت على الجهاز.
     لو نزلت نسخة أحدث والشاشة لسه بالقديمة، بيظهر زرار يحدّث على طول */
  const num = k => k.replace(/^jard-v?/, '').split('.').map(Number);
  const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (y[i] || 0) - (x[i] || 0); if (d) return d; } return 0; };
  const askV = () => fetch('version.txt').then(r => r.ok ? r.text() : '').then(t => /^\d+(\.\d+)*$/.test(t) ? t : '').catch(() => '');
  let mine = hadController ? askV() : null;
  let swapped = false;
  const showV = async () => {
    const e = document.getElementById('ver'); if (!e) return;
    const run = await (mine || '');
    const k = (await caches.keys().catch(() => [])).filter(x => /^jard-v?\d+(\.\d+)*$/.test(x)).sort(newer)[0];
    const last = k ? k.replace(/^jard-v?/, '') : '';
    if (!run && !last) return;
    e.textContent = 'نسخة التطبيق ' + (run || last);
    if (swapped && run && last && run !== last) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'bt pri'; b.textContent = 'حدّث لنسخة ' + last;
      b.onclick = () => { reloading = true; location.reload(); };
      e.append(b);
    }
  };
  window.addEventListener('load', () => setTimeout(showV, 1500));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!mine) mine = askV();/* أول تركيب: نفس النسخة اللي الصفحة اتفتحت بيها */ else swapped = true; setTimeout(showV, 500); });
})();

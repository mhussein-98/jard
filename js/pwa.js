/* تسجيل الـ Service Worker عشان التطبيق يشتغل من غير نت */
(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const hadController = !!navigator.serviceWorker.controller;
  const say = t => { const e = document.getElementById('toast'); if (!e) return; e.textContent = t; e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 4000); };
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      // دوّر على نسخة جديدة كل ما التطبيق يرجع قدامك
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {}); });
    }).catch(() => {});
  });
  /* نسخة جديدة نزلت: التطبيق بيحدّث نفسه لوحده أول ما يبقى فاضي (مفيش شاشة مفتوحة ولا حد بيكتب).
     الجرد كله محفوظ على الموبايل أول بأول، فالتحديث مش بيضيّع حاجة */
  let reloading = false;
  const idle = () => !document.querySelector('.dlg.on,.hist.on,#ov.open,.fx,#tour:not([hidden])') &&
    !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  const apply = () => { if (reloading) return; if (document.visibilityState === 'hidden' || idle()) { reloading = true; location.reload(); } else setTimeout(apply, 2000); };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    say('نزلت نسخة جديدة — التطبيق بيحدّث نفسه');
    setTimeout(apply, 1500);
  });
  /* رقم النسخة تحت في الإعدادات: نسخة الكود اللي شغال قدامك فعلاً، مش آخر نسخة نزلت على الجهاز.
     لو نزلت نسخة أحدث والشاشة لسه بالقديمة، بيظهر زرار يحدّث على طول */
  const num = k => k.replace(/^jard-v?/, '').split('.').map(Number);
  const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (y[i] || 0) - (x[i] || 0); if (d) return d; } return 0; };
  const mine = !hadController ? Promise.resolve('') : fetch('version.txt').then(r => r.ok ? r.text() : '').then(t => /^\d+(\.\d+)*$/.test(t) ? t : '').catch(() => '');
  let swapped = false;
  const showV = async () => {
    const e = document.getElementById('ver'); if (!e) return;
    const run = await mine;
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
  navigator.serviceWorker.addEventListener('controllerchange', () => { swapped = hadController; setTimeout(showV, 500); });
})();

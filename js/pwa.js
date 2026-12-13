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
  /* رقم النسخة تحت في الإعدادات */
  const showV = () => caches.keys().then(ks => { const k = ks.filter(x => /^jard-v\d+$/.test(x)).sort((a, b) => +b.slice(6) - +a.slice(6))[0]; const e = document.getElementById('ver'); if (e && k) e.textContent = 'نسخة التطبيق ' + k.slice(5); }).catch(() => {});
  window.addEventListener('load', () => setTimeout(showV, 1500));
  navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(showV, 500));
})();

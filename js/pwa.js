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
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) say('نزلت نسخة جديدة من التطبيق — هتشتغل أول ما تقفله وتفتحه تاني');
  });
})();

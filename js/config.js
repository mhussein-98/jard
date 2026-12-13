/* إعدادات التطبيق — بتتغير من غير ما تلمس باقي الكود */
window.JARD_CONFIG = {
  /* بصمة (SHA-256) لـ "jard-owner:" + الرقم السري بتاع صاحب التطبيق.
     الرقم الحالي 0000. لتغييره شغّل في PowerShell (غيّر 1234 للرقم الجديد):
       node -e "console.log(require('crypto').createHash('sha256').update('jard-owner:1234').digest('hex'))"
     وحط الناتج هنا مكان القيمة دي.
     ملحوظة: ده قفل يمنع التعديل بالغلط، مش حماية قوية، لأن الموقع عام. */
  ownerPinHash: 'dc7f88a2c7bb24d17d1ec3f17e12ae61a7b7feacf27c7111a6a920474e121fb3',
  /* ملف قايمة أصناف الفروع المنشور جنب التطبيق */
  catalogUrl: 'catalog.json'
};

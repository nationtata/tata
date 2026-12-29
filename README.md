# Tek Yayın 0.3.0

Tek bir Nuvio JS plugin. Android, TV ve telefon için ortak kurulum adresi
https://tek-yayin-nationtata.onrender.com/v3/manifest.json

JavaScript plugin çalıştıran Nuvio sürümü gerekir. Ana manifest eskisiyle uyumludur.
Her aramada en fazla bir sonuç döner. Katalog oluşturmaz. Başka eklentilerin sonuçlarına müdahale etmez.

## Kaynaklar

- [Anthology](https://github.com/falsisdev/anthology/tree/bd17cb5ba35a47e2deda0be04cb76ac0af20a35e) 1.8.45, 33 modül.
- [İzlelan](https://cdn.izlelan.com/manifest.json) 1.14.678, 50 modül.
- [Paket denetimi](https://tek-yayin-nationtata.onrender.com/providers.json)

Render derlemesi 83 sürümlü dosyanın imzalı olmayan içerik özetini SHA-256 ile registry.json kayıtlarına göre denetler ve her modülün getStreams işlevini açabildiğini kontrol eder. Dosya uyuşmazsa yeni dağıtım yapılmaz. Dış kaynak kodları GitHub'a eklenmez. Kaynak adresleri ve erişim koşulları zamanla değişebilir.

## Arama

Telefon veya TV yalnızca içerik türünü ve kimliğini, gerekiyorsa sezon ve bölüm numaralarını Render'a iletir. Sunucu IMDb kimliklerini Cinemeta ile TMDB kimliklerine dönüştürür. Sağlayıcıları ayrı bir işlemde çalıştırır. Sadece izinli olduğunuz içerikler için kullanın.
Aynı anda dört sağlayıcı denenir. 14,5 saniye veya ilk sonuçtan 1,8 saniye sonra yeni arama başlatılmaz. Bir modülün pakette olması her istek için çağrılacağı ya da sonuç vereceği anlamına gelmez. Canlı TV modülü yalnızca kanal kimliğine ayrılmıştır. Kanal kataloğu sunulmaz.

Altyazılar bağlantıya göre tekilleştirilir. Uyumlu HTTPS HLS listelerinde ayrı ses ve görüntü parçaları birleştirilebilir. Farklı kurgu, gömülü ses ayırma ve yeniden kodlama desteklenmez. Telefonun sağlayıcı CDN'ine erişmesi gerekir. Sunucu medya aktarmadığı için IP'ye bağlı bağlantılarda oynatma başarısız olabilir.

## Çalıştırma

Node.js 22 veya üzeri. npm install sonrasında node -e "require('./bundle').prepare()" ve npm test, ardından npm start.
Render derlemesi node --test test.js ile hazırlığı da yapar. Hazır paket ve kısa ömürlü önbellek dağıtımlar arasında taşınmaz.

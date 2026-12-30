# Tek Yayın 0.6.5 (0.6.0 tabanı)

Tek Nuvio JavaScript plugin kurulumu: https://tek-yayin-nationtata.onrender.com/v65/manifest.json
Android, TV ve telefon için JavaScript plugin çalıştırabilen Nuvio sürümü gerekir.
Her arama en fazla bir yayın döndürür. Katalog oluşturmaz ve başka plugin sonuçlarını değiştirmez.

## Sağlayıcılar ve tam tarama

- Anthology 1.8.45, 33 modül paketli ancak film/dizi taramasında devre dışı
- İzlelan 1.14.678, 50 modül
- [Paket denetimi](https://tek-yayin-nationtata.onrender.com/providers.json)

Render derlemesi 83 dosyayı SHA-256 ile doğrular ve modüllerin getStreams işlevlerini kontrol eder.
Filmde 47, dizide 45 uygun İzlelan sağlayıcısı çağrılır. Anthology film/dizi taramasına katılmaz. Canlı TV modülü ve tüm paket kayıtları korunur. Bu karşılaştırma sürümünde 0.6.4 arama süreleri, ağ havuzları ve birleştirme kuralları değişmemiştir.
Tüm uygun sağlayıcılar eşzamanlı başlatılır. Hedef: 6,2 saniye içinde dönen adayları 8,9 saniyeye kadar doğrulayıp birleştirmek. 0.6.0 seçim ve birleştirme kuralları korunur. Hızlı sonuç doğrulanamazsa ilk arama aynı iş üzerinden 22 saniyelik kapsamlı taramaya devam eder. Nuvio ilk HTTP çağrısında 9 saniyeye kadar bekler, gerekirse 200 durum kodlu sorgularla aynı işi takip eder. Hızlı sonuç sonraki aramalarda önbellekten aynen döner; geç sağlayıcılardan daha fazla parça alabileceği garanti edilmez. Tamamlanan sonuç en fazla on dakika önbellekte tutulur. Başarısız ve zaman aşımına uğrayan sağlayıcılar teşhis kaydında belirtilir. Bir modülün çağrılması başarılı sonuç vereceği anlamına gelmez.
Sunucu IMDb kimliklerini Cinemeta ile TMDB kimliklerine dönüştürür.
Sunucu sadece izinli içeriklerin oynatılması için kullanılmalıdır.

## Birleştirme

Tüm dönen adayların Türkçe dış altyazıları alınır. 720p, 1080p ve 2160p varsa düşük kaliteler elenir; bunlar yoksa 480p ve 360p korunur. Uygun HLS masterlarda ayrı ses listeleri ve açıkça tanımlanmış tek dilli gömülü sesler, zaman çizgisi aynıysa farklı görüntü katmanlarıyla eşleştirilebilir. Uygun HLS masterlarda yerleşik Türkçe altyazılar ve orijinal dil/Türkçe sesler korunur. Aynı sağlayıcının birden fazla HLS varyantı korunur.
Uyumlu HTTPS HLS video, ayrı ses ve WebVTT altyazı listeleri aynı master listede birleştirilebilir.
Farklı HTTP istek başlıkları, şifreli veya farklı zaman çizelgeli parçalar birleştirilmez. Native closed-caption grupları birleşmiş master içinde korunur. Orijinal dil doğrulanırsa, birleşen sesler Türkçe ve orijinal dil ile sınırlandırılır. Doğrudan native masterın içindeki fiziksel olarak gömülü sesleri otomatik ayrıştırmak henüz desteklenmez. Tamamlanan taramadaki Türkçe dış altyazılar ilk cevaba eklenir; oynatıcının bunları yerleşik olarak göstermesi garanti değildir. Ücretsiz Render soğuk başlangıcı ayrıca zaman alabilir.
Segment sınırlarının uyuşması farklı kurguların birebir aynı olduğunu kanıtlamaz.
Birleştirme başarısızsa mevcut tek bir yayın döndürülür.
Sunucu medya dosyalarını aktarmadığı için cihazın CDN bağlantılarına erişebilmesi gerekir.
İstek cevabında scan alanı çağrı sayısı, zaman aşımı ve birleştirme sayıları hakkında teşhis bilgisi taşır.
Her oynatıcı tüm ses veya altyazı seçeneklerini aynı şekilde sunmayabilir.

## Yerel dosyalarda paketleme

pack-local.py, erişim hakkı olan yerel MP4/MKV dosyaları için ayrı bir FFmpeg aracıdır.
Dosyaların aynı kurguya ait olduğunu operatör doğrular. Video çözünürlüklerini, gömülü sesleri ve desteklenen metin altyazılarını ayrı HLS listelerine dönüştürür.
Örnek: {"same_edit":true,"original_language":"en","inputs":[{"file":"film.mp4"},{"file":"dublaj.mkv","offset":0.0}]}
python3 pack-local.py config.json hls-output
Çıktı dizini daha önce mevcut olmamalıdır. Farklı kurgular için otomatik senkron ve resim tabanlı altyazılar desteklenmez.
Bu yerel paketleme aracı Render'da uzaktaki sağlayıcılara otomatik uygulanmaz. Ücretsiz sunucu tüm film dosyalarının yeniden kodlanması için kullanılmıyor.

## Çalıştırma ve test

Node.js 22 veya üzeri. npm install sonrasında node -e "require('./bundle').prepare()" ve npm test, ardından npm start.
Render derlemesi node --test test.js ile hazırlığı da yapar.
Otomatik testler üretilmiş HLS listeleri ile tüm uygun modüllerin çağrılmasını, birleştirme, giriş doğrulama ve API davranışını denetler.

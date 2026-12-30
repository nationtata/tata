# Tek Yayın 0.6.7 (0.6.0 tabanı)

Tek Nuvio JavaScript plugin kurulumu: https://tek-yayin-nationtata.onrender.com/v67/manifest.json
Android, TV ve telefon için JavaScript plugin çalıştırabilen Nuvio sürümü gerekir.
Her arama en fazla bir yayın döndürür. Katalog oluşturmaz ve başka plugin sonuçlarını değiştirmez.

## Sağlayıcılar ve tam tarama

- Anthology 1.8.45, 33 modül paketli ancak film/dizi taramasında devre dışı
- İzlelan 1.14.678, 50 modül
- [Paket denetimi](https://tek-yayin-nationtata.onrender.com/providers.json)

Render derlemesi 83 dosyayı SHA-256 ile doğrular ve modüllerin getStreams işlevlerini kontrol eder.
Filmde 47, dizide 45 uygun İzlelan sağlayıcısı çağrılır. Anthology film/dizi taramasına katılmaz. Canlı TV modülü ve tüm paket kayıtları korunur. Film ve dizi için mutlak 8,5 saniyelik iş süresi, 9 saniyelik sunucu cevap süresi uygulanır. Canlı TV bu değişikliğin dışındadır.
Render açılırken doğrulanmış sağlayıcı motoru önceden derlenir ve bir işçi hazır bekler. Her arama yeni VM context, ağ isteği grubu ve sonuç önbelleği kullanır; yalnızca derlenmiş kod, DNS ve TLS bağlantı havuzları yeniden kullanılır. Film/dizi aramasında geçmiş başarılı İzlelan sağlayıcılarından 8 eşzamanlı iş başlatılır; slot boşalınca sıradaki sağlayıcı alınır. 1,9 saniye sonra doğrulanmış özellikler hâlâ eksikse en fazla 4 ek slot açılır. Hiçbir anda 12 sağlayıcıdan fazlası eşzamanlı aranmaz. 47/45 kayıt korunur fakat süre ve bulunan özelliklere göre hepsi çağrılmayabilir. HLS video, ses, altyazı doğrulamaları taramayla birlikte yürür. 9 saniye sonunda oynatılabilir sonuç yoksa boş döner; yavaş parçalar uydurulmaz. Sunucu soğuk başlangıcı ve cihazın ağ gecikmesi ayrıca zaman alabilir. Hazır sonuç cache TTL kapsamında sabit kalır. Sağlayıcı süreleri, maksimum eşzamanlılık, VM, işçi bekleme, ilk eşleşme ve birleşim süreleri uygulama kayıtlarında tutulur.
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

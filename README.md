# Tek Yayın 0.5.4

Tek Nuvio JavaScript plugin kurulumu: https://tek-yayin-nationtata.onrender.com/v54/manifest.json
Android, TV ve telefon için JavaScript plugin çalıştırabilen Nuvio sürümü gerekir.
Her arama en fazla bir yayın döndürür. Katalog oluşturmaz ve başka plugin sonuçlarını değiştirmez.

## Sağlayıcılar ve tam tarama

- Anthology 1.8.45, 33 modül
- İzlelan 1.14.678, 50 modül
- [Paket denetimi](https://tek-yayin-nationtata.onrender.com/providers.json)

Render derlemesi 83 dosyayı SHA-256 ile doğrular ve modüllerin getStreams işlevlerini kontrol eder.
Filmde 79, dizide 77 uygun sağlayıcının tamamı çağrılır. Canlı TV modülü kanal kimliği için ayrıdır.
Tüm uygun sağlayıcılar aynı 22 saniyelik arama penceresini kullanır; public HTTPS bağlantıları havuzlanır. Nuvio kısa durum sorgularıyla aynı taramayı takip eder. İlk HLS sonucu manifest ve alt liste kontrolünden geçince doğrudan sağlayıcı bağlantısı döndürülür. Arka planda diğer sağlayıcıların taraması sürer; tamamlanan uyumlu birleşim sonraki aramada önbellekten gelir. İlk oynatmada geç gelen seçeneklerin yer alması garanti değildir. Geçici oturum yönlendirmesi kullanılmaz. İlk sonuç hazır değilse boş yayın uydurulmaz. Bir modülün çağrılması başarılı sonuç vereceği anlamına gelmez.
Sunucu IMDb kimliklerini Cinemeta ile TMDB kimliklerine dönüştürür.
Sunucu sadece izinli içeriklerin oynatılması için kullanılmalıdır.

## Birleştirme

Tüm dönen adayların Türkçe dış altyazıları alınır. 720p, 1080p ve 2160p varsa düşük kaliteler elenir; bunlar yoksa 480p ve 360p korunur. Uygun HLS masterlarda yerleşik Türkçe altyazılar ve orijinal dil/Türkçe sesler korunur. Aynı sağlayıcının birden fazla HLS varyantı korunur.
Uyumlu HTTPS HLS video, ayrı ses ve WebVTT altyazı listeleri aynı master listede birleştirilebilir.
Farklı HTTP istek başlıkları, şifreli veya farklı zaman çizelgeli parçalar birleştirilmez. Native closed-caption grupları birleşmiş master içinde korunur. Orijinal dil doğrulanırsa, birleşen sesler Türkçe ve orijinal dil ile sınırlandırılır. Doğrudan native masterın içindeki fiziksel olarak gömülü sesleri otomatik ayrıştırmak henüz desteklenmez. Farklı kaynaklardan geç gelen dış altyazıların ilk cevapta oynatıcıya aktarılması garanti değildir. Ücretsiz Render soğuk başlangıcı ayrıca zaman alabilir.
Segment sınırlarının uyuşması farklı kurguların birebir aynı olduğunu kanıtlamaz.
Birleştirme başarısızsa mevcut tek bir yayın döndürülür.
Sunucu medya dosyalarını aktarmadığı için cihazın CDN bağlantılarına erişebilmesi gerekir.
İstek cevabında scan alanı çağrı sayısı, zaman aşımı ve birleştirme sayıları hakkında teşhis bilgisi taşır.
Her oynatıcı tüm ses veya altyazı seçeneklerini aynı şekilde sunmayabilir.

## Yerel dosyalarda paketleme

pack-local.py, erişim hakkı olan yerel MP4/MKV dosyaları için ayrı bir FFmpeg aracıdır.
Dosyaların aynı kurguya ait olduğunu operatör doğrular. Video çözünürlüklerini, gömülü sesleri ve desteklenen metin altyazılarını ayrı HLS listelerine dönüştürür.
Örnek: {"same_edit":true,"inputs":[{"file":"film.mp4"},{"file":"dublaj.mkv","offset":0.0}]}
python3 pack-local.py config.json hls-output
Çıktı dizini daha önce mevcut olmamalıdır. Farklı kurgular için otomatik senkron ve resim tabanlı altyazılar desteklenmez.
Bu yerel paketleme aracı Render'da uzaktaki sağlayıcılara otomatik uygulanmaz. Ücretsiz sunucu tüm film dosyalarının yeniden kodlanması için kullanılmıyor.

## Çalıştırma ve test

Node.js 22 veya üzeri. npm install sonrasında node -e "require('./bundle').prepare()" ve npm test, ardından npm start.
Render derlemesi node --test test.js ile hazırlığı da yapar.
Otomatik testler üretilmiş HLS listeleri ile tüm uygun modüllerin çağrılmasını, birleştirme, giriş doğrulama ve API davranışını denetler.

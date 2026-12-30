# Tek Yayın 0.6.2

Tek Nuvio JavaScript plugin kurulumu: https://tek-yayin-nationtata.onrender.com/v62/manifest.json
Android, TV ve telefon için JavaScript plugin çalıştırabilen Nuvio sürümü gerekir.
Her arama en fazla bir yayın döndürür. Katalog oluşturmaz ve başka plugin sonuçlarını değiştirmez.

## Sağlayıcılar ve tam tarama

- Anthology 1.8.45, 33 modül
- İzlelan 1.14.678, 50 modül
- [Paket denetimi](https://tek-yayin-nationtata.onrender.com/providers.json)

Render derlemesi 83 dosyayı SHA-256 ile doğrular ve modüllerin getStreams işlevlerini kontrol eder.
Filmde 79, dizide 77 uygun sağlayıcının tamamı çağrılır. Canlı TV modülü kanal kimliği için ayrıdır.
Tüm uygun sağlayıcılar aynı 22 saniyelik arama penceresini kullanır; public HTTPS bağlantıları havuzlanır. Nuvio HTTP 200 durum sorgularıyla aynı taramayı takip eder; tamamlanmış önbellek ilk istekte doğrudan döner. Sunucu ilk ve son sorgu süresini ve sorgu sayısını kaydeder. Tarama ve uyumlu birleşim tamamlanana kadar ilk arama bekler; geçici kısmi sonuç yayımlanmaz. Tamamlanan sonuç en fazla on dakika önbellekte tutulur. Başarısız ve zaman aşımına uğrayan sağlayıcılar teşhis kaydında belirtilir. Bir modülün çağrılması başarılı sonuç vereceği anlamına gelmez.
Sunucu IMDb kimliklerini Cinemeta ile TMDB kimliklerine dönüştürür. Film/dizi türü ve dizilerde sezon/bölüm kimliği zorunludur. Aramayı her sağlayıcının kendi getStreams sistemi yapar. Aynı içerik kimliği, tür, sezon ve bölüm ile çağrılan sağlayıcıların döndürdüğü adresler kullanılır. Açık kimlik veya bölüm çelişkisi bulunan adaylar elenir; ek kimlik kanıtı taşımayan opak adresler sağlayıcının bildirdiği aday olarak kabul edilir. Teşhis kaydı bağımsız kimlik kanıtı bulunan, sağlayıcının bildirdiği ve çelişen adayları ayrı sayar. Sağlayıcı yanlış içerik döndürüp bunu metadata ile belli etmezse bu yöntem hatayı garantiyle saptayamaz.
Sunucu sadece izinli içeriklerin oynatılması için kullanılmalıdır.

## Birleştirme

Tüm dönen adayların Türkçe dış altyazıları alınır. 720p, 1080p ve 2160p varsa düşük kaliteler elenir; bunlar yoksa 480p ve 360p korunur. Uygun HLS masterlarda ayrı ses listeleri ve açıkça tanımlanmış tek dilli gömülü sesler, zaman çizgisi aynıysa farklı görüntü katmanlarıyla eşleştirilebilir. Uygun HLS masterlarda yerleşik Türkçe altyazılar ve orijinal dil/Türkçe sesler korunur. Aynı sağlayıcının birden fazla HLS varyantı korunur.
Uyumlu HTTPS HLS video, ayrı ses ve WebVTT altyazı listeleri aynı master listede birleştirilebilir.
Farklı HTTP istek başlıkları, şifreli veya farklı zaman çizelgeli parçalar birleştirilmez. Native closed-caption grupları birleşmiş master içinde korunur. Orijinal dil doğrulanırsa, birleşen sesler Türkçe ve orijinal dil ile sınırlandırılır. Doğrudan native masterın içindeki fiziksel olarak gömülü sesleri otomatik ayrıştırmak henüz desteklenmez. Tamamlanan taramadaki Türkçe dış altyazılar ilk cevaba eklenir; oynatıcının bunları yerleşik olarak göstermesi garanti değildir. Ücretsiz Render soğuk başlangıcı ayrıca zaman alabilir.
Segment sınırlarının uyuşması farklı kurguların birebir aynı olduğunu kanıtlamaz.
Birleştirme başarısızsa doğrulanmış orijinal ses, kimliği belirsiz daha yüksek çözünürlükten önceliklidir. Yanlış dildeki adaylar kullanılmaz. Scan coverage alanı kaynak sayısını, kullanılabilen ve birleştirilemeyen çözünürlükleri ve doğrulanan sesleri ayrı gösterir.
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

## Deneysel 0.7.1 cihaz içi eklenti

Kurulum: https://tek-yayin-nationtata.onrender.com/v71/manifest.json
Eski 0.6.2 bağlantısı ve sunucu arama sistemi ayrı tutulur. Deneysel eklenti 83 modülü paketler ve Nuvio'nun verdiği içerik kimliği/tür/sezon/bölümü aynen kullanarak yerel ortamda çalıştırır. Nuvio'nun başka bir kurulu eklentinin sonuçlarını okumaya yarayan bir arayüzü bulunmadığından, bu sürüm aynı modülleri yeniden çağırır; diğer eklentinin kullanıcıya özel ayarlarını okuyamaz. Render yalnızca uyumlu HLS rendisyonlarının manifestini oluşturur; cihaz içi TMDB anahtarı ve sağlayıcı ayarları Render'a gönderilmez. Fiziksel olarak MKV/MP4 içine gömülü ses/altyazıları ayrı dosyalara çıkarmak desteklenmez. Cihaz testleri gerekli.

0.7.1: Nuvio QuickJS URLSearchParams arayüzüyle uyumlu kimlik doğrulaması; 0.7.0 bağlantısı yeni sürüme yönlendirilir.

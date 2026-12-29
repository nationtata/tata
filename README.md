# Tek Yayın · 0.2.2

Nuvio JavaScript eklentisi ve Render üzerinde çalışan HLS liste servisi.
Kurulum için web servisinin /manifest.json adresini eklenti deposu olarak ekleyin.
Katalog eklemez. TMDB film ve bölüm kimliği gerekir. Başka eklentiler kendi sonuçlarını göstermeye devam eder.

## Kaynaklar

- [Anthology](https://github.com/falsisdev/anthology/tree/bd17cb5ba35a47e2deda0be04cb76ac0af20a35e) 1.8.45, canlı TV hariç 32 modül.
- [İzlelan](https://cdn.izlelan.com/manifest.json) 1.14.677, 50 sürümlü modül.

Depo üçüncü taraf modül dosyalarını içermez. registry.json incelenen sürümlerin URL, tür ve SHA-256 değerlerini tutar.
Render derlemesi sık kullanılan modüllerin özetini doğrular ve bunları kurulum dosyasına dahil eder. Diğer modülleri Nuvio gerektiğinde indirir ve doğrular. Kod değiştiğinde ilgili modül yeniden incelenip özet güncellenene kadar atlanır.
Paket dışındaki modüller için CryptoJS ve dinamik JavaScript, tüm kaynaklar için fetch gerekir. Üçüncü taraf kodu cihazdaki eklenti çalışma ortamında çalışır.
Modüller kendi servislerine bağlanabilir. Yalnızca erişim hakkınız olan içeriklerle kullanın.

## Davranış

Tür ve bölüm eşleşmesine göre en fazla dört iş aynı anda başlar. 14,5 saniyeden sonra yeni sağlayıcı başlatılmaz. İlk sonuç alınırsa ek kaynaklar için 1,8 saniyelik süre ayrılır.
Ağ ve cihaz hızına bağlı olarak uygun kaynakların bir bölümü çalıştırılabilir. Başarısız sağlayıcılar atlanır.
Sonuç yoksa boş dizi, aksi hâlde bir oynatma kaydı döner. Altyazılar URL bazında tekilleştirilir.
Öncelik HLS ve yüksek çözünürlüktedir. Birleştirme, eşleşen istek başlıklarıyla en fazla sekiz sağlayıcının
şifresiz, sonlu HTTPS listelerini inceler. Farklı kurguları otomatik olarak tanımaz. Segment süreleri ve
toplam süre farkı en fazla 250 ms olan uyumlu alternatifler kullanılabilir. Kaynakta ayrı ses listesi varsa
uyumlu sesler eklenebilir. Bir videonun içine gömülü sesi diğer dosyaya taşımaz. MP4 ve MKV dönüştürmez.
Uyumsuzlukta tek ana akışa döner. Kalite seçimi ve altyazı gösterimi istemciye bağlıdır.

## Sunucu

Sunucu, cihazın seçtiği video ve ses listesi URL'lerinden bir HLS ana listesi kurar.
Karışım gerekirse imzalı bağlantılar da dahil alt liste adresleri geçici olarak Render'a iletilebilir.
İstek başlıkları, medya dosyaları ve sağlayıcı kodu sunucuya aktarılmaz. Sunucu oynatma sırasında bu adreslere istek yapmaz. İsteğe bağlı derleme kontrolü, örnek kimliklerle sağlayıcı yanıtlarını denetler.
Listeler bellekte en fazla dört saat tutulur. Yeniden başlatma veya uyku sonrasında yeniden arama gerekebilir.
Yerel kontrol için Node.js 20 veya üzeriyle npm test ve npm start kullanın.
GET /healthz yapılandırılmış modül sayılarını gösterir. Bu değerler oynatma başarı sayısı değildir.
Yayımlarken PORT ve RENDER_EXTERNAL_URL platformdan gelir. Harici HTTPS adresi olmayan yerel testte
uzak liste birleştirme kapalıdır.

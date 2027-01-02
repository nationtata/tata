# 0.8.7 — Reliable provider preference and Ace as last resort

- Install at `/v87/manifest.json`; default is 0.8.7. Version 0.8.6 client and manifest are retained against the shared backend; exact 0.8.6 rollback commit is `0e39fbe7572906312a2558dceee29622928a8b4c`.
- Anime source priority starts with Law, then AsyaAnimeleri, then the other eligible providers. Original-language and verified Turkish-subtitle suitability and actual audio evidence still outrank equivalent provider preference. An empty response from Law is not a pending lookup; no artificial wait or retry for a completed NO_RESULT.
- For films, series and anime, Ace is a last usable fallback, not a higher-resolution or faster-response winner. Verified suitable non-Ace native profiles (including plain HLS) take precedence. When such HLS alternatives exist, exclude Ace from the compatible rendition mix; avoid attaching Ace-only external subtitles to a non-Ace base. No change to edition/header/timeline compatibility checks.
- Already-running alternative direct/picture preflights get a final bounded grace (up to 650 ms within the existing hard deadline); direct alternatives to Ace use the existing metadata-only checks with an eight-candidate cap for ordinary lookups. Ace does not cause an early-complete checkpoint and cannot supersede a completed non-Ace checkpoint on feature score alone. Ace-dependent results are not retained in the lookup cache.
- Search diagnostics identify the selection policy and Ace fallback. Registry hashes, allowed access, existing provider time limits, and live-TV catalog are unchanged. Native playback still requires real-device validation; successful metadata/playlist preflight is not proof of playback.

# 0.8.6 — Source discovery resilience and direct video diagnostics

- Install at `/v86/manifest.json`; default is 0.8.6. The v85 manifest/client are retained against the shared backend; the 0.8.5 exact-tree restore commit `2a368d69723fb6823a2adf484dee57e5b077dca7` remains the complete rollback reference.
- Ordinary, uncredentialed provider catalog/metadata GET requests can retry an identical request once on transient 500/502/503/504, temporary DNS, connection or timeout failures only; six reservations per lookup at most, one per request key, a short second request, and the existing 9.5-second job deadline. Explicit authorization denial, throttling/Retry-After, permanent DNS errors, method and destination-policy failures, media/playlist probes, signed-query and credential-bearing reads are not retried through this path.
- Metadata-only direct-video HEAD checks use a separately bounded 3.5s transport deadline/pool rather than the old 2.2s subtitle timeout, and can retry once on transient failures only within the job budget. Require positive video metadata; never treat HEAD denial/unsupported, non-video MIME or timeout as playable. Direct check records provider, status, HTTP code, elapsed time and retry count without URLs.
- Separate ordinary GET and bounded probe memo keys. Keep standard fetch Headers representation in the VM and compare its values, retaining the existing delivery allowlist. Log restricted optional module attempts and provider execution/output stages rather than granting filesystem, process or arbitrary dependency access. Distinguish unsupported response shape from a genuinely empty list.
- When trusted title metadata identifies anime mid-search, interleave already-eligible providers from both source groups inside the existing lane budget. The configured Anthology Anime opt-out is carried into isolated workers; no extra providers, live-TV or catalog changes. The reviewed provider hashes and pinned configuration revision stay unchanged, without enabling blocked providers or altering authentication, network identity or destination policy.
- Tests use synthetic public metadata and fixtures, never live media. Render's environment, DNS/access denials and actual device playback remain independently verifiable; the code cannot guarantee an upstream returns results or offers Turkish audio/subtitles.

# 0.8.5 — Native audio evidence, parallel preflight and consistent audio labels

- Installation: `/v85/manifest.json`; default manifest 0.8.5. The v84 client/manifest are preserved on the shared backend; the 0.8.4 Git commit is the full rollback reference.
- A valid unencrypted native audio child playlist whose normal HEAD metadata request returns 405/501 may be retained **only in its own native rendition group**, with positively checked picture access. It is marked `HEAD_UNSUPPORTED_METADATA_ONLY`, never counted as verified segment access, never used as a cross-source audio donor, never cached as a verified profile/checkpoint. An explicit Allow without GET, authorization denial, missing segment, rate limit or transport failure is not this fallback. No alternative method, media fetch, credential alteration or access-control workaround is introduced; this is not a real playback guarantee.
- Start picture segment access metadata in parallel with audio validation, rather than after the first audio check; reserve a bounded transport pool for existing preflight requests, with the existing 9.5-second worker deadline. Record audio evidence by provider/language and distinguish manifest, timeline and access-verified quality in diagnostics. Known omitted qualities receive a shorter cache TTL.
- Parent-managed bounded, one-hour verified audio/title-metadata history follows recycled workers; file persistence is best-effort and contains typed title IDs, verified provider identifiers and classification only. The default temporary file survives process restarts on the same filesystem, not instance replacement; `TY_HISTORY_FILE` can point to an existing durable volume if configured. Every lookup verifies its own media again.
- Final generated HLS AUDIO group names are exactly **Orijinal** and **Dublaj**, original first, one actual track per role. Turkish-original content uses only **Orijinal**; absent roles are not fabricated. Direct files and unidentified muxed tracks keep their underlying container/player metadata; no remux or invented label is used when it cannot be established. Existing Turkish subtitle naming is unchanged.
- Synthetic regressions cover native-only HEAD unsupported versus denial/rate limit, independent video verification, canonical names/deduplication, history reload/expiry, and previous versions. Authorized real-device testing remains required. Registry, live-TV and catalogs unchanged.

# 0.8.4 — Turkish audio verification and stable quality profiles

- Nuvio: `/v84/manifest.json`; the default manifest serves 0.8.4. The v83 manifest/client remain on the shared current backend. The 0.8.3 commit is the full rollback reference.
- Pending Turkish audio checks retain their existing verification lane and publish stable, incrementally verified HLS inventory. Final delivery may wait up to 1,150 ms for in-flight Turkish audio and its associated probe, within the existing 9.5-second worker deadline. Checkpoints do not wait. A deadline or a genuine access/format failure may still lead to a fallback.
- Separate audio segment metadata requires positive HEAD success. At most one identical HEAD retry is allowed for recognized transient transport errors or HTTP 500/502/503/504 within the deadline; no retry of access denial, rate limit, missing segments, unsupported methods or destination-policy failures. No new media-body retrieval or access-control bypass. Audit reports Turkish track pending/verified/rejected counts, retries, and wait time without source URLs.
- Verified Turkish track metadata (not provider labels) updates bounded per-worker title/type history for one hour and promotes up to three previously verified providers for ordinary film and TV searches. No provider URLs, tokens or credentials are retained in history; current searches revalidate each track. Results with a known missing Turkish option are not cached as stable results; existing verified-result expiry and signed URL TTL rules remain.
- The existing separable rendition extension is available to non-anime films/TV with verified original and Turkish tracks, explicit matching edition IDs, aligned timelines, matching request headers, positively checked video access and no encryption/variables or conflicting burned subtitles. A donor with unknown/muxed audio is ineligible. If no compatible 1080p/2160p exists, retain the verified anchor rather than invent an option. 
- Tests use synthetic manifests and metadata, not live media playback. The real-device Beast Games regression, exact upstream network failure cause, and any delivery-time improvement require authorized field verification. Live TV, provider registry and unrelated catalogs are unchanged.

# 0.8.3 — Stable shared rendition groups and subtitle labels

- Nuvio installation: `/v83/manifest.json`; `/manifest.json` serves the current version. The 0.8.2 Git commit is the full rollback reference; older clients/manifests remain available with the shared current backend.
- Cold movie/TV searches with unknown classification start Law and Kaido in the first two existing lanes. Confirmed non-anime titles keep their ordinary order. Metadata determines anime classification as before; late detection reorders only unstarted work. No expanded provider bundle or deadline.
- A new anime quality-extension path starts with an existing native profile, preserves every anchor quality and its verified separable original/dub audio and selectable Turkish subtitles, and adds eligible 720/1080/2160 variants in one common HLS rendition group. It requires matching explicit edition IDs, header sets, aligned segment timelines, a verified external-only donor audio group, successful video access metadata, and no conflicting burned subtitles or unknown/encrypted playlist variables. In-band or unlabelled audio is not assumed replaceable. The existing profile remains if compatibility cannot be established. No media downloading or repackaging is added.
- `animeExtension` records compatibility decisions per anchor/donor/resolution without logging source URLs. Correctly matched but unverified cross-provider editions are not promised as 4K. Tests exercise synthetic media metadata and HLS composition; real-device playback remains a field test.
- All Turkish external subtitle display names/labels/titles are exactly Türkçe, with independent IDs preserved. Native HLS subtitles use Türkçe for the first option; alternatives use distinct alphabetic suffixes only when in the same rendition group (RFC 8216 section 4.3.4.1.1 requires unique NAME values). No numeric suffixes are generated. Keep valid playlists rather than emit invalid duplicate HLS names.
- Existing anime access restrictions, single-request delivery, metadata validation, live TV and unrelated catalogs remain unchanged.

# 0.8.2 — Playback access and anime startup

- Nuvio installation: `/v82/manifest.json`; `/manifest.json` serves the current version. The v81 manifest/client is retained; all versions share the current backend. The 0.8.1 Git commit is the full rollback reference.
- Keeps the 0.8.1 single-request API 10, deterministic profile comparison, Law subtitle alignment checks and the user-defined anime provider priority. No provider bundle, access-authorization policy, TV channel route, or catalog change.
- Learns anime classification and original language only from successful, matching title metadata. A bounded per-worker type/ID cache reuses these facts for one hour, independent of season/episode, without retaining credentials or media addresses. If explicit client metadata indicates Japanese animation, it passes the existing anime hint. Without a classification, the two reserved lanes wait at most 1 second; known non-anime titles do not reserve them.
- Unsigned HLS video and separate audio child playlists now receive a bounded metadata-only first-segment HEAD check. Explicit access denial, missing segments, and HTML/JSON responses are excluded. Unsupported HEAD and transient failures remain explicitly unverified (not proof of playback). The existing signed-video check is unchanged. Reports contain provider/stage/status counts, not media URLs.
- Within the existing final subtitle grace budget, wait for an already-running Law HLS video probe when Law's Turkish subtitle is verified but its picture is not ready. Do not delay checkpoints, exceed the job budget, or attach unaligned cross-source tracks. Report matched/verified-picture/verified-external/selected Law counts separately.
- The Adventure Time playback regression is addressed by the generic access check: this prevents selecting a candidate explicitly denied at segment level; device playback and the actual cause of that title's failure still require a field test. A successful HEAD or HLS manifest is not proof of playback or an assurance of support for every codec.
- Tests use synthetic media metadata. No real copyrighted media playback or delivery claim is made.

# 0.8.1 — Anime delivery and subtitle validation

Preserves the 0.8.0 provider order and the single-request API. When trusted metadata arrives after the initial scan starts, two lanes briefly reserved from the existing ten start the newly ordered remaining queue; no extra metadata endpoint or provider permissions are added. Late classification invalidates a non-anime checkpoint. Anime HLS verification prioritizes the preferred candidates within the existing concurrency cap. A bounded first/middle/last subtitle-segment sample now requires valid VTT text and at least one real cue, while permitting empty intro segments. This is a conservative sample, not a guarantee of display. Compatible native Law subtitle renditions remain stable across offered qualities. Verified playlist track language is distinguished from direct-media declarations, and Law compatibility diagnostics distinguish unverified editions, missing video proofs and timeline conflicts. Prior version client/manifest retained on the shared backend. No source registry, access-control, TV, or archive changes. No media conversion or access-denial retry. Device playback and burned-in subtitle presence are not proven by server metadata.

# 0.8.0 — Anime source and subtitle priority

Anime-only order: Law, Kaido, Bogard, AsyaAnimeleri, Ace, Loki, Perona, Bonclay, Teach, Shiki, Kalgara, Shanks, Mihawk, Hawkins; remaining eligible providers are fallbacks. The confirmed original language and usable Turkish subtitle or explicitly declared burned-in subtitle remain core selection criteria; source preference outranks quality within comparable profiles. Law external subtitles are considered independently of picture choice and preferred first when the same source or explicitly matching edition and aligned verified HLS timeline permit it. External subtitle checks require a normal GET and a subtitle cue in a bounded text prefix; rejected tracks are not advertised. Verified Law HLS subtitle renditions may also follow a matching picture with the same request headers and aligned segment timelines. No access denials are retried. Law receives reserved check capacity and separate redacted audit status. No registry, TV or authorization changes. v79 client/manifest retained with shared backend. Actual subtitle rendering and source synchronization require device testing with authorized media; the presence of cues is not a guarantee of display.

# 0.7.9 — Anime subtitle method compatibility

Anime-only external and HLS subtitle inspection: when HEAD returns 405/501 and GET is supported (or HEAD gives ambiguous text metadata), use one normal GET with the unchanged provider URL and request headers. Only up to 16 KiB of subtitle text are inspected, without caching, relaying or logging contents. Recognize VTT, SRT, ASS and SSA prefixes; reject HTML, binary media, or unsupported formats. Explicit denials (401/403/451), rate limits and method restrictions are not bypassed or retried. A final grace window of up to 650 ms for the already running subtitle checks stays within the existing search deadline. Audit now distinguishes HEAD/GET and head-status fallback, including subtitle segments. Native subtitle group and original-language selection are retained; v78 client/manifest retained with shared backend. No changes to provider registry, authorization, live TV or ordinary movie/TV source selection. Player-side access and visible subtitle rendering still need real-device verification.

# 0.7.8 — Anime subtitle stability

Anime-only priority: Law, Lili, Fujitora, Beckman, AnimeciX, Vivi, then other existing anime modules. Original-language evidence and usable Turkish subtitle options outrank picture quality; explicit hardcoded Turkish subtitle declarations are separate from selectable tracks. Unverified direct labels are not proof of subtitle presence. External subtitle HEAD metadata checks, stable external track IDs, and a consistent native HLS subtitle group across selected qualities; mixed editions must have explicit identity and matching timelines. A failed HEAD check is conservative and may omit an otherwise valid subtitle. No modification to upstream authorization or inaccessible sources. v77 client/manifest retained; same backend. Real-player verification remains required.

# 0.7.7 — Anime profile and component audit

Anime-only verified-original ranking, same-source aligned HLS subtitle renditions, deduplication of embedded/externally listed identical HLS subtitles, an explicitly same-edition fully separable hybrid profile, and redacted component provenance. Checkpoint audit now reports the delivered profile instead of the discarded final candidate. Direct VTT/SRT remain external; no raw media conversion or access-control workaround. No upstream provider activation changes; normal movie/TV selection and scan budgets are unchanged. Previous v76 manifest/client remain available, sharing the current backend.

# 0.7.6 — Anime provider eligibility trial

AnimeciX, DiziWatch and SonAnime are eligible again for anime only. HTTP 200 at the homepage is not proof of media access. AnimePraX (timeout), Anizm (403) and Anizium (401 and unverified authorization mechanism) remain inactive. No access-denial bypass, media engine or timeout behavior changes. The 0.7.5 client/manifest remain separately versioned; both clients use the current backend. Normal film/TV scans and live TV are unchanged.

# 0.7.5 — Signed HLS 403 playback guard (0.7.4-compatible)

0.7.5 is based on 0.7.4 and retains the Nuvio getStreams response contract, single-request API 10, provider routing, subtitle/audio merging, Android/iOS compatibility assumptions and the existing Izlelan/Anthology Anime registry. /v74 manifest and client are pinned separately; /v75 is the new versioned installation.

A signed HLS playlist may load in the metadata scan while its first real media segment returns HTTP 403. For signed sources only, a public-HTTPS checked GET with Range bytes=0-0 validates access to the first segment; the response body is discarded immediately and never relayed. Denied or unreachable renditions are excluded so another verified source can be chosen. This is an authorization-respecting check, not a DRM or access-control workaround. Device-specific CDN restrictions may still cause 403 on a client even when Render succeeds; those require provider-authorized support, not a proxy bypass.

Token- or signature-bearing source results have at most 45 seconds successful lookup cache lifetime, and s=Unix timestamp plus e=duration expiry is also recognized. Unsigned source cache behavior remains unchanged. The original HLS playlist persistence policy remains intact for active playback. TY_VERIFY_SEGMENTS=false disables the optional check for an immediate operational rollback without changing the build.

Regression coverage adds signed segment 403, accessible signed segment, unsigned HLS, signed source expiry and versioned v74/v75 routes. The existing provider count and identity rules are unchanged.

# 0.7.4 — Erişim reddi veren anime kaynaklarının devre dışı bırakılması

0.7.4, 0.7.3'ün ses seçimi adlarını, tek HTTP isteğini, tek yayını, sağlayıcı paketini ve tarama akışını korur. ISO 639-1, ISO 639-2/B ve BCP 47 ses dil etiketleri karşılaştırmadan önce ortak dile çevrilir. Japonca içerikte `jpn` parçası orijinal dil olarak tanınır; `en-US` parçası yanlışlıkla orijinal kabul edilmez. Oyuncuya giden seçilebilir ses adları yalnızca `Orijinal` ve `Dublaj` olur. Türkçe orijinal içerikte tek ses `Orijinal` adını alır. v70-v73 manifestleri/istemcileri geri dönüş için sabitlenmiştir. Yeni manifest `/v74/manifest.json` yolundadır.

Anime aramalarında İzlelan ile Anthology içinden AniMOM, AsyaAnimeleri ve SeiCode taranır. Önceki günlüklerde kalıcı veya çoğunlukla 403 erişim reddi veren AnimeciX, AnimePraX, Anizium, Anizm, DiziWatch ve SonAnime anime taramasından çıkarılmıştır. Paket/registry içinde geri dönüş ve teşhis için tutulurlar. Normal film ve dizi aramalarında Anthology modülleri yüklenmez veya çağrılmaz. Anime modülleri Anthology `1.8.45` sürümünün commit `239c30a` kodundan SHA-256 ile pinlenmiştir. `Anthology+` genel motoru dışarıda bırakılmıştır; kaynak kodu anime dışı film sağlayıcılarını da çalıştırıyor.

Geri dönüş için Render ortamında `TY_ANTHOLOGY_ANIME=false` ayarı kalan üç Anthology Anime modülünü de anime taramalarından çıkarır; ayar tanımsızsa entegrasyon açıktır.

Her tarama `sourceBreakdown` ile kaynak bazında sağlayıcı sonucu, hata sınıfı, ağ durumu ve ham/kabul edilen sonuç sayılarını raporlar. Anime taramalarında `anthologyContribution` ham sonuçları, doğrulanmış grupları ve seçilmiş taban kaynağını ayırır. `omittedQualityDetails`, doğrulanmış olup son profile alınmayan çözünürlükleri sağlayıcı ve zaman çizelgesi doğrulama durumu ile yazar. `featureStatus` dublaj kaybını ve profil dışında kalan doğrulanmış çözünürlüğü işaretler. Ses dilinin metadata bilgisi bilinmiyorsa rastgele bir yabancı dil orijinal diye sunulmaz; yalnızca Türkçe ve sağlayıcının açıkça `original` dediği ses tutulur.

0.7.0'dan kalan teknik ve oynatıcı kısıtları aşağıda belgelenmiştir; bu sürüm bunları cihaz üzerinde kendiliğinden doğrulanmış saymaz.

- Film/dizi istemcisi, 0.3.0 örneğindeki gibi bir GET isteğiyle API 10 üzerinden kesin sonucu bekler. İstemcide zamanlayıcı veya durum sorgusu yoktur; ortak sunucu işi ve başarılı sonuç önbelleği korunur.
- Sunucu iş bütçesi 9,5 saniye; normal toplama penceresi en fazla 7,1 saniyedir. Ağ/soğuk başlangıç ve cihaz süreleri bu hedefin dışına çıkabilir.
- Birleştirme aşamasında hazır ve doğrulanmış HLS grupları varsa geciken isteklere tekrar bekleyerek teslim süresinin harcanması engellenir. Eksik yetkili parçalar, birleştirilmemiş kaynaklar ve sağlayıcı beyanları doğrulanmış parçalardan ayrı kaydedilir.
- Film/dizi taraması İzlelan ile sınırlıdır; canlı TV yolu değişmedi. Anime öncelikleri Fujitora, Lili, Beckman, Law ve Vivi. 403/401/451 cevaplarına saygı gösterilir; erişim kontrolleri aşılmaz.
- HLS varsayılanları gerçek cihazlarda ayrıca doğrulanmalıdır. Tanımlı olmayan veya uyumsuz gömülü ses parçalarını ayrı ses dosyası gibi sunmaz.

# Tek Yayın 0.6.9 (0.6.0 tabanı)

Tek Nuvio JavaScript plugin kurulumu: https://tek-yayin-nationtata.onrender.com/v69/manifest.json
Android, TV ve telefon için JavaScript plugin çalıştırabilen Nuvio sürümü gerekir.
Her arama en fazla bir yayın döndürür. Katalog oluşturmaz ve başka plugin sonuçlarını değiştirmez.

## Sağlayıcılar ve tam tarama

- Anthology film/dizi için kaldırıldı; yalnızca önceki canlı TV modülü (1.8.45) ayrı kaldı
- İzlelan 1.14.678, 50 modül
- [Paket denetimi](https://tek-yayin-nationtata.onrender.com/providers.json)

Render derlemesi 51 dosyayı SHA-256 ile doğrular ve modüllerin getStreams işlevlerini kontrol eder.
Filmde 47, dizide 45 uygun İzlelan sağlayıcısı çağrılır. Anthology film/dizi taramasına katılmaz. Canlı TV modülü korunur. Film/dizi iş bütçesi 8,5 saniyedir. API 9 yaklaşık 5 saniye içinde sonuç hazır değilse aynı iş için bekleme bileti döndürür; plugin hazır sonucu aynı aramada alır. Olağan hedef 10 saniyedir, iletişim hatasındaki kurtarma bütçesi 22 saniye; ücretsiz Render soğuk açılışında hedef garanti edilmez. Canlı TV bu değişikliğin dışındadır.
Render açılırken doğrulanmış sağlayıcı motoru önceden derlenir ve bir işçi hazır bekler. Her arama yeni VM context, ağ isteği grubu ve sonuç önbelleği kullanır; yalnızca derlenmiş kod, DNS ve TLS bağlantı havuzları yeniden kullanılır. Film/dizi aramasında geçmiş başarılı İzlelan sağlayıcılarından 10 eşzamanlı iş başlatılır; slot boşalınca sıradaki sağlayıcı alınır. 1 saniye sonra en fazla 4 ek slot açılır. Hiçbir anda 14 sağlayıcıdan fazlası eşzamanlı aranmaz. Öncelik sırası önceki ölçümlere göre güncellenmiştir (az sayıda örnek, kalıcı eleme yok). 47/45 kayıt korunur fakat süre ve bulunan özelliklere göre hepsi çağrılmayabilir. HLS video, ses, altyazı doğrulamaları taramayla birlikte yürür. 3 saniyeden itibaren zaten doğrulanmış HLS parçalarıyla ara birleşim hazırlanır; orijinal ses, varsa Türkçe dublaj, tüm hedef çözünürlükler ve en az dört farklı Türkçe altyazı doğrulandığında erken bitirilir. Eksik özellikler için tarama sürer. Son birleştirmeye yaklaşık 1,8 saniye ayrılır. İşçi zaman aşımında doğrulanmış ara birleşim varsa tek sonuç olarak geri döner; oynatılabilir doğrulanmış bir aday yoksa boş döner. Yavaş parçalar uydurulmaz. Sunucu soğuk başlangıcı ve cihazın ağ gecikmesi ayrıca zaman alabilir. Hazır sonuç cache TTL kapsamında sabit kalır. Sağlayıcı süreleri, maksimum eşzamanlılık, VM, işçi bekleme, ilk eşleşme ve birleşim süreleri uygulama kayıtlarında tutulur.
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


## 0.6.9 tanılama ve doğruluk

- Sağlayıcı ham sonuç adedi, kabul/ret sayıları, yükleme/çalıştırma/filtre süreleri, anonim HTTP durum sayıları ve hata kategorileri ayrı tutulur. Sağlayıcı kendi hatasını yakalayıp boş dizi döndürürse ağ kaydı yoksa kök neden bilinmez.
- Açık TMDB/IMDb, tür, sezon, bölüm uyuşmazlığı elenir. Kimlik döndürmeyen sağlayıcıya doğru tür ve kimlikle yapılan çağrı bir sözleşme kanıtıdır, bağımsız içerik doğrulaması değildir.
- Anime ipucu veya güvenilir TMDB metadata tespiti halinde Fujitora, Lili, Beckman, Law, Vivi öne çıkar; geç metadata gelirse bekleyen sıra güncellenir. Diğerleri elenmez.
- Yerel işçi ölçümlerinde en az 5 tamamlanan örnek sonrası sınırlı öncelik uyarlaması uygulanır; işçi yeniden başlatılırsa istatistik sıfırlanır. Önbellek sürüm ve paket revizyonunu içerir.
- İzinli kaynaklarda ayrılabilen HLS parçaları birleştirilir; açık farklı kurgu kimlikleri uyumsuz kabul edilir. Medya dosyası veya segment içeriği sunucu tarafından indirilmez; ağ denetimi playlist metni/HEAD ile sınırlıdır. Native dosyadaki fiziksel ses/altyazı ayrıştırması ayrı yerel paketleme aracında yapılır.
- Sağlayıcı açıklamaları ayrı beyan envanterinde, doğrulanabilir HLS parçaları ayrı teknik envanterde tutulur. Dublaj beyanı / doğrulama / seçilen profil farkı raporlanır; manifest doğrulaması gerçek cihaz oynatımı anlamına gelmez.
- Aynı altyazı URL'si ve eşdeğer istek başlıkları tekilleştirilir. Farklı URL'lerin içerik eşitliği ve harici/yerleşik çift gösterimi henüz kesin olarak doğrulanamaz.
- Önceki sürüme geri dönmek için 83423d4ab0c3eca185910684a3ced608ad9cd409 kaydı korunur. Pinned İzlelan 1.14.678 paketi güncel CDN manifestinin canlı doğrulamasının yerine geçmez.

## Kabul testleri

Yerel otomatik testler: 51 başarılı, 1 Render paketleme testi yerelde atlandı. Sentetik FFmpeg testinde 720/1080/2160 video, İngilizce ve Türkçe ses, iki Türkçe altyazı alternatifi üretildi; beş medya varyantı decode edildi. Cihazda gerçek içerik testi ve toplam ağ gecikmesi ölçülmeden gerçek performans veya eksiksiz kaynak iddiası yapılamaz. Signal One ve benzer örnekler için test sonrasında job kimliğiyle provider-timing / scan-poll kayıtları karşılaştırılmalıdır.



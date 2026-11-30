# SRE Agent ve SRE Platformu — İnceleme, Düzeltme ve Ürün İçi Öğrenme

## Görev ve çalışma biçimi

SRE Agent’ı ve platformu tek ürün olarak incele. Ayar çakışmalarını, işlevsel hataları, frontend ile backend arasındaki kopuklukları ve arayüz tutarsızlıklarını tespit et, kodda düzelt ve normal kullanıcı giriş noktalarından doğrula. Kullanıcılar platformu kullanırken bir AI agent’ın girdiden kanıta ve sonuca nasıl ulaştığını kendi çalıştırmaları üzerinden öğrenebilsin.

Repo talimatlarını, dokümantasyonu, mevcut testleri ve çalışma ağacını incele. Frontend, API, agent runtime, scheduler, kalıcı kayıt ve entegrasyon giriş noktalarını belirle. Aşağıdaki özelliklerin hangilerinin mevcut olduğunu koddan doğrula. Bir eksikliği değerlendirirken hangi mevcut kullanıcı akışını veya belgelenmiş davranışı etkilediğini göster. Doğrulanabilir bulguları düzeltmeye aynı oturumda başla ve bağımsız işleri tamamla.

Kullanıcının çalışma ağacındaki değişikliklerini koru. Canlı deploy, gerçek operasyonel aksiyon ve yıkıcı veri işlemleri gerçekleştirme. Yazma yetkili entegrasyonları ve chaos akışlarını izole yerel ortam, fixture veya mock üzerinden doğrula. Secret, token ve hassas verileri kullanıcı arayüzü, export, log ve dış trace yüzeylerindeki mevcut erişim ve maskeleme kurallarına göre koru.

## 1. Ayar çakışmaları ve efektif konfigürasyon

Her önemli ayarı şu zincir boyunca takip et.

UI formu → API → doğrulama → kalıcı kayıt → konfigürasyon çözümleme → runtime → run kaydı ve UI

- Agent ve sürüm, model/provider, MCP connector, timeout, retry, context, memory, middleware, guardrails ve scheduler ayarlarını incele. Global ayar, agent ayarı, çalıştırmaya özel seçm, environment değişkeni ve kod varsayılanı varsa geçerli önceliği manuel ve zamanlanmış akışlar için ayrı ayrı çıkar.
- Kaydedilen değeri, UI’da görünen değeri ve runtime’da kullanılan değeri karşılaştır. Kaydetme, sayfa yenileme, süreç yeniden başlatma ve yeni run sonrasındaki davranışı doğrula.
- Açıkça verilen false ve 0 değerlerini, boş veya eksik alanları ve varsayılana dönme davranışını kontrol et. Eski ayar kayıtlarını, cache’i, scheduler’ın ayarı tekrar okumasını ve bir değişikliğin aktif veya yeni run üzerindeki etkisini incele.
- Aynı ayar birden fazla ekrandan düzenleniyorsa doğrulama, kalıcı kayıt ve çözümleme davranışının tutarlı olmasını sağla. Belgelenmiş önceliği uygula. Çelişkide çağrı noktalarından ve kullanıcı akışından en küçükuyumlu düzeltmeyi çıkar ve kararını raporla.
- Örnek testte global model A, agent modeli B ve manuel seçim C olsun. Manuel ve zamanlanmış run’ın kullandığı değerleri gerçek resolver çıktısı, run kaydı, trace veya test spy üzerinden doğrula. Agent, model ve connector için geçerli değeri, seçim kaynağını ve varsa fallback’i eldeki veriye dayanarak göster.

## 2. Agent ve platform akışları

- **Çalıştırma ve yönlendirme.** Manuel soru-cevap ve scheduler akışlarında doğru agent’ın, yayımlanmış sürümün, modelin ve connector’ın seçildiğini doğrula. Devre dışı veya erişilemeyen seçimlerin sonucunu kullanıcıya açık göster.
- **Agent Builder.** Varsa oluşturma, düzenleme, kaydetme, yayımlama, import ve export işlemlerini dene. Import şema doğrulamasını ve eksik referans mesajlarını kontrol et. Export’un secret içermediğini ve özel agent değişikliklerinin gömülü agent’ın giriş noktalarını bozmadığını doğrula.
- **Agent runtime.** LLM/MCP hatası, timeout, retry, boş veri ve geçersiz structured output durumlarında run statüsü, kullanıcı mesajı ve logları karşılaştır.
- **SRE analizi.** Dynatrace/MCP verisinden baseline ve olay penceresine, kanıta, RCA’ya ve risk skoruna kadar veri akışını izle. Veri eksikliğinin sıfır veya sağlıklı durum olarak gösterilmesini ve kanıtsız nedensellik iddialarını düzelt. Deterministik skor hesaplaması varsa kayıt, UI ve raporun aynı hesaplamayı yansıttığını doğrula.
- **Gözlemlenebilirlik.** Run, graph node, LLM çağrısı, MCP çağrısı ve guardrail olaylarını ortak run kimliği üzerinden ilişkilendir. Node öncesi/sonrası state, JSON diff ve tekrar denemeleri varsa doğrula. Erişim ve maskeleme kurallarını özet, JSON ve trace görünümlerine uygula.
- **Kayıt ve scheduler.** Durum geçişlerini, eşzamanlı güncellemeleri, yinelenen tetiklemeleri ve yarıda başarısız olan işlemleri incele. Retry nedeniyle çoğalan kayıtları veya run’ları düzelt.

## 3. Arayüz bütünlüğü ve kullanıcı dostu metinler

Bir kullanıcı gibi platformda gezin. Ajan seç, çalıştır, sonucu bul, kanıtı aç ve ilgili MCP çağrısına git. Sonra ayarı değiştir, sayfayı yenile ve sonraki çalıştırmanın kullandığı değeri bul.

- Menü gruplarını, benzer sayfa adlarını ve ekranlar arası bağlantıları gözden geçir. Kullanıcının ilgili run, kanıt ve teknik ayrıntı arasında kolayca ilerlemesini sağla.
- Tablo, filtre, form, modal, detay paneli, rozet ve bildirimlerde mevcut ortak bileşenleri ve tasarım token’larını kullan. Run durumu, risk seviyesi, tarih, saat, süre, birim ve sayı biçimlerini tutarlı göster.
- Yükleniyor, başarı, hata, kaydedilmemiş değişiklik ve boş durumları gerçek sonuçlara bağla. “Henüz çalıştırma yok”, “Filtreye uygun sonuç yok” ve “Bu çalıştırmada node state’i kaydedilmedi” ifadeleri ayrı durumları anlatır.
- Başlıkları, alan etiketlerini, yardımcı metinleri ve butonları mevcut dil/çeviri altyapısıyla düzenle. “Kanıtı aç”, “Ayarları kaydet” ve “Ajan sürümünü yayımla” gibi eylemi anlatan metinler kullan.
- Teknik kavramı ilk karşılaşıldığı yerde kısa açıkla. Örnek metin “Bağlam (context) — Modelin bu isteği yanıtlarken gördüğü bilgiler.” Aynı kavramı ekranlar arasında aynı terimle anlat. Ayar açıklamalarına etkili olduğu çalışma türünü ve yürürlüğe giriş zamanını doğrulanabildiği ölçüde yaz.
- Hata mesajında olayı, sonuca etkisini ve yapılabilecek işlemi göster. Örnek metin “Dynatrace sorgusu zaman aşımına uğradı. Bu çalıştırmada kilit metrikleri alınamadı.” İlgili kayda “MCP çağrısını aç” eylemiyle ulaşılabilsin. Teknik ayrıntıyı açılabilir alanda göster.
- Sade bir operasyon konsolu görünümü için yinelenen açıklamaları ve gereksiz rozetleri kaldır. Dar ekranı, klavye kullanımını, görünür odağı ve uzun JSON/log alanlarının taşmasını çalışan arayüzde kontrol et.

## 4. Platform içinde AI Agent öğrenimi

Öğrenme deneyimini soru ekranı, run detayları, Agent Builder ve ilgili yönetim ekranlarına yerleştir. İlk kez kullanan biri sade özetten ilerleyebilsin. Deneyimli kullanıcı aynı yerden state, tool çağrısı ve efektif ayar ayrıntılarını açabilsin.

### Bir çalıştırmayı adım adım göster

Run detayında kısa bir özet ve gerçek çalışma olaylarından üretilen bir zaman çizelgesi göster. İlgili veriler bulunduğunda her adım şu soruları yanıtlasın.

1. Ajan bu adımda ne yaptı?
2. Hangi girdiyi kullandı?
3. Hangi çıktı, state değişikliği veya hata oluştu?
4. Kullanıcı bu çalıştırmadaki ilgili çağrıya veya kanıta nereden ulaşabilir?

Örneğin “PostgreSQL kilit metriklerini aldı” özetinden tool adına, çağrı zamanına, sorgunun ölçüm aralığına, sonuca ve sonraki node’a aktarılan veriye gidilebilsin. Node tekrar çalıştıysa denemeleri ayırt et. State ayrıntısında önceki ve sonraki değeri ve değişen alanları göster. Akışı trace ve kayıtlı çalışma olaylarından üret. Seçim gerekçesi veya bir adımın verisi kaydedilmediyse durumu açıkça belirt.

Ölçülen bulgu, çalışma zamanı olayı ve agent yorumunu arayüzde ayrı etiketlerle göster. Örneğin “Kilit bekleme süresi arttı” bir ölçüm bulgusudur. “Bu artış gecikmeye katkıda bulunmuş olabilir” bir yorumdur. Belirsizliği ve eksik kanıtın sonuca etkisini görünür yap.

### Kavramları kullanıcının yaptığı işle ilişkilendir

| Ekran | Kullanıcının öğrenebileceği şey |
|---|---|
| Agent Builder | Model, tool, memory ve guardrail seçiminin agent davranışına etkisi |
| Run detayları | İsteğin geçtiği gerçek adımlar, state değişiklikleri ve toplanan kanıt |
| Context Inspector | Model çağrısına giren içerik ve varsa kırpılan bölüm |
| MCP çağrıları | Dış sistemden ne istendiği, ne döndüğü ve verinin nerede kullanıldığı |
| Memory | Hangi bilginin getirildiği ve modelin bağlamına girip girmediği |
| Middleware ve Guardrails | Hangi kontrolün nerede çalıştığı, kararı ve run üzerindeki etkisi |
| Ayarlar | Bu run’da hangi agent, model ve connector’ın kullanıldığı ve varsa seçimin kaynağı |

Mevcut ekranları ve ortak bileşenleri kullan. İlgili çalışma kaydına doğrudan bağlantı ver. Örneğin “Bu çalıştırmada neden bu model kullanıldı?” açıklamasını kaydedilmiş efektif model ve seçim kaynağıyla doldur. Bir kavramın etkisini eldeki veriyle doğrulayamıyorsan eksik olan kaydı belirt.

### İlk kullanım örneği

Soru ekranında “PostgreSQL kilit beklemeleri uygulama gecikmesiyle aynı anda arttı mı?” gibi bir örnek sun. Kullanıcı örnek sorudan run detayına, oradan MCP çağrısına, ölçüme ve rapordaki yoruma ilerleyebilsin. Mevcut demo veya fixture uygunsa kullan ve veri kaynağını görünür biçimde belirt. Gerçek run’lardaki veri eksikliğini arayüzde açıkça göster.

## 5. Öncelik, doğrulama ve teslim

1. İlk olarak ayar çözümlemesini, run yönlendirmesini ve veri doğruluğunu etkileyen sorunları ele al. Ardından soru → run → MCP → kanıt akışını, arayüz tutarlılığını ve kalan ekranların öğrenme deneyimini tamamla.
2. Önemli bulgu için yeniden üretim adımını, beklenen davranışı, gözlenen sonucu ve kök nedeni belirle. Düzeltmeyi ilgili katmanda yap ve normal giriş noktalarından doğrula.
3. API sözleşmelerini, eski kayıtları ve gömülü agent’ın mevcut çağrı yollarını gözet. Gerekli migration ve geçiş davranışlarını doğrula.
4. Repo’nun test, lint, type check ve build komutlarını çalıştır. Mevcut testlerin yakalamadığı doğrulanmış bir hata için regresyon testi ekle. Arayüz değişikliklerini mümkünse çalışan tarayıcıda kontrol et. Canlı erişim eksikse bağımsız işleri bitir ve mock ile doğrulanan davranışı belirt.
5. Son diff’i ve şu kabul ölçütlerini kontrol et.
   - İlk kez kullanan biri model seçimini ve tool çağrısını bulabiliyor ve rapordaki kanıta gidebiliyor.
   - Aynı run’ın soru, run detay ve MCP ekranlarındaki bilgileri tutarlı.
   - Ayar değişikliği sonrasında yeni run’ın efektif modeli görünüyor. Kayıt varsa seçimin kaynağı da görünüyor.
   - Başarısız çağrı ve eksik kanıt sonucu yanlış yorumlanmıyor.
   - Sade özetten teknik ayrıntıya geçiş, klavye ve dar ekranla çalışıyor.

### Tamamlama raporu

Düzeltilen sorunları, kullanıcıya etkilerini ve değişen dosyaları yaz. Ayar çakışmalarında önceki davranışı ve geçerli önceliği göster. Doğrulanan manuel ve zamanlanmış run’ları, bir önce/sonra arayüz metni örneğini ve test edilen öğrenme akışını ekle. Çalıştırılan komutları ve sonuçlarını belirt. Açık kalan sorunları, doğrulama engellerini ve uyumluluğu etkileyen kararları kayda geçir.

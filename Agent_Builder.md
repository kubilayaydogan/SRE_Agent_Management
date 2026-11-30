# SRE Platformuna Agent Builder ekle

Mevcut SRE Platformuma **Platform → Agent Builder** adında bir sayfa ekle. Kullanıcı bu sayfadan görsel olarak yeni agent oluşturabilsin, ayarlarını düzenleyebilsin, test edebilsin ve yayımlayabilsin. Mevcut gömülü SRE Agent çalışmaya devam etsin ve agent seçim listelerinde yer alsın.

## 1. Önce repository’yi incele, sonra uygulamaya geç

Mevcut frontend navigasyonunu, agent çalıştırma akışını, Soru-Cevap ekranını, scheduler’ı, LLM ve MCP bağlantılarını, memory ve guardrail yapılarını, run kayıtlarını, yetkilendirmeyi ve migration düzenini incele. Gömülü agent’ın soru-cevap ve zamanlanmış çalışma giriş noktalarını belirle.

Bulduklarına göre kısa bir uygulama planı çıkar ve aynı görev içinde kodu uygula. Repository’deki bileşenleri, servisleri, veri modellerini ve tasarım sistemini mümkün olduğunca yeniden kullan. Projede bulunmayan bir özelliği mevcut entegrasyon gibi varsayma.

## 2. Agent Builder ekranı

Agent listesinde ad, açıklama, durum, yayımlanmış sürüm, model, desteklenen çalışma modları ve son çalıştırma bilgisi görünsün. Oluştur, düzenle, kopyala, test et, yayımla ve arşivle işlemlerini ekle. Gömülü agent’ı sistem agent’ı olarak göster. Kullanıcı kopyasını oluşturabiliyorsa kopya, bağımsız bir özel agent olarak kaydedilsin.

Builder üç bölümden oluşsun:

- Sol panelde eklenebilir node’lar bulunsun.
- Ortada node’ların sürüklenip bağlanabildiği, yakınlaştırılabilen bir canvas olsun.
- Sağ panelde seçili node’un ve agent’ın ayarları düzenlensin.

İlk sürümde şu node türlerini mevcut altyapının desteklediği ölçüde bağla: Başlangıç, LLM, MCP Tool, Koşul ve Sonuç. Memory Retrieval ve Structured Output bileşenlerini mevcut servislerle çalıştırabiliyorsan canvas’a ekle. Kullanılamayan bileşenlerin durumunu arayüzde açıkça göster. Canvas yerleşimini kaydet ve düzenleme ekranı yeniden açıldığında geri yükle.

Görsel akışı runtime’ın gerçekten kullandığı bir workflow tanımına dönüştür. Kaydetme, test ve yayımlama işlemlerinde backend doğrulaması yap. Geçersiz bağlantıları, eksik node ayarlarını, erişilemeyen tool’ları ve desteklenmeyen döngüleri ilgili node üzerinde göster. Koşul node’unda tanımlı alan ve operatörlerle dallanmayı destekle.

## 3. Agent başına özelleştirilebilir ayarlar

Mevcut platform yetenekleriyle eşleştirerek aşağıdaki ayarları sun:

- **Kimlik ve çalışma modu:** ad, açıklama, soru-cevap ve/veya zamanlanmış çalışma.
- **Model:** mevcut bağlantılardan provider ve LLM seçimi. Model destekliyorsa temperature, maksimum çıktı token’ı ve timeout. Model yeteneklerine göre alanları doğrula.
- **Talimatlar:** sistem prompt’u, görev talimatları ve başlangıç değişkenleri.
- **MCP ve araçlar:** bağlantı seçimi, tool allowlist’i, desteklenen tool parametreleri ve çağrı timeout’u.
- **Memory ve context:** mevcut memory/RAG kaynağı, retrieval ayarları, konuşma geçmişi ve context bütçesi.
- **Policies:** mevcut middleware, guardrail ve onay politikalarından seçim. Platformun zorunlu politikaları özel agent’lara da uygulansın.
- **Girdi ve çıktı:** mevcut şema altyapısıyla input ve structured output tanımı. Soru-cevapta streaming, zamanlanmış çalışmada planın beklediği çıktı formatı desteklensin.
- **Çalıştırma limitleri:** toplam timeout, maksimum adım ve tool çağrısı. Runtime destekliyorsa token bütçesi ve retry politikası.

Varsayılan ayarlar agent seviyesinde tanımlansın. Bir LLM node’una ayrı model seçme desteği eklenirse node ayarı agent varsayılanını geçersiz kılsın ve çözülmüş model node üzerinde görülebilsin. Bağlantıları kimlikleriyle referansla. API anahtarlarını agent tanımına ve run kayıtlarına yazma.

## 4. Soru-cevap ve zamanlanmış çalışma yönlendirmesi

| Giriş noktası | Agent seçimi | Seçim boşsa |
|---|---|---|
| Soru-Cevap | Gönder düğmesinin yanında agent seçici. Yalnızca kullanıcının erişebildiği ve soru-cevap modunu destekleyen agent’ları göster. | Platformun soru-cevap varsayılanı. Bu ayar tanımlanmamışsa gömülü SRE Agent. |
| Zamanlanmış çalışma | Her schedule oluşturma ve düzenleme ekranında ayrı agent seçimi. Schedule ayarında agent kimliğini sakla. | Mevcut schedule’lar gömülü SRE Agent ile çalışmaya devam etsin. |

Her yeni çalıştırmanın başında seçilen agent’ı ve o anda aktif yayımlanmış sürümünü çöz. Run kaydına agent kimliğini, sürümünü, çalışma modunu ve kullanılan model bilgisini yaz. Devam eden run aynı konfigürasyonla tamamlansın. Bir run tekrar denenirken orijinal sürüm çözümünü koru.

Soru-Cevap ekranında agent değiştirildiğinde yeni bir konuşma başlat ve bunu kullanıcıya arayüzde göster. Böylece her agent kendi konuşma geçmişi ve checkpoint’leriyle çalışsın. Streaming çıktısı ve hata durumları mevcut sohbet arayüzünde gösterilsin.

Schedule tetiklendiğinde agent yayımlanmamışsa, arşivlenmişse, erişim kaldırılmışsa veya çalışma modunu desteklemiyorsa çalıştırmayı anlaşılır bir hata ile kaydet. Bu durumlarda başka bir agent’a otomatik geçiş yapma. Bir agent aktif schedule veya varsayılan seçim tarafından kullanılıyorsa arşivleme öncesi ilgili bağımlılıkları göster ve önce seçimlerin değiştirilmesini sağla.

## 5. Sürümleme, test ve gözlemleme

- Taslak değişiklikler test ekranında çalıştırılabilsin. Normal soru-cevap ve schedule çalışmaları aktif yayımlanmış sürümü kullansın.
- Yayınlama değiştirilemez bir sürüm oluştursun. Önceki yayımlanmış sürümler incelenebilsin ve tekrar aktif edilebilsin.
- Test ekranında örnek girdi, sonuç, süre, çalışan node’lar, varsa token kullanımı ve hata ayrıntısı görünsün. Tool çağrılarında mevcut yetki ve onay politikaları uygulansın.
- Agent çalıştırmalarını mevcut run ve trace ekranlarına bağla. Agent, sürüm ve çalışma moduna göre filtreleme ekle. Node bazında model seçiminde gerçekleşen provider/model bilgisini ilgili span’da göster.
- Agent düzenleme, yayımlama ve çalıştırma izinlerini mevcut yetki sistemiyle backend’de doğrula. Yayınlamayı ve varsayılan agent değişikliğini mevcut audit mekanizmasına kaydet.

## 6. Kabul kriterleri

1. Gömülü agent mevcut soru-cevap ve zamanlanmış çalışma akışlarında çalışıyor.
2. Canvas üzerinden oluşturulan özel agent kaydediliyor, test ediliyor, yayımlanıyor ve platformdan gerçekten çalıştırılıyor.
3. Farklı LLM’lere ayarlanmış iki agent seçildiğinde run veya trace kaydında kullanılan gerçek modeller görülüyor.
4. Soru-Cevap ekranından Agent A seçilirken aynı anda bir schedule Agent B’yi çalıştırabiliyor.
5. Taslakta prompt veya model değiştirmek canlı run’ları etkilemiyor. Yeni sürüm yayımlandığında sonraki run yeni sürümü, başlamış run kendi sürümünü kullanıyor.
6. Geçersiz workflow, yetkisiz tool ve aktif olmayan agent için kullanıcıya hatanın nedeni gösteriliyor.
7. Mevcut migration ve test komutlarını çalıştır. Yönlendirme, sürümleme ve gömülü agent uyumluluğu için regresyon testleri ekle.

Kapsam büyükse önce çalışan uçtan uca akışı kur: agent oluştur → model seç → workflow kaydet → test et → yayımla → Soru-Cevap ve schedule üzerinden çalıştır. Ardından desteklenen özelleştirmeleri mevcut servislerle bağla. Son yanıtta uygulanan akışları, değiştirilen dosyaları, migration’ları, test sonuçlarını ve tamamlanamayan kısımları belirt.


## 7. Agent İçe ve Dışa Aktarma

Agent Builder liste ekranına **Agent İçe Aktar**, her özel agent’ın işlem menüsüne **Dışa Aktar** ekle. Agent detayında taslağı veya seçilen yayımlanmış sürümü JSON olarak indirmeyi destekle. Sistem agent’ı için platform zaten bir düzenlenebilir kopya oluşturabiliyorsa kullanıcı bu kopyayı dışa aktarabilsin.

### Dışa aktarma

- Sürümlenebilir bir JSON paket şeması oluştur. `schema_version` paket formatının sürümünü, `agent_version` varsa dışa aktarılan agent sürümünü temsil etsin.
- Pakete agent adı ve açıklamasını, desteklenen çalışma modlarını, workflow node ve bağlantılarını, canvas yerleşimini, prompt’ları, model ve runtime ayarlarını, input/output şemalarını ve entegrasyon referanslarını ekle.
- LLM bağlantısı, MCP sunucusu, tool, RAG kaynağı, middleware ve guardrail gibi bağımlılıkları hedef ortamda eşleştirilebilecek referanslarla göster. Workflow içindeki yerel node kimliklerini koru.
- API anahtarları, token’lar, parolalar, konuşma geçmişi, checkpoint’ler, run kayıtları, RAG içerikleri ve scheduler kayıtları paket dışında kalsın. Dışa aktarılacak alanları açık bir şemayla sınırla. Prompt veya node parametresi gibi serbest metin alanlarında hassas bilgi tespit edilirse alanı kullanıcıya göster ve düzeltilene kadar export’u engelle.
- Dışa aktarma yetkisini backend’de doğrula ve işlemi mevcut audit mekanizmasına kaydet.

### İçe aktarma

1. Kullanıcı JSON dosyasını seçtiğinde backend dosya boyutunu, JSON şemasını, paket sürümünü ve workflow bütünlüğünü doğrulasın. Doğrulama sırasında workflow veya tool çağrısı çalıştırılmasın.
2. Önizlemede agent adı, dışa aktarılan sürüm, çalışma modları, node sayısı ve eşleştirilmesi gereken bağımlılıklar görünsün.
3. Kullanıcı eksik veya farklı bağımlılıkları hedef ortamda erişebildiği bağlantılarla eşleştirebilsin. LLM eşleştirmesinde modelin mevcut ayarları desteklediğini, MCP eşleştirmesinde tool adının ve input şemasının uyumlu olduğunu doğrula. Hedef ortamın zorunlu guardrail ve yetki kuralları geçerli olsun.
4. **Yeni agent olarak içe aktar** varsayılan seçenek olsun. Aynı isimde agent varsa kullanıcı yeni bir ad seçebilsin. Mevcut bir özel agent’a aktarım açıkça seçildiğinde yapılandırmayı yeni taslak revizyonu olarak kaydet.
5. Eşleştirmesi eksik bir paket taslak olarak kaydedilebilsin. Eksik bağımlılıklar ilgili node veya ayar üzerinde gösterilsin. Test veya yayına alma sırasında gerekli bağımlılıklar yeniden doğrulansın.

İçe aktarılan agent, kullanıcı Agent Builder’da yayımlayana kadar taslak durumunda kalsın. Canlıya geçiş mevcut yayımlama akışından yapılsın. Soru-Cevap varsayılanı ve schedule seçimleri mevcut ekranlarından yönetilsin. Gömülü sistem agent’ını import hedefi olarak sunma.

### Kabul kriterleri

- Bir agent dışa aktarılıp başka bir kuruluma alındığında canvas yerleşimi ve workflow korunuyor. LLM ve MCP bağlantıları hedef ortamdaki kaynaklarla eşleştirilebiliyor.
- Farklı model veya uyumsuz tool şeması seçildiğinde ilgili alanda anlaşılır hata gösteriliyor.
- Mevcut agent’a import yapıldığında yeni bir taslak oluşuyor. Soru-Cevap ve schedule, yeni taslak yayımlanana kadar mevcut yayımlanmış sürümü çalıştırıyor.
- Hatalı JSON, desteklenmeyen paket sürümü ve geçersiz workflow için import reddediliyor ve kısmi kayıt oluşmuyor.
- Export paketinde kimlik bilgileri, geçmiş çalıştırma verileri ve zamanlanmış görev kayıtları bulunmuyor.
- Yetkisiz kullanıcılar import, export veya bağımlılık eşleştirme işlemi yapamıyor.
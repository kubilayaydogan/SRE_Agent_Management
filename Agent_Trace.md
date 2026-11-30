# SRE Platform — Agent Trace sayfasını uygula

SRE Platformunun sol navigasyonunda **Platform → Agent Trace** adında bir sayfa oluştur. Bu sayfadan bir agent çalıştırmasını seçip gerçek yürütme sırasıyla hangi node’un çalıştığını, hangi verinin LLM’e gittiğini, hangi yanıtın geldiğini, Pydantic’in bu yanıtı nasıl işlediğini ve LangGraph state’inin nasıl değiştiğini incelemek istiyorum.

Repository’yi incele ve özelliği mevcut mimariyle uçtan uca uygula. Önce graph’ın gerçek giriş noktalarını, model çağrılarını, Pydantic parse/validation noktalarını, LangGraph stream tüketimini, run kayıtlarını ve varsa Agent Logging, LLM Monitoring, MCP Logging ve LangSmith entegrasyonlarını bul. Repository’deki gerçek dosya ve fonksiyon adlarını kullan. Mevcut run kimliklerini, event altyapısını, yetkilendirmeyi ve arayüz bileşenlerini uygun yerlerde yeniden kullan.

## 1. Yakalanacak veriler

### LLM çağrısı

Her çağrıyı ait olduğu run, node, çağrı kimliği ve deneme numarasıyla ilişkilendir.

- **LLM Request** sekmesinde sağlayıcıya giden, maskelenmiş JSON payload’ı göster. Mesajları rolleriyle birlikte, model adını, çağrıda kullanılan parametreleri ve varsa tool veya structured output şemasını inceleyebileyim.
- **LLM Response** sekmesinde sağlayıcının döndürdüğü ve uygulamanın erişebildiği ham yanıtı göster. Varsa içerik, tool çağrıları, bitiş nedeni, token kullanımı, süre ve çağrı hatası görünsün.
- Framework callback’i yalnızca normalize edilmiş mesajı veya model nesnesini veriyorsa bunu arayüzde **Framework payload** olarak etiketle. Erişim varsa sağlayıcı request/response JSON’unu ilgili adaptör sınırında yakala ve **Provider payload** olarak etiketle. Yakalanamayan veri için “Kaydedilemedi” göster.
- Streaming kullanılan çağrılarda erişilebilen chunk’ları sıralarıyla açılabilir bir bölümde göster. Birleştirilmiş yanıtı ana görünümde sun. Kayıt boyutu sınırına takılırsa bunu arayüzde belirt.

### Pydantic doğrulama

Repository’de kullanılan Pydantic modellerinin gerçek parse ve validation noktalarını izle. Özellikle structured output akışında şu görünümleri ekle.

- **Parser Input** — Parser veya doğrulayıcıya gerçekten verilen veri. Girdi ham metinse metin olarak da incelenebilsin.
- **Validated Output** — Başarılı doğrulamada modelin JSON’a serileştirilmiş hali ve Pydantic model adı.
- **Validation Error** — Başarısız doğrulamada hata türü, alan yolu, maskelenmiş hata mesajı ve varsa sonraki retry ile bağlantı.
- İç içe model hatalarında alan yolunu koru. Doğrulama girdisi ve model çıktısı birlikte yakalanmışsa iki JSON’u yan yana karşılaştırabilmeliyim. Sağlayıcının structured output entegrasyonu parser girdisini erişilebilir kılmıyorsa bunu açıkça göster.

### LangGraph node, state ve stream

Her node çalıştırmasını ayrı kayıt olarak göster. Aynı node tekrar çalıştığında her çalıştırmanın kendi attempt bilgisi ve olayları olsun.

| Görünüm | Gösterilecek veri |
| --- | --- |
| State In | Node fonksiyonunun aldığı state’in maskelenmiş görünümü |
| Node Update | Node’un döndürdüğü state patch’i veya gerçek dönüş değeri |
| State Out | Graph reducer’ları uyguladıktan sonra gözlemlenebilen state ve ait olduğu graph adımı |
| State Diff | Karşılaştırılabilir önceki ve sonraki state’ten eklenen, değişen ve silinen alanlar |
| Stream Events | Uygulamanın gerçekten tükettiği LangGraph stream olayları, stream modu ve varsa namespace bilgisiyle |
| Transition | Gözlemlenebilen kaynak node, hedef node ve varsa routing kararı |

`State In`, `Node Update` ve `State Out` ayrı veri türleri olarak kaydedilsin. Node’un dönüş değerinden reducer sonrası state üretme. Paralel node’lar aynı graph adımında çalışıyorsa bunları aynı adım altında grupla. Birleşik state’i graph adımı seviyesinde göster ve patch’leri ilgili node’lara bağla. Stream olayı veya checkpoint üzerinden doğrulanamayan geçişleri “Gözlemlenemedi” olarak göster. Agent davranışını ve mevcut stream tüketicilerinin beklediği veri biçimini koru.

## 2. Sayfa deneyimi

- **Run listesi** — Run ID, tetikleme türü, başlangıç zamanı, durum ve süre. Platformda mevcutsa `thread_id` ve LangSmith trace bağlantısını detayda göster.
- **Run detayı** — Backend’deki olay sırasına göre zaman çizelgesi. Node, LLM, Pydantic, stream ve hata olayları filtrelenebilsin. Her satırda olay adı, süre veya zaman, durum ve hangi node’a ait olduğu görülsün.
- **Olay detayı** — Yalnızca seçili olayda veri bulunan sekmeleri göster. JSON ağacı açılıp kapanabilsin. Ham JSON görünümü, JSON içinde arama, maskelenmiş JSON’u kopyalama ve state diff desteği ekle.
- **Canlı takip** — Çalışan run’larda yeni olayları mevcut canlı yayın mekanizmasıyla getir. Bağlantı yenilenince aynı olay iki kez görünmesin. Tamamlanan run tarayıcı yenilendikten sonra da açılabilsin.
- **Eksik kayıtlar** — Eski run’larda olay kaydı yoksa “Bu çalıştırma için trace verisi kaydedilmemiş” göster. Kısmi kayıt, başarısız kayıt ve kırpılmış veriyi arayüzde ayırt et.

## 3. Backend ve kayıt kuralları

Her olayı `event_id`, `run_id`, run içi `sequence`, `timestamp`, `event_type`, node çalıştırma kimliği, gerekiyorsa `attempt` ve ilişkili çağrı kimliği ile kaydet. Paralel event üretiminde de olay sırası kararlı olsun. Mevcut kalıcı kayıt altyapısını kullan. Gerekli şema değişikliklerini repository’nin migration düzeniyle ekle.

Model request/response, state, stream, parser girdisi ve exception içeriğini **ölçüm verisi kalıcı depoya, canlı yayına, uygulama loguna veya kopyalanabilir UI yanıtına ulaşmadan önce** backend’de maskele. Mevcut redaction kurallarını kullan ve bu alanlara uygulanmadıkları yerleri tamamla. Bu maskeleme yalnızca trace kopyasına uygulansın, modelin gerçek girdisini veya agent state’ini değiştirmesin.

Run listesini ve olay detaylarını mevcut yetki sınırlarıyla sun. Büyük payload’lar için boyut sınırı ve kırpılma işareti ekle. Trace kaydındaki hata agent run’ını durdurmasın. Gözlem kaybını mevcut uygulama logunda payload içermeden izlenebilir kıl.

## 4. Kabul kriterleri

1. Platform menüsünden Agent Trace’e gidip kayıtlı bir run açabiliyorum.
2. LLM kullanan bir node’da istek, yanıt, parser girdisi ve doğrulanmış çıktıyı ilgili çağrı altında eşleştirebiliyorum.
3. Aynı node’da `State In`, `Node Update`, gözlemlenebilen `State Out` ve diff ayrı ayrı incelenebiliyor.
4. Gerçek stream event’leri ve tekrar çalışan node’lar doğru sırayla görünüyor. Varsa paralel çalışmada her node’un patch’i ayrı ve birleşik state graph adımı altında görünüyor.
5. Pydantic validation hatasında hatalı alanı ve varsa takip eden retry’ı görebiliyorum.
6. Maskelenmesi gereken örnek değerler depolanan trace’te, API yanıtında, canlı olayda ve kopyalanan JSON’da görünmüyor.
7. Sayfayı yenileyince tamamlanmış trace tekrar açılıyor. Eski kayıtsız run ve agent hatası için arayüz doğru durumu gösteriyor.

İlgili testleri ve frontend build’ini çalıştır. Gerçek sağlayıcıya erişimin yoksa repository’deki fixture veya mock ile akışı doğrula. Sonuçta hangi verileri hangi katmandan yakaladığını, nasıl doğruladığını ve erişilemeyen alanları belirt.

## Node öncesi ve sonrası state karşılaştırması

Agent Trace zaman çizelgesinde her node çalıştırmasına tıklandığında varsayılan
görünüm, yan yana iki açılabilir JSON paneli olsun:

- Before — Node fonksiyonu çağrılmadan hemen önce aldığı state.
- After — Node'un döndürdüğü güncelleme graph tarafından uygulanıp varsa
  reducer'lar çalıştıktan sonra gözlemlenen state.

Her iki panel de maskelenmiş state snapshot'ını göstersin. Ayrı bir Node Update
sekmesinde node'un doğrudan döndürdüğü patch'i göster. Diff görünümünde Before
ve After arasındaki eklenen, silinen ve değişen alanları JSON path, eski değer
ve yeni değerle göster.

Sıralı node geçişlerinde kaynak node'un After ve hedef node'un Before
snapshot'larına aynı geçişten erişebileyim. Tekrarlanan node'ların her
çalıştırması kendi Before ve After kayıtlarıyla açılsın.

Paralel node'larda her node'un Before ve Node Update verisini kendi detayında
göster. Reducer sonrası ortak After snapshot'ını graph adımına bağla ve
“Bu adımın birleşik state’i” olarak etiketle. Snapshot yakalanamadıysa
“Kaydedilemedi” göster.

Kabul testi — `collect → analyze` akışında iki node'un da Before, Node Update,
After ve Diff görünümlerini aç. Gerçek state'ten bir alan seçerek `collect`
sonrası değerini, `analyze` girişindeki değerini ve `analyze` sonrasında
değişip değişmediğini arayüzde doğrula.
# SREAirlab Agent — LangSmith Tracing

SREAirlab Agent’ın LangSmith trace’lerini production debugging için iyileştir.
Önce mevcut kodu ve bağımlılık sürümlerini incele, sonra değişiklikleri uygula
ve doğrula. Kullandığın LangSmith ve LangGraph API’lerini repoda kurulu
sürümlere göre belirle.

## 1. Mevcut akışı incele

- `agent.py`, `llm.py`, `mcp_gateway.py`, `scoring.py` ve ilgili API,
  scheduler, worker, CLI giriş noktalarını incele.
- Mevcut LangSmith yapılandırmasını, callback’leri, otomatik trace’leri
  ve manuel instrumentation’ı tespit et.
- Kullanıcının başlattığı analiz ile zamanlanmış analizi karşılaştır.
  Her iki akışın nerede birleştiğini ve trace ağacının nerede farklılaştığını
  belirle.
- Var olan trace’leri yeniden kullan. Aynı graph, node veya model
  çağrısının iki kez görünmesini engelle.

## 2. Trace ağacını anlaşılır hale getir

Her çalıştırma girişimini tek bir kök trace altında izle. Giriş noktaları
ortak bir Agent fonksiyonunu çağırıyorsa instrumentation’ı bu ortak akışta
konumlandır. Özel `StateGraph` yapısını koru.

Mevcut akışta bulunan adımları trace’te okunabilir ve sabit isimlerle göster:

- `plan`: Seçilen analysis ve baseline zaman aralıkları. Aralığın
  kullanıcı girdisinden, scheduler’dan veya varsayılan ayardan geldiğini göster.
- `collect`: MCP üzerinden hangi sinyallerin istendiği ve kaç isteğin
  başarılı, boş, hatalı veya timeout olduğu.
- `analyze`: Kullanılan kanıt kimlikleri, veri kalitesi, mevcut risk skoru
  ve kod zaten üretiyorsa skor bileşenlerinin güvenli özeti.
- `extra_evidence`: Ek kanıt toplama kararı, nedeni ve iterasyon numarası.
- `explain`: Model çağrısı, model adı, süre, sonuç ve sağlayıcı döndürüyorsa
  token kullanımı. Varsa structured output validation sonucunu göster.
- `finalize`: Rapor kimliği, nihai durum ve raporun kısmi kalma nedeni.

Otomatik trace’ler bu adımları zaten gösteriyorsa onları zenginleştir.
MCP veya skorlama gibi trace’te görünmeyen önemli işlemlere gerekli
instrumentation’ı ekle. Basit yardımcı fonksiyonlar için span üretme.

## 3. MCP çağrılarını ve Agent çalışmasını ilişkilendir

- Kök trace metadata’sına platform `run_id`, mevcutsa `thread_id`,
  `mode`, `trigger` ve ortam bilgisini ekle.
- Platform `run_id` ve LangSmith `trace_id` değerlerini ayrı alanlarda
  sakla. Checkpoint sonrası devam eden girişimi aynı platform `run_id`
  ile ilişkilendir. Yeni trace oluşuyorsa önceki trace eşleşmesini koru.
- `collect` veya `extra_evidence` altında her mantıksal MCP çağrısı için
  connector, tool adı, sorgu anahtarı, zaman aralığı, `mcp_call_id`,
  süre, sonuç ve varsa kayıt sayısı ile `evidence_id` göster.
- Retry varsa aynı MCP çağrısına bağla. Paralel çağrıların doğru node
  ve doğru kök trace altında kaldığını doğrula.
- MCP sonucunda başarı, başarılı boş sonuç, timeout, yetki hatası ve
  tool hatasını ayır. Agent fallback ile devam ederse MCP hatasını
  ve run’ın nihai durumunu ayrı alanlarda göster.
- SREAirlab’de MCP Çağrıları ekranı varsa mevcut çağrı kaydındaki
  `mcp_call_id` değerini kullan. Yetkili kullanıcı için mevcut run veya
  çağrı detayından ilgili LangSmith trace’ine geçiş ekle.

## 4. LangSmith’e gönderilen veriyi kontrol et

- Güvenli varsayılan olarak yalnızca izinli metadata ve özetleri gönder.
- Ham Agent state’i, kullanıcı sorusu, prompt ve model çıktısı, ham DQL,
  MCP payload’ları, Dynatrace log kayıtları, token’lar ve credential’lar
  iz verisine dahil edilmesin.
- Bu kontrolü otomatik nested trace’lerin input/output alanlarına,
  callback’lere ve exception detaylarına da uygula. Sadece eklediğin
  metadata’yı maskelemek yeterli değil.
- Tracing kapalıyken veya LangSmith’e erişilemediğinde Agent mevcut
  analiz, skorlama, checkpoint ve rapor akışını sürdürebilsin.
- Test ve production ortamları mevcut yapılandırmaya uygun şekilde
  farklı LangSmith projelerine yönlendirilebilsin.

## 5. Doğrula ve teslim et

Şu senaryoları mevcut test/fixture altyapısıyla doğrula:

1. Manuel analiz ve scheduler çalışması tek bir kök trace altında
   doğru trigger bilgisiyle görünüyor.
2. Paralel MCP çağrıları doğru run’a bağlanıyor. Retry denemeleri aynı
   `mcp_call_id` altında ve sonuçları ayırt edilebilir.
3. MCP timeout oluştuğunda hatalı çağrı görülebiliyor. Agent kısmi rapor
   üretirse trace’te bu durum ayrıca anlaşılıyor.
4. Checkpoint sonrası devam eden çalışmanın trace’i aynı platform
   `run_id` ile bulunabiliyor.
5. Sentetik gizli değerler nested span, input/output veya hata detayları
   üzerinden LangSmith payload’ına sızmıyor.
6. Tracing kapalıyken ve dış servis erişilemezken Agent çıktısı korunuyor.

Sonunda değişen dosyaları, gerekli yapılandırmayı, manuel ve zamanlanmış
çalışmalar için örnek trace ağaçlarını ve doğrulama sonuçlarını paylaş.
Gerçek LangSmith ortamına erişim yoksa fixture ile doğruladığın noktaları
ve LangSmith arayüzünde doğrulanması gerekenleri açıkça belirt.
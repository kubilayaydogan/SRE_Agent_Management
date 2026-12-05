# Açıklamalı Ekran Görüntüleri

Bu sayfadaki görseller çalışan platformdan alınmış gerçek ekran görüntüleridir. Her görsel için ekranın adı, amacı,
nasıl erişileceği ve görünen temel işlevler verilir. Ekranların kullanımı: [Kullanıcı Kılavuzu](USER_GUIDE.md).

[← Dokümantasyon merkezine dön](../README.md)

## Görseller hakkında

| | |
|---|---|
| **Kaynak** | Laboratuvar ortamında çalışan platform (koyu tema, 1523×784 piksel) |
| **Alındığı tarih** | 27 Kasım 2026 |
| **Veri** | Yalnız laboratuvarın sentetik havayolu verisi ve Chaos Controller deneylerinin telemetrisi. Üretim ya da müşteri verisi yoktur. |
| **Kullanıcı** | Genel "Yönetici" hesabı |
| **Gizlilik** | Görsellerde adres çubuğu, token, API key ya da parola yoktur. Secret'lar arayüzde yalnız referans adıyla görünür. |
| **Konum** | [`docs/assets/screenshots/`](assets/screenshots/) |

Görsellerdeki sayılar ve kayıtlar alındıkları ana aittir; kendi kurulumunuzda farklı olacaktır. Listelerde görülen
bazı kayıt adları laboratuvar denemelerinden kalma test verisidir.

> **Görsellerdeki adlar eski olabilir.** Görseller alındıktan sonra menü yeniden düzenlendi: "AI Investigation" →
> **AI Danışma**, "Investigation geçmişi" → **İncelemeler**, "Platform" grubu → **Gözlem** ve **Yapılandırma**.
> Aşağıdaki "Erişim" satırları güncel menü adlarını kullanır. Sonradan eklenen ekranların görseli henüz yok
> ([liste](#eksik-ekran-görüntüleri)).

## İçindekiler

- [Genel bakış ve operasyon](#genel-bakış-ve-operasyon)
- [Analiz ve inceleme ekranları](#analiz-ve-inceleme-ekranları)
- [Agent Builder](#agent-builder)
- [Agent harness ekranları](#agent-harness-ekranları)
- [Guardrails](#guardrails)
- [Settings](#settings)
- [Eksik ekran görüntüleri](#eksik-ekran-görüntüleri)

## Genel bakış ve operasyon

### Overview

![Overview: Sistemin anlık durumunu tek ekranda gösterir](assets/screenshots/overview-dashboard.jpg)

| | |
|---|---|
| **Amaç** | Sistemin anlık durumunu tek ekranda gösterir. |
| **Erişim** | Menü › Overview |
| **Temel işlevler** | Özet kartları (risk score, aktif incident, error rate, P95 latency, throughput), risk score trendi, aktif incident'lar, servis sağlığı tablosu. |
| **Dosya** | `assets/screenshots/overview-dashboard.jpg` |

### Incident'lar

![Incident'lar: Olay takibi](assets/screenshots/incidents.jpg)

| | |
|---|---|
| **Amaç** | Olay takibi. |
| **Erişim** | Menü › Operasyon › Incident'lar |
| **Temel işlevler** | Incident listesi, durum, önem, kaynak. |
| **Dosya** | `assets/screenshots/incidents.jpg` |

### Onaylar

![Onaylar: Salt okunur olmayan aksiyonlar için onay talepleri](assets/screenshots/approvals.jpg)

| | |
|---|---|
| **Amaç** | Salt okunur olmayan aksiyonlar için onay talepleri. |
| **Erişim** | Menü › Operasyon › Onaylar |
| **Temel işlevler** | Talep listesi, durum, karar verme. |
| **Dosya** | `assets/screenshots/approvals.jpg` |

### Bilgi bankası

![Bilgi bankası: Bilinen sorunlar ve runbook'lar](assets/screenshots/knowledge-base.jpg)

| | |
|---|---|
| **Amaç** | Bilinen sorunlar ve runbook'lar. |
| **Erişim** | Menü › Bilgi › Bilgi bankası |
| **Temel işlevler** | Bilinen sorun ve runbook listeleri, arama, yeni kayıt. |
| **Dosya** | `assets/screenshots/knowledge-base.jpg` |

## Analiz ve inceleme ekranları

### AI Danışma: yeni danışma

![AI Danışma: yeni danışma: Agent'a doğal dille soru sorulan ekran](assets/screenshots/ai-investigation-new.jpg)

| | |
|---|---|
| **Amaç** | Agent'a doğal dille soru sorulan ekran. |
| **Erişim** | Menü › İnceleme › AI Danışma › Yeni danışma |
| **Temel işlevler** | Danışma listesi ve arama, örnek sorular, servis, zaman ve baseline seçimi, agent seçimi, soru alanı, kullanılan model bilgisi. |
| **Dosya** | `assets/screenshots/ai-investigation-new.jpg` |

### AI Danışma: yanıt

![AI Danışma: yanıt: Agent yanıtını ve altındaki inceleme kartını gösterir](assets/screenshots/ai-investigation-conversation.jpg)

| | |
|---|---|
| **Amaç** | Agent yanıtını ve altındaki inceleme kartını gösterir. |
| **Erişim** | AI Danışma'da bir danışma açın |
| **Temel işlevler** | Yanıt metni, inceleme kartı (mechanism, risk score, data coverage, pencere), RCA üret, feedback, takip soruları, adım / evidence / MCP / Agent Trace bağlantıları. Güncel sürümde yanıtın altında ayrıca "yanıtın ayak izi" şeridi bulunur. |
| **Dosya** | `assets/screenshots/ai-investigation-conversation.jpg` |

### İncelemeler

![İncelemeler: Tüm analizlerin listesi](assets/screenshots/investigation-history.jpg)

| | |
|---|---|
| **Amaç** | Tüm analizlerin listesi. |
| **Erişim** | Menü › İnceleme › İncelemeler |
| **Temel işlevler** | İnceleme listesi, durum, kaynak, risk score, süzgeçler. |
| **Dosya** | `assets/screenshots/investigation-history.jpg` |

### İnceleme ayrıntısı

![İnceleme ayrıntısı: Tek bir analizin tam sonucu](assets/screenshots/investigation-detail.jpg)

| | |
|---|---|
| **Amaç** | Tek bir analizin tam sonucu. |
| **Erişim** | İncelemeler listesinde bir satıra tıklayın |
| **Temel işlevler** | Executive Summary, Root Cause hipotezi, lock chain, sekmeler (Analiz, Evidence, Tool executions, Benzer olaylar, RCA raporları), sağ panelde risk score, güven, data coverage, kullanılan agent ve model; RCA üret ve Incident aç düğmeleri. |
| **Dosya** | `assets/screenshots/investigation-detail.jpg` |

### Agent Activity

![Agent Activity: Bir çalışmada agent'ın attığı adımlar](assets/screenshots/agent-activity-detail.jpg)

| | |
|---|---|
| **Amaç** | Bir çalışmada agent'ın attığı adımlar. |
| **Erişim** | Menü › İnceleme › Agent Activity |
| **Temel işlevler** | Son incelemeler, adım listesi (query sayısı ve süre), DQL query özeti, adım başına oluşan evidence kimlikleri, manuel inceleme formu. |
| **Dosya** | `assets/screenshots/agent-activity-detail.jpg` |

### RCA raporları

![RCA raporları: Üretilen RCA raporlarının listesi](assets/screenshots/rca-reports.jpg)

| | |
|---|---|
| **Amaç** | Üretilen RCA raporlarının listesi. |
| **Erişim** | Menü › İnceleme › RCA raporları |
| **Temel işlevler** | Rapor listesi, güven düzeyi, üretim zamanı. |
| **Dosya** | `assets/screenshots/rca-reports.jpg` |

### RCA raporu ayrıntısı

![RCA raporu ayrıntısı: Tek bir RCA raporu](assets/screenshots/rca-detail.jpg)

| | |
|---|---|
| **Amaç** | Tek bir RCA raporu. |
| **Erişim** | RCA raporları listesinde bir satıra tıklayın |
| **Temel işlevler** | Bölümler (Executive Summary, Problem tanımı, Incident Timeline, Etki analizi, Supporting Evidence, Root Cause, Recommended Actions, Confidence ve belirsizlik), Markdown indirme, yazdırma, feedback. |
| **Dosya** | `assets/screenshots/rca-detail.jpg` |

> Bu görseldeki rapor, saat gösterimi yalnız Türkiye saatine çevrilmeden önce üretilmiş eski bir kayıttır; yeni raporlarda saatler yalnız Türkiye saatiyle yazılır.

## Agent Builder

### Agent Builder: liste

![Agent Builder: liste: Custom agent'ların listesi](assets/screenshots/agent-builder-list.jpg)

| | |
|---|---|
| **Amaç** | Custom agent'ların listesi. |
| **Erişim** | Menü › Yapılandırma › Agent Builder |
| **Temel işlevler** | Agent listesi, durum ve sürüm, yeni agent, içe aktarma. |
| **Dosya** | `assets/screenshots/agent-builder-list.jpg` |

### Agent Builder: editör

![Agent Builder: editör: Custom agent workflow'unun düzenlendiği canvas](assets/screenshots/agent-builder-editor.jpg)

| | |
|---|---|
| **Amaç** | Custom agent workflow'unun düzenlendiği canvas. |
| **Erişim** | Agent Builder listesinde bir agent'a tıklayın |
| **Temel işlevler** | Node paleti (LLM, MCP Tool, Koşul, Memory Retrieval, Structured Output, Sonuç; güncel sürümde ayrıca SRE node'ları), canvas, sağ panel (Rehber, Node, Agent, Test, Sürümler, Sorunlar), Doğrula / Kaydet / Dışa aktar / Yayımla. |
| **Dosya** | `assets/screenshots/agent-builder-editor.jpg` |

## Agent harness ekranları

### LLM Monitoring

![LLM Monitoring: LLM kullanımı, maliyet ve gecikme](assets/screenshots/llm-monitoring.jpg)

| | |
|---|---|
| **Amaç** | LLM kullanımı, maliyet ve gecikme. |
| **Erişim** | Menü › Gözlem › LLM Monitoring |
| **Temel işlevler** | Özet kartları, zaman grafikleri, model ve çağrı türü bazında döküm. |
| **Dosya** | `assets/screenshots/llm-monitoring.jpg` |

### MCP Çağrıları

![MCP Çağrıları: Agent'ın Dynatrace'e gönderdiği her istek](assets/screenshots/mcp-calls.jpg)

| | |
|---|---|
| **Amaç** | Agent'ın Dynatrace'e gönderdiği her istek. |
| **Erişim** | Menü › Gözlem › MCP Çağrıları |
| **Temel işlevler** | Connector, tool ve query konusu, agent adımı, durum, süre, kayıt sayısı; süzgeçler. |
| **Dosya** | `assets/screenshots/mcp-calls.jpg` |

### Agent Trace: liste

![Agent Trace: liste: Kaydedilen çalışmaların listesi](assets/screenshots/agent-trace-list.jpg)

| | |
|---|---|
| **Amaç** | Kaydedilen çalışmaların listesi. |
| **Erişim** | Menü › Gözlem › Agent Trace |
| **Temel işlevler** | Çalışma listesi, tür, tetikleyici, durum, süre. |
| **Dosya** | `assets/screenshots/agent-trace-list.jpg` |

### Agent Trace: ayrıntı

![Agent Trace: ayrıntı: Bir çalışmanın graph düzeyindeki olayları](assets/screenshots/agent-trace-detail.jpg)

| | |
|---|---|
| **Amaç** | Bir çalışmanın graph düzeyindeki olayları. |
| **Erişim** | Agent Trace listesinde bir satıra tıklayın |
| **Temel işlevler** | Üst bilgi (tür, tetikleyici, durum, süre, thread_id), graph adımlarına göre zaman çizelgesi, olay süzgeçleri, ayrıntı paneli. Güncel sürümde stream olayları gösterilmez; node ayrıntısına Guardrails, Risk score, State aktarımı sekmeleri ve fonksiyon ağacı eklendi. |
| **Dosya** | `assets/screenshots/agent-trace-detail.jpg` |

### Agent Memory

![Agent Memory: Agent'ın hafıza kullanımı](assets/screenshots/agent-memory-overview.jpg)

| | |
|---|---|
| **Amaç** | Agent'ın hafıza kullanımı. |
| **Erişim** | Menü › Gözlem › Agent Memory |
| **Temel işlevler** | Kayıt sayıları, okuma / yazma ve retrieval metrikleri, grafikler, dokuz sekme, agent ve ortam seçimi. |
| **Dosya** | `assets/screenshots/agent-memory-overview.jpg` |

### Agent Middleware: genel görünüm

![Agent Middleware: genel görünüm: Middleware çalışmalarının özeti](assets/screenshots/agent-middleware-overview.jpg)

| | |
|---|---|
| **Amaç** | Middleware çalışmalarının özeti. |
| **Erişim** | Menü › Gözlem › Agent Middleware |
| **Temel işlevler** | Çalışma sayıları, kararlar, gecikme. Güncel sürümde sekmelere "Takılan Middleware'ler" eklendi. |
| **Dosya** | `assets/screenshots/agent-middleware-overview.jpg` |

### Agent Middleware: katalog

![Agent Middleware: katalog: Yedi middleware ve yapılandırmaları](assets/screenshots/agent-middleware-catalog.jpg)

| | |
|---|---|
| **Amaç** | Yedi middleware ve yapılandırmaları. |
| **Erişim** | Agent Middleware › Catalog sekmesi |
| **Temel işlevler** | Sıra, tür, hook'lar, durum (enabled / mandatory), kapsam, son sonuç, çalışma sayısı, sıralama okları. |
| **Dosya** | `assets/screenshots/agent-middleware-catalog.jpg` |

### Context Windows

![Context Windows: LLM çağrısı başına context doluluğu](assets/screenshots/context-windows.jpg)

| | |
|---|---|
| **Amaç** | LLM çağrısı başına context doluluğu. |
| **Erişim** | Menü › Gözlem › Context Windows |
| **Temel işlevler** | Özet kartları, çağrı listesi (node, model, girdi / çıktı token'ı, doluluk, durum), süzgeçler. |
| **Dosya** | `assets/screenshots/context-windows.jpg` |

## Guardrails

### Guardrails: genel görünüm

![Guardrails: genel görünüm: Guardrail değerlendirmelerinin özeti](assets/screenshots/guardrails-overview.jpg)

| | |
|---|---|
| **Amaç** | Guardrail değerlendirmelerinin özeti. |
| **Erişim** | Menü › Security & Governance › Guardrails |
| **Temel işlevler** | Değerlendirme, ihlal, engellenen, maskelenen, uyarı ve onay bekleyen sayıları; gecikme; sekiz sekme. |
| **Dosya** | `assets/screenshots/guardrails-overview.jpg` |

### Guardrails: policy listesi

![Guardrails: policy listesi: Tanımlı policy'ler](assets/screenshots/guardrails-policies.jpg)

| | |
|---|---|
| **Amaç** | Tanımlı policy'ler. |
| **Erişim** | Guardrails › Policies sekmesi |
| **Temel işlevler** | Policy adı ve anahtarı, kategori, mod, aksiyon, severity, kapsam, sürüm; liste ve effective policy görünümü. |
| **Dosya** | `assets/screenshots/guardrails-policies.jpg` |

## Settings

### Settings: General & Appearance

![Settings: General & Appearance: Genel platform ayarları](assets/screenshots/settings-general.jpg)

| | |
|---|---|
| **Amaç** | Genel platform ayarları. |
| **Erişim** | Menü › Yapılandırma › Settings |
| **Temel işlevler** | Bölüm listesi, platform adı, timezone, dil, tarih biçimi, değer kaynağı etiketleri, revizyonlar. |
| **Dosya** | `assets/screenshots/settings-general.jpg` |

### Settings: LLM Providers

![Settings: LLM Providers: LLM görev profilleri ve model seçimi](assets/screenshots/settings-llm-providers.jpg)

| | |
|---|---|
| **Amaç** | LLM görev profilleri ve model seçimi. |
| **Erişim** | Settings › LLM Providers |
| **Temel işlevler** | Chat ve RCA profili seçimi, üst bar model seçimi, fallback uyarısı, profil listesi (model, secret referansı, aylık kullanım, doğrulama durumu), test. |
| **Dosya** | `assets/screenshots/settings-llm-providers.jpg` |

### Settings: Scheduling

![Settings: Scheduling: Zamanlanmış işlerin ayarları](assets/screenshots/settings-scheduling.jpg)

| | |
|---|---|
| **Amaç** | Zamanlanmış işlerin ayarları. |
| **Erişim** | Settings › Scheduling |
| **Temel işlevler** | Health check, watch ve LangSmith senkronu için aç / kapat ve aralık alanları, ilgili ortam değişkeni adları. |
| **Dosya** | `assets/screenshots/settings-scheduling.jpg` |


## Eksik ekran görüntüleri

Aşağıdaki ekranların görseli bu dokümantasyonda yoktur. Sahte görsel ya da mockup eklenmemiştir.

| Ekran | Erişim | Neden yok |
|---|---|---|
| Nasıl çalışır | Menü › Nasıl çalışır | Görseller alındıktan sonra eklendi |
| Sunum turu paneli | Sol menü altı › Sunum turu | Görseller alındıktan sonra eklendi |
| Evidence | Menü › İnceleme › Evidence | Görseller alındıktan sonra eklendi |
| Kimlik arama | Menü › Gözlem › Kimlik arama | Görseller alındıktan sonra eklendi |
| Agent Evaluation | Menü › Gözlem › Agent Evaluation | Görseller alındıktan sonra eklendi |
| Agent Middleware › Run Timeline ve Takılan Middleware'ler | Agent Middleware sekmeleri | Görseller alındıktan sonra yeniden tasarlandı |
| Agent Memory › Memory Retrieval ayrıntısı | Agent Memory › Memory Retrieval | Görseller alındıktan sonra yeniden tasarlandı |
| Incident ayrıntısı, Hesabım | İlgili ekranlar | Görsel alınmadı |
| Chaos Controller (Overview, Library, Builder, Live, History) | `http://<host>:8080/ui/` | Laboratuvar arayüzünden görsel alınmadı |

Mevcut görseller güncel menü adlarıyla yeniden alınırsa "Görseller hakkında" bölümündeki uyarı notu kaldırılabilir.

Yeni görsel eklemek için:

1. Dosyayı [`docs/assets/screenshots/`](assets/screenshots/) altına kebab-case adla kaydedin (örnek: `chaos-library.jpg`).
2. Görselde token, parola, API key, gerçek IP adresi ya da tenant adresi olmadığını kontrol edin.
3. Bu sayfaya amaç, erişim ve temel işlevler satırlarıyla ekleyin.

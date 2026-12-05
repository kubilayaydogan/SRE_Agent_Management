# Kullanıcı Kılavuzu

Bu kılavuz SRE Agent Management Platform'un ekranlarını gerçek menü adlarıyla tanıtır. Her ekran için amaç, erişim yolu,
ön koşul, adım adım kullanım ve beklenen sonuç verilir.

Kurulum için: [Kurulum Kılavuzu](INSTALLATION.md). Tüm ekran görüntüleri: [Ekran Görüntüleri](SCREENSHOTS.md).

[← Dokümantasyon merkezine dön](../README.md)

> Ekran görüntüleri 27 Kasım 2026 tarihlidir. O tarihten sonra bazı menü ve ekran adları değişti (örneğin
> "AI Investigation" artık **AI Danışma**). Metin güncel adları kullanır; görsellerde eski adlar görülebilir
> ([ayrıntı](SCREENSHOTS.md#görseller-hakkında)).

## İçindekiler

- [1. Temel kavramlar](#1-temel-kavramlar)
- [2. Giriş ve genel yerleşim](#2-giriş-ve-genel-yerleşim)
- [3. Roller ve yetkiler](#3-roller-ve-yetkiler)
- [4. Overview](#4-overview)
- [5. Nasıl çalışır ve Sunum turu](#5-nasıl-çalışır-ve-sunum-turu)
- [6. AI Danışma (soru-cevap)](#6-ai-danışma-soru-cevap)
- [7. Tüm incelemeler ve inceleme ayrıntısı](#7-tüm-incelemeler-ve-inceleme-ayrıntısı)
- [8. Agent Activity](#8-agent-activity)
- [9. RCA raporları](#9-rca-raporları)
- [10. Evidence](#10-evidence)
- [11. Incident'lar](#11-incidentlar)
- [12. Onaylar](#12-onaylar)
- [13. Bilgi bankası](#13-bilgi-bankası)
- [14. Kimlik arama](#14-kimlik-arama)
- [15. Agent Evaluation](#15-agent-evaluation)
- [16. Agent Trace](#16-agent-trace)
- [17. LLM Monitoring](#17-llm-monitoring)
- [18. MCP Çağrıları](#18-mcp-çağrıları)
- [19. Context Windows](#19-context-windows)
- [20. Agent Memory](#20-agent-memory)
- [21. Agent Middleware](#21-agent-middleware)
- [22. Agent Builder](#22-agent-builder)
- [23. Settings](#23-settings)
- [24. Guardrails](#24-guardrails)
- [25. Hesabım](#25-hesabım)
- [26. Chaos Controller (laboratuvar)](#26-chaos-controller-laboratuvar)
- [27. Sık karşılaşılan durumlar](#27-sık-karşılaşılan-durumlar)

## 1. Temel kavramlar

| Terim | Anlamı |
|---|---|
| **Danışma** | AI Danışma ekranındaki bir sohbet. İçinde birden çok soru (sohbet turu) olabilir. |
| **İnceleme (investigation)** | Agent'ın belirli bir zaman penceresi için yaptığı tek bir analiz ve sonucu. |
| **Evidence** | Agent'ın topladığı her veri parçası. Her birinin kimliği (`ev-…`) ve veri durumu vardır. |
| **Risk score** | Etkinin şiddetini gösteren 0–100 arası deterministik skor. Bantlar: düşük, orta, yüksek, kritik. |
| **Data coverage** | Sonuca varmak için gereken verinin ne kadarının ölçülebildiği. |
| **Confidence (güven)** | Neden atamasının ne kadar güvenilir olduğu. Risk score'dan bağımsızdır. |
| **Mechanism** | Olası neden türü: row lock, Connection Pool saturation, DB CPU vb. Her zaman hipotezdir. |
| **Baseline** | İncelenen pencerenin karşılaştırıldığı dönem. Varsayılan olarak pencerenin hemen öncesidir. |
| **Source / etkilenen** | Sorunu başlatan uygulama ve ondan etkilenen uygulamalar. |
| **Incident** | Takip edilen bir olay. Watch tarafından otomatik ya da kullanıcı tarafından açılır. |
| **RCA** | Root Cause Analysis raporu; bir incelemeden üretilir. |
| **Gömülü agent** | Platformla gelen "SRE Agent". Analiz mantığı sabittir. |
| **Custom agent** | Agent Builder'da kullanıcının oluşturduğu workflow. |
| **MCP** | Model Context Protocol; agent'ın Dynatrace'ten veri okuduğu protokol. |

### Kayıt kimlikleri

Tek bir soru birden fazla kimlik üretir. Kimlikler arayüzde renkli etiket olarak görünür, tıklanınca kopyalanır ve
agent yanıtlarında kalın yazılır.

| Tür | Biçim | Neyi gösterir |
|---|---|---|
| Danışma | `DNS-3C3C34C8` | Bir sohbetin tamamı |
| Sohbet turu | `chat-<uuid>` | Sohbetteki tek bir soru ve yanıtı |
| Analiz | `rep-<tarih>-<saat>-…`, `chat-<tarih>-<saat>-…` | Bir sorunun başlattığı analiz graph'ı çalıştırması |
| İnceleme | `MNL-…` (manuel), `PRD-…` (periyodik), `SGK-…` (sağlık kontrolü), `inv:<uuid>` | Analizin kullanıcıya gösterilen kaydı |
| Evidence | `ev-…` | Analizin dayandığı tek bir kayıt |
| Değerlendirme | `eval-…` | Agent Evaluation çalıştırması |

Elinizdeki kimlik hangisi olursa olsun [Kimlik arama](#14-kimlik-arama) ile aynı işe ait diğer kayıtları bulursunuz.

Zamanlar arayüzde Türkiye saatiyle gösterilir.

## 2. Giriş ve genel yerleşim

1. Tarayıcıda platform adresini açın (`http://<host>:8090`).
2. Kullanıcı adı ve parolanızla giriş yapın.

Ekran üç bölümden oluşur:

- **Sol menü:** Ekranlar gruplar halinde. Yetkiniz olmayan ekranlar görünmez. Alttaki **Sunum turu** ekranları
  sırayla gezdiren bir adım listesi açar; **Daralt** menüyü küçültür.
- **Üst bar:** Bulunduğunuz ekran, **Kimlik ara** kutusu, **Dynatrace MCP** bağlantı göstergesi, **LLM** model seçimi
  (yalnız Yönetici değiştirir), tema düğmesi (sistem / light / dark), kullanıcı adı ve çıkış. Son LLM çağrıları hata
  veriyorsa burada nedeniyle birlikte "LLM hata veriyor" uyarısı görünür.
- **İçerik alanı:** Seçili ekran. Bir ekran hata verirse yalnız o ekranın yerinde hata mesajı görünür; menü çalışmaya
  devam eder.

Menü grupları:

| Grup | Ekranlar | Gereken rol |
|---|---|---|
| – | Overview, Nasıl çalışır | Tümü |
| Operasyon | Incident'lar, Onaylar | Tümü |
| İnceleme | AI Danışma, İncelemeler, Agent Activity, RCA raporları, Evidence | Tümü |
| Bilgi | Bilgi bankası | Tümü |
| Gözlem | Kimlik arama, Agent Evaluation, Agent Trace, LLM Monitoring, MCP Çağrıları, Context Windows, Agent Memory, Agent Middleware | SRE |
| Yapılandırma | Agent Builder, Settings | SRE |
| Security & Governance | Guardrails | SRE |

Oturum 30 dakika işlem yapılmazsa kapanır (varsayılan; `SRE_SESSION_IDLE_MINUTES`). Platformun yeni bir sürümü
yayınlandığında ekranın üstünde **Yenile** düğmeli bir bildirim çıkar.

## 3. Roller ve yetkiler

Üç rol vardır. Yetkiler backend'de her API çağrısında denetlenir; menü de role göre süzülür.

| Yetenek | İzleyici (`viewer`) | SRE (`sre`) | Yönetici (`admin`) |
|---|:-:|:-:|:-:|
| İnceleme, incident, RCA, evidence ve bilgi bankasını görüntüleme | ✔ | ✔ | ✔ |
| Agent çalıştırma (danışma, manuel inceleme, Agent Evaluation) | – | ✔ | ✔ |
| Incident, not, bilinen sorun oluşturma; RCA üretme | – | ✔ | ✔ |
| Onay talebi açma | – | ✔ | ✔ |
| Onay kararı verme | – | – | ✔ |
| Gözlem ekranlarını görme (Agent Trace, LLM Monitoring, MCP Çağrıları vb.) | – | ✔ | ✔ |
| Settings ve audit kayıtlarını görüntüleme | – | ✔ | ✔ |
| Settings'i değiştirme, connector / LLM profili / secret yönetimi | – | – | ✔ |
| Agent Builder'da agent oluşturma, düzenleme, test, import / export | – | ✔ | ✔ |
| Agent yayımlama, sürüm aktifleştirme, arşivleme | – | – | ✔ |
| Memory kaydı oluşturma ve düzenleme | – | ✔ | ✔ |
| Memory kaydı silme, prosedürel memory onayı | – | – | ✔ |
| Guardrail ihlallerini yönetme, Policy Tester | – | ✔ | ✔ |
| Guardrail policy'lerini değiştirme, kill switch | – | – | ✔ |
| Middleware yapılandırması, runbook ekleme | – | – | ✔ |
| Kullanıcı yönetimi | – | – | ✔ |

Bilinmesi gerekenler:

- **Kayıtlar ekip genelinde görünür.** İnceleme, incident ve RCA kayıtlarını oturum açmış her kullanıcı okur.
- **Sohbet mesajları kişiseldir.** Bir danışmayı yalnız sahibi görür; ancak danışmadan doğan inceleme ekibe açıktır.
- **Four-eyes ilkesi.** Onay talebini açan kişi kendi talebini onaylayamaz.

Kaynak: [`security/permissions.py`](../sre-platform/backend/sre_platform/security/permissions.py). Rolünüzün
yetkilerini **Hesabım** sayfasında görürsünüz.

## 4. Overview

**Amaç:** Sistemin anlık durumunu tek ekranda görmek.
**Erişim:** Menü › **Overview** (giriş sonrası açılış ekranı).

![Overview ekranı](assets/screenshots/overview-dashboard.jpg)

Ekranda görülenler:

- **Özet kartları:** Overall risk score, aktif incident sayısı, izlenen servis sayısı, error rate, P95 latency,
  throughput.
- **Risk score trendi:** Zamanlanmış health check sonuçlarından son 24 saat.
- **Aktif incident'lar:** Önem sırasına göre; satıra tıklayınca incident açılır.
- **Servis sağlığı:** Servis başına durum, risk, throughput, error rate, P95 / P99 ve Connection Pool doluluğu. Satırı
  açınca bileşen ayrıntısı görünür.
- **Servis metrikleri ve PostgreSQL connection:** Ekranın alt kısmında.

**Kullanım:** Sağ üstten servis ve zaman aralığını (15m, 1h, 6h, 24h) seçin. Yenile düğmesi veriyi günceller.

**Beklenen sonuç:** Risk yükselen bir servis gördüğünüzde [AI Danışma](#6-ai-danışma-soru-cevap) ile soru sorabilir ya
da ilgili incident'ı açabilirsiniz.

## 5. Nasıl çalışır ve Sunum turu

**Amaç:** Bir sorunun yanıta nasıl dönüştüğünü, modelin nerede çalıştığını ve her adımın hangi ekrandan izlendiğini
göstermek. Platformu ilk kez görenler ve sunumlar için başlangıç noktasıdır.
**Erişim:** Menü › **Nasıl çalışır**.

Sayfada dört bölüm vardır:

| Bölüm | İçerik |
|---|---|
| İlkeler | Yalnız okur · Skoru model hesaplamaz · Her iddia evidence'a bağlı · Her adım kayıtlı |
| 1 · Sohbet graph'ı | `route` → `investigate` → `recall` → `respond`. Model yalnız ilk ve son adımda çalışır. |
| 2 · Analiz graph'ı | `plan` → `collect` → `analyze` → `extra_evidence` → `explain` → `finalize` |
| 3 · Katmanlar | Guardrails, Middleware, Memory, Trace ve ilgili ekranlara bağlantılar |
| 4 · Doğrulama | Chaos Controller senaryolarıyla yapılan kör değerlendirmenin sonuç tablosu |

Bir adıma tıkladığınızda o adımı kimin çalıştırdığı (**Model**, **Kural**, **Dynatrace**, **Platform verisi**), ne
yaptığı, state'e ne yazdığı ve hangi ekranda izlendiği görünür.

**Sunum turu:** Sol menünün altındaki **Sunum turu** düğmesi, ekranları önerilen sırayla gezdiren bir panel açar
(Nasıl çalışır → Overview → AI Danışma → Agent Trace → MCP Çağrıları → Context Windows → Agent Memory → Agent Middleware
→ Guardrails → LLM Monitoring → Agent Builder ve Settings). Her adımda ne anlatılacağı ve ne gösterileceği yazar.

## 6. AI Danışma (soru-cevap)

**Amaç:** Agent'a doğal dille soru sormak ve kanıta dayalı yanıt almak.
**Erişim:** Menü › İnceleme › **AI Danışma**.
**Ön koşul:** SRE ya da Yönetici rolü; Dynatrace MCP bağlantısı.

![Yeni danışma ekranı](assets/screenshots/ai-investigation-new.jpg)

**Adımlar:**

1. **Yeni danışma**'ya tıklayın ya da soldaki listeden eski bir danışmayı açın (başlık ya da Danışma ID ile
   aranabilir).
2. İsterseniz **Servis** ve **Zaman** seçin. Seçmezseniz agent bunları sorudan çıkarır.
3. İsterseniz karşılaştırma dönemini belirleyin: **Baseline: sorudan** (varsayılan; incelenen aralığın hemen öncesi)
   ya da **Baseline: elle…** ile başlangıç ve bitiş verin. Baseline incelenen aralıkla çakışamaz.
4. Sağdaki listeden agent'ı seçin: **SRE Agent (varsayılan)** gömülü agent'tır; yayımlanmış custom agent'lar da
   burada listelenir.
5. Sorunuzu yazıp Enter'a basın (Shift+Enter yeni satır). Örnek sorular ekranda hazırdır.
6. Agent adımları canlı olarak akar; yanıt tamamlanınca altında bir inceleme kartı görünür.

![Yanıt ve inceleme kartı](assets/screenshots/ai-investigation-conversation.jpg)

**İnceleme kartı:** Olası mechanism, risk score, data coverage, incelenen pencere ve etkilenen servisler. Karttaki
düğmeler: **Adımlar**, **RCA üret**, **Incident aç** ve feedback.

**Yanıtın ayak izi:** Her yanıtın altında nasıl üretildiğini gösteren bir şerit bulunur: model çağrısı sayısı, token ve
maliyet, MCP tool çağrıları, hafızadan gelen kayıt sayısı, guardrail değerlendirmeleri, middleware ve süre. Her kutu
ilgili gözlem ekranını o run'a süzülmüş olarak açar. Ayrıca **Adımları aç**, **Evidence'ı aç**, **MCP çağrılarını aç**
ve **Agent Trace** bağlantıları vardır.

**Örnek senaryo:** "Reservation uygulaması neden yavaşladı?" sorusunda agent ilgili pencerede tüm servisleri analiz
eder, reservation için latency değişimini, olası mechanism'i ve source uygulamayı yazar; daha önce benzer bir kayıt
varsa onu da belirtir.

**Bilinmesi gerekenler:**

- Agent yalnız okuma yapar. Yanıtlar korelasyona dayalı hipotezdir.
- Yanıtta uygulama adları, problem adları, ölçüm değerleri ve kayıt kimlikleri kalın yazılır.
- Yanıtın altında hangi modelin yanıtladığı ve seçimin kaynağı yazar.
- Her soru yeni bir analiz başlatmaz: geçmişe dair sorular ve takip soruları mevcut kayıtlardan yanıtlanır.
- LLM kapalıysa ya da ulaşılamıyorsa yanıt deterministik metinle gelir; analiz yine yapılır.
- Mesajınızda secret ya da kişisel veri kalıbı varsa kaydedilmeden önce maskelenir; model ve kayıtlar yalnız maskeli
  metni görür. Mesajın yanında bunu belirten bir işaret çıkar.
- Bir danışma hangi agent ile başladıysa onunla devam eder. Danışmalar yeniden adlandırılabilir ve arşivlenebilir.

## 7. Tüm incelemeler ve inceleme ayrıntısı

**Amaç:** Tüm analizleri listelemek ve birini ayrıntısıyla incelemek.
**Erişim:** Menü › İnceleme › **İncelemeler**.

![İncelemeler listesi](assets/screenshots/investigation-history.jpg)

Liste her incelemeyi kaynağıyla (danışma `DNS-`, manuel inceleme `MNL-`, periyodik inceleme `PRD-`, sağlık kontrolü
`SGK-`), durumuyla, etki eden ve etkilenen uygulamalarla, risk score ve coverage değeriyle gösterir. Başlık, Root
Cause, açıklama ya da kimlikle aranabilir; kaynağa göre süzülebilir. Bir satıra tıklayınca ayrıntı açılır.

![İnceleme ayrıntısı](assets/screenshots/investigation-detail.jpg)

Ayrıntı ekranı:

| Bölüm | İçerik |
|---|---|
| **Analiz** sekmesi | Executive Summary, etki, Root Cause hipotezi, source ve etkilenen uygulamalar, dayanak signal'lar, lock chain |
| **Evidence** sekmesi | Toplanan her evidence, veri durumu ve satır sayısı |
| **Tool executions** sekmesi | Çalıştırılan MCP query'leri |
| **Benzer olaylar** sekmesi | Geçmişteki benzer incelemeler |
| **RCA raporları** sekmesi | Bu incelemeden üretilen raporlar |
| Sağ panel | Risk score, önem, güven, data coverage, mechanism, source, pencere ve baseline, süre, tetikleyici; kullanılan agent, model ve MCP connector |

Üstteki düğmeler: feedback (beğen / beğenme / yorum), **LangSmith'te aç** (tracing açıksa), **Adımlar**,
**MCP çağrıları**, **Agent Trace**, **RCA üret**, **Incident aç**.

## 8. Agent Activity

**Amaç:** Bir çalışmada agent'ın hangi adımları attığını ve her adımın ne döndürdüğünü görmek; danışma olmadan manuel
inceleme başlatmak.
**Erişim:** Menü › İnceleme › **Agent Activity**.

![Agent Activity](assets/screenshots/agent-activity-detail.jpg)

- **Son incelemeler:** Soldaki listeden bir çalışma seçin.
- **Adım listesi:** Uygulama metrikleri, PostgreSQL metrikleri, error / lock log'ları, Distributed Tracing, host /
  container, ek evidence, evidence correlation, geçmiş kayıtlar, RCA / yanıt, kaydetme. Her adımda query sayısı ve süre.
- **Özet:** Toplam DQL query sayısı, başarısız query sayısı, toplam query süresi, olası mechanism.
- **Tool executions:** Her satır bir Dynatrace MCP çağrısı (`execute-dql`) ya da iç adımdır.
- **Manuel inceleme:** Servis ve pencere seçip danışma olmadan tam analiz başlatır (SRE rolü gerekir).

Buradaki "adımlar" graph node'larının ve query'lerin kaydıdır; modelin iç düşünme süreci değildir.

## 9. RCA raporları

**Amaç:** Bir incelemeyi paylaşılabilir bir Root Cause Analysis raporuna dönüştürmek.
**Erişim:** Menü › İnceleme › **RCA raporları**. Yeni rapor: inceleme ayrıntısında ya da incident ekranında
**RCA üret**.

![RCA raporları](assets/screenshots/rca-reports.jpg)

![RCA raporu ayrıntısı](assets/screenshots/rca-detail.jpg)

Rapor bölümleri: Executive Summary, Problem tanımı, Incident Timeline, Etki analizi, Supporting Evidence, Root Cause,
Katkıda bulunan faktörler, Recommended Actions, Confidence ve belirsizlik.

- Bölümlerin içeriği deterministiktir. LLM yalnız yönetici özetini yazar; başlıkta "üreten" bilgisi bunu gösterir.
- Root Cause hipotez olarak sunulur. RCA yalnız tamamlanmış incelemeler için üretilir.
- **Markdown** ile indirebilir, **Yazdır** ile yazdırabilirsiniz.
- Yüksek riskli RCA'lar için Slack bildirimi gönderilebilir (yapılandırıldıysa).

## 10. Evidence

**Amaç:** Agent'ın bulgularını dayandırdığı kayıtları kimlikle bulmak.
**Erişim:** Menü › İnceleme › **Evidence**.

Agent yanıtlarında geçen bir evidence kimliğini (örnek: `ev-d9b741f6b5`) arama kutusuna yazın; sinyal adı ya da özet
metniyle de arayabilirsiniz. Tek sonuç varsa ayrıntı doğrudan açılır.

Ayrıntıda görülenler: evidence türü ve sinyali, ait olduğu inceleme (bağlantı), incelenen aralık, veri durumu
(veri var, veri yok, değer sıfır, yetki yok, hata), uygulama, kaynak, tool çağrısı (adım, kayıt sayısı, süre),
çalıştırılan DQL ve ek bilgi (metadata).

**Ne zaman kullanılır:** Bir yanıttaki iddianın hangi veriye dayandığını doğrulamak istediğinizde.

## 11. Incident'lar

**Amaç:** Olayları takip etmek.
**Erişim:** Menü › Operasyon › **Incident'lar**.

![Incident listesi](assets/screenshots/incidents.jpg)

- Incident'ı **watch** otomatik açar ya da bir incelemeden **Incident aç** ile siz açarsınız.
- Bir incident'ta durum, önem, bağlı incelemeler, zaman çizelgesi (Incident Timeline) ve notlar bulunur.
- Watch, koşullar düzeldiğinde incident'ı "hafifletildi" durumuna alır. **"Çözüldü" olarak kapatmak insan kararıdır.**

**Adımlar:** Listeden incident'ı açın › bağlı incelemeyi görün › not ekleyin › durumu güncelleyin › gerekirse RCA
üretin ya da **Onay iste** ile bir aksiyon için onay talebi açın.

## 12. Onaylar

**Amaç:** Salt okunur olmayan aksiyonlar için insan onayı kaydı.
**Erişim:** Menü › Operasyon › **Onaylar**. Sekmeler: Bekleyen, Onaylanan, Reddedilen.

![Onaylar](assets/screenshots/approvals.jpg)

1. SRE, incident ekranındaki **Onay iste** ile bir aksiyon için talep açar (aksiyon türü, hedef, gerekçe).
2. Yönetici talebi inceler ve onaylar ya da reddeder.
3. Karar verilmeyen talep 24 saat sonra zaman aşımına uğrar.

Platform onaylanan aksiyonu kendisi yürütmez; onay, bir insanın runbook'u uygulamasına verilen yetkinin kaydıdır.

## 13. Bilgi bankası

**Amaç:** Bilinen sorunları ve runbook'ları saklamak; agent bunları yanıtlarında ipucu olarak kullanır.
**Erişim:** Menü › Bilgi › **Bilgi bankası**. Sekmeler: **Bilinen sorunlar**, **Runbook'lar**.

![Bilgi bankası](assets/screenshots/knowledge-base.jpg)

- **Bilinen sorun ekle:** SRE ve Yönetici.
- **Runbook ekle:** Yalnız Yönetici. Runbook'lar sekmesindeki düğme bir form açar; her runbook'un risk düzeyi ve onay
  gereksinimi vardır.
- Kurulumla birlikte başlangıç kayıtları gelir (`sre-platform migrate --seed`).

Agent bir runbook önerdiğinde onu **uygulamaz**; yalnız ilgili kaydı gösterir.

## 14. Kimlik arama

**Amaç:** Elinizdeki herhangi bir kimliğin ne olduğunu ve aynı işe ait diğer kayıtları bulmak.
**Erişim:** Üst bardaki **Kimlik ara** kutusu ya da Menü › Gözlem › **Kimlik arama**.
**Ön koşul:** SRE ya da Yönetici rolü.

1. Kimliği yapıştırın: Danışma (`DNS-…`), sohbet turu (`chat-…`), analiz (`rep-…`), inceleme (`MNL-…`, `PRD-…`,
   `SGK-…`, `inv:<uuid>`) ya da tam UUID.
2. Sayfa kimliğin türünü, bağlı danışmayı ve incelemeyi, aynı işe ait tüm çalıştırmaları (alt çalıştırmalar girintili)
   gösterir.
3. Alttaki düğmelerle o işin kayıtlarını **Agent Trace**, **MCP Çağrıları**, **Guardrails**, **Context Windows** ve
   **Agent Memory** ekranlarında süzülmüş olarak açın.

Sayfanın altındaki **Kimlik sözlüğü** kimlik türlerini ve biçimlerini özetler. Gözlem ekranlarındaki run arama
kutuları da bu kimliklerin herhangi birini kabul eder.

## 15. Agent Evaluation

**Amaç:** Doğru cevabı bilinen sentetik senaryolarda agent'ın isabetini ölçmek. Bir kural ya da threshold
değiştiğinde yeniden çalıştırılır; isabet düşerse değişiklik geri alınır.
**Erişim:** Menü › Gözlem › **Agent Evaluation**.
**Ön koşul:** Görmek için SRE; çalıştırmak için agent çalıştırma yetkisi (SRE, Yönetici).

1. **Değerlendirmeyi çalıştır**'a basın; birkaç saniye sürer.
2. Özet kartları isabeti (doğru / toplam), yanlış sonuç sayısını, toplam süreyi ve çalıştıranı gösterir.
3. Tabloda her senaryo için **Beklenen**, **Agent'ın bulduğu**, risk score, confidence, süre ve sonuç yer alır.
   Satıra tıklayınca ayrıntı açılır; **Yanlış** süzgeci yalnız başarısız senaryoları gösterir.

**Bilinmesi gerekenler:**

- Çalıştırma çevrimdışıdır: Dynatrace ve LLM çağrılmaz. Risk score ve Root Cause hipotezini kurallar ürettiği için
  analiz graph'ının tamamı sentetik telemetriyle baştan sona çalışır.
- Beklenen sonuç (etiket) agent'a hiçbir aşamada verilmez; yalnız karşılaştırmada okunur.
- Her çalıştırma audit kaydına yazılır. Aynı anda tek değerlendirme çalışır.

## 16. Agent Trace

**Amaç:** Bir çalışmanın graph düzeyindeki ayrıntısını incelemek: hangi node çalıştı, ne girdi, ne çıktı.
**Erişim:** Menü › Gözlem › **Agent Trace**; ya da bir incelemedeki **Agent Trace** bağlantısı.

![Agent Trace listesi](assets/screenshots/agent-trace-list.jpg)

![Agent Trace ayrıntısı](assets/screenshots/agent-trace-detail.jpg)

- **Liste:** Run'lar tür, tetikleyici, durum ve süreyle. Herhangi bir kimlikle (sohbet turu, analiz, Danışma,
  inceleme) aranabilir; aynı danışmanın run'ları oturum olarak gruplanır.
- **Görünümler:** **Adımlar** (her node çalıştırması tek satır; analiz kendi adımının içinde) ve **Tüm olaylar**
  (kaydedilen her olay, sırasıyla). Olay süzgeçleri: Tümü, Node, Fonksiyon, LLM, Pydantic.
- **Node ayrıntısı:** Sekmeler node'a göre değişir.

| Sekme | İçerik | Hangi node'da |
|---|---|---|
| Before / After | Node'un giriş ve çıkış state'i; okunan ve yazılan alanlar kalın | Tümü |
| Node Update | Node'un state'e yazdığı güncelleme | Tümü |
| Guardrails | O node sırasında yapılan policy değerlendirmeleri | Tümü |
| Risk score | Skorun bileşenlerden nasıl hesaplandığı | `analyze` |
| State aktarımı | Sohbet state'inden analiz graph'ına aktarılan alanlar | `investigate` |
| Rapor ve payload | Üretilen açıklama ve rapor | `explain` |

- **Fonksiyon ağacı:** Node içinde çalışan fonksiyonlar çağrı ağacı olarak görünür; + / − ile açılır, varsayılan
  kapalıdır.
- **LLM çağrısı:** Özet, LLM Request, Provider Request, LLM Response sekmeleri. Model çağrılmadıysa LLM payload
  gösterilmez.
- **Memory:** Retrieval yapan bir node'dan ilgili Memory Retrieval kaydı doğrudan açılır.
- **JSON ağaçları:** Arama, tümünü aç / daralt; state alanları akış sırasıyla ve açıklama ipucuyla gösterilir.

Kayıtlar maskelenmiş olarak saklanır. Modelin iç akıl yürütmesi kaydedilmez ve gösterilmez.

## 17. LLM Monitoring

**Amaç:** LLM kullanımını, maliyeti ve gecikmeyi izlemek.
**Erişim:** Menü › Gözlem › **LLM Monitoring**.
**Ön koşul:** Maliyet ve latency verisi için LangSmith tracing açık olmalıdır.

![LLM Monitoring](assets/screenshots/llm-monitoring.jpg)

Ekranda: LLM çağrı sayısı, error rate, maliyet (LangSmith fiyat tahmini), girdi / çıktı token'ı, p95 latency, ilk
token süresi; zaman grafikleri; model bazında ve kaynak bazında (soru, periyodik inceleme, sağlık kontrolü) döküm; en
pahalı ve en yavaş trace'ler.

Veri LangSmith'ten periyodik olarak senkronlanan **özettir**; prompt ve yanıt içeriği bu ekranda tutulmaz.

## 18. MCP Çağrıları

**Amaç:** Agent'ın Dynatrace'e gönderdiği her isteği ve sonucunu görmek.
**Erişim:** Menü › Gözlem › **MCP Çağrıları**.

![MCP Çağrıları](assets/screenshots/mcp-calls.jpg)

Her satır: başlangıç zamanı, connector, tool (`execute-dql`) ve query'nin konusu, ait olduğu agent adımı, durum
(başarılı, boş sonuç, hata), süre ve dönen kayıt sayısı. Kimlik, connector, tool ve duruma göre süzebilirsiniz.
Satıra tıklayınca istek özeti (DQL şablonu, zaman aralığı) ve yanıt ayrıntısı açılır.

**Ne zaman kullanılır:** Bir incelemede veri eksikse hangi query'nin boş ya da hatalı döndüğünü buradan görürsünüz.

## 19. Context Windows

**Amaç:** Her LLM çağrısında modelin context'inin ne kadar dolduğunu ve neyle dolduğunu görmek.
**Erişim:** Menü › Gözlem › **Context Windows**.

![Context Windows](assets/screenshots/context-windows.jpg)

- **Özet:** Toplam çağrı, en yüksek ölçülen doluluk, context limit hatası, retry edilen deneme, usage bildirilmeyen
  çağrı.
- **Liste:** Zaman, run, node (`route`, `explain`, `respond`), model, girdi ve çıktı token'ı, context doluluğu, durum.
  Zamana ya da en yüksek doluluğa göre sıralanır.
- Satıra tıklayınca context'in bölümlere göre dökümü açılır (sistem talimatı, analiz verisi, geçmiş, memory).

Doluluk "Bilinmiyor" görünüyorsa provider o çağrı için token sayısı bildirmemiştir. Üst bardaki "LLM hata veriyor"
uyarısı bu ekrana bağlanır.

## 20. Agent Memory

**Amaç:** Agent'ın önceki konuşma ve çalışmalardan ne hatırladığını ve bu bilgiyi ne zaman kullandığını görmek.
**Erişim:** Menü › Gözlem › **Agent Memory**.

![Agent Memory](assets/screenshots/agent-memory-overview.jpg)

| Sekme | İçerik |
|---|---|
| Overview | Kayıt sayıları, okuma / yazma sayıları, retrieval gecikmesi, memory büyümesi, context token kullanımı |
| Working Memory | Aktif agent çalışmaları ve son graph adımının state'i (maskeli) |
| Short-Term Memory | Konuşma thread'leri, mesajlar, tur özetleri |
| Long-Term Memory | Kalıcı kayıtlar; oluşturma, düzenleme, arşivleme, sürüm geçmişi |
| Checkpoints | LangGraph checkpoint zaman çizelgesi |
| Memory Retrieval | Hangi çalışmada hangi kayıt neden getirildi; Retrieval Playground |
| Memory Activity | Okuma ve yazma olayları |
| Memory Governance | Kontroller, yetkiler, onay bekleyen öneriler, ihlaller, audit log |
| Settings | Memory ayarları |

Üstteki seçicilerle agent'ı (gömülü ya da custom) ve ortamı seçersiniz.

**Memory Retrieval ayrıntısı:** Bir retrieval kaydı adım adım çalışma sırasıyla gösterilir (Query → Namespace Filter →
Metadata Filter → Search → Ranking → Validation → Context Injection). Search aşamasında veritabanına gönderilen SQL
komutları, kullanıcının sorusu, seçilen ve dışlanan kayıtlar görünür. **Retrieval Playground** salt okunur bir
denemedir; agent state'ini ve sayaçları değiştirmez.

**Riskler:** Memory kaydı silmek geri alınamaz (Yönetici; onay için kayıt kimliği yazılır). Prosedürel memory
kayıtları, agent'ın davranışını etkileyebileceği için ikinci bir kişinin onayını gerektirir.

Ayrıntı: [MEMORY_USER_GUIDE.md](platform/memory/MEMORY_USER_GUIDE.md).

## 21. Agent Middleware

**Amaç:** Her LLM ve MCP çağrısının önünde ve arkasında çalışan denetim adımlarını izlemek ve yapılandırmak.
**Erişim:** Menü › Gözlem › **Agent Middleware**.

![Agent Middleware genel görünüm](assets/screenshots/agent-middleware-overview.jpg)

![Agent Middleware kataloğu](assets/screenshots/agent-middleware-catalog.jpg)

| Sekme | İçerik |
|---|---|
| Overview | Çalışma sayıları, engellemeler, hatalar, middleware'in kendi süresi ve sarılan çağrının süresi |
| Catalog | Yedi middleware: sıra, tür, hook'lar, durum, kapsam, son sonuç, çalışma sayısı |
| Execution Explorer | Tek tek middleware çalışmaları; süzgeçler seçili kalır |
| Run Timeline | Bir run'daki çağrılar ve middleware sırası |
| Takılan Middleware'ler | Bir çağrıya müdahale eden (engelleyen, değiştiren) middleware kayıtları |
| Dry-run | Bir middleware'i sentetik girdiyle canlıya almadan deneme; kayıt üretmez |
| Settings | Genel ayarlar |

**Run Timeline:** İki görünüm vardır. **Akış** bir çağrıyı gerçek sırasıyla gösterir (giriş → guardrails → çağrı →
guardrails → çıkış), waterfall ve karar gerekçesiyle. **Ağaç** kayıtları parent / child olarak gösterir; iç run'lar
(örneğin danışmanın başlattığı analiz) üst run'ın ağacında yer alır. **Yalnız müdahaleler** süzgeci block, modify,
short_circuit kararı ya da hata içerenleri bırakır.

**Bilinmesi gerekenler:**

- Kilit simgeli (`mandatory`) dört middleware kapatılamaz: redaction, tool allowlist, tool parameter validation, call
  limit.
- Arayüzden kod çalıştırılamaz; yalnız kodda kayıtlı middleware'ler yapılandırılır.
- Değişiklikler yeni başlayan çalışmalardan itibaren geçerlidir.
- **Risk:** Call limit değerini çok düşürmek analizlerin yarıda kalmasına (`SKIPPED_BUDGET`) yol açar.

## 22. Agent Builder

**Amaç:** Kendi agent'ınızı görsel bir workflow olarak oluşturmak; gömülü SRE Agent'ın yapısını görmek.
**Erişim:** Menü › Yapılandırma › **Agent Builder**. Sekmeler: **Agent'lar**, **Run'lar**.
**Ön koşul:** Oluşturma ve test için SRE; yayımlama için Yönetici.

![Agent Builder listesi](assets/screenshots/agent-builder-list.jpg)

![Agent Builder editörü](assets/screenshots/agent-builder-editor.jpg)

**Editör:**

- **Sol panel (Node'lar):** Temel node'lar (LLM, MCP Tool, Koşul, Memory Retrieval, Structured Output, Sonuç) ve SRE
  node'ları (Plan, Collect, Analyze, Extra Evidence, Explain, Finalize; Route, Investigate, Recall, Respond). SRE
  node'ları gömülü agent ile aynı kodu çalıştırır; node panelinden girdileri ve çıktı değişkeni ayarlanır.
- **Canvas:** Node'ları bağlantı noktalarından sürükleyerek bağlayın; bağlantı yönden bağımsız kurulur. Investigate
  node'unun alt adımları (Plan … Finalize) node içinde satır olarak görünür. Silmek için seçip Delete'e basın.
- **Sağ panel:** **Rehber** (adım adım kontrol listesi), **Node** (seçili node), **Agent** (Kimlik, Model, Talimatlar,
  MCP, Memory & Context, Politikalar, Girdi / Çıktı, Limitler), **Test**, **Sürümler**, **Sorunlar**.
- **Üst düğmeler:** Doğrula, Kaydet, Dışa aktar, Yayımla.

**Adım adım ilk agent:**

1. **Yeni agent** ile başlayın; ad ve açıklama verin.
2. Çalışma modunu seçin: **Soru-Cevap** ve / veya **Zamanlanmış**.
3. Model ve talimatları girin.
4. Node'ları ekleyip bağlayın (en basit akış: Başlangıç › LLM › Sonuç).
5. **Doğrula**'ya basın; **Sorunlar** sekmesindeki maddeleri giderin.
6. **Test** sekmesinde örnek bir girdiyle çalıştırın ("Soru-Cevap gibi" ya da "Zamanlanmış gibi").
7. **Yayımla** (Yönetici). Yayımlanan agent AI Danışma'daki agent listesinde görünür.

**Run'lar sekmesi:** Soru-Cevap, schedule ve test çalıştırmalarını listeler.

**Import / export:** **Dışa aktar** tanımı JSON dosyası olarak indirir; dosya secret içermez. Listede **İçe aktar**
dosyayı önce önizler ve hedef ortamda eksik olan connector ya da modeli gösterir.

**Sınırlar (arayüzde "Kullanılamıyor" olarak gösterilir):**

- **İnsan onayı node'u yok.** Yazma yetenekli tool'lar policy tarafından reddedilir.
- **Paralel dal yok.** Workflow sıralıdır; yalnız Koşul node'unun iki çıkışı vardır.

**Gömülü agent:** Listede "Gömülü SRE Agent" etiketiyle görünür. Sistem agent'ıdır: workflow'u platform kodunda
tanımlıdır; canvas'ta düzenlenemez, kopyalanamaz ve dışa aktarılamaz. Modeli üst bardan ya da Settings › LLM
Providers'tan değişir.

Ayrıntı: [agent-builder.md](platform/agent-builder.md).

## 23. Settings

**Amaç:** Platform yapılandırması.
**Erişim:** Menü › Yapılandırma › **Settings**. SRE görüntüler; Yönetici değiştirir.

![Settings: General & Appearance](assets/screenshots/settings-general.jpg)

| Bölüm | İçerik | Etkisi ve riski |
|---|---|---|
| General & Appearance | Platform adı, timezone, dil, tarih biçimi | Yalnız görünüm |
| Agent | Agent'ı etkinleştirme, bütçeler, süre sınırları | Agent kapatılırsa yeni çalışma başlamaz |
| Scheduling | Health check, watch ve senkron aralıkları; zamanlanmış işlerin canlı durumu | Sık aralık Dynatrace query ve LLM maliyetini artırır |
| Risk Scoring | Ağırlıklar, bileşen threshold tablosu, bantlar; geçmiş veriyle önizleme | Skorların anlamını değiştirir; önce önizleyin |
| MCP Servers | Connector ekleme, bağlantı testi, tool keşfi ve onayı | Yanlış adres ya da token agent'ı veri kaynağından koparır |
| LLM Providers | Görev profilleri (chat, RCA), model, token sınırı, aylık bütçe, test | Model değişikliği yanıt kalitesini ve maliyeti etkiler |
| Observability | LangSmith ve izleme ayarları | Tracing açıkken maskelenmiş veri LangSmith'e gider |
| Notifications | Slack bildirimi | – |
| Retention & Memory | Saklama süreleri, checkpoint ve memory yönetimi | Süreyi kısaltmak eski kayıtları siler |
| Security & Governance | Oturum, parola ve audit ayarları; permission matrisi; güvenlik olayları | – |
| Users & API Keys | Kullanıcılar, roller, API anahtarları (yalnız Yönetici görür) | Yönetici rolü tüm yetkileri verir |

![Settings: LLM Providers](assets/screenshots/settings-llm-providers.jpg)

![Settings: Scheduling](assets/screenshots/settings-scheduling.jpg)

**Nasıl çalışır:**

- Her değişiklik bir **revizyon** oluşturur ve audit'e yazılır. **Revizyonlar** düğmesiyle eski bir revizyona
  dönebilirsiniz.
- Her alanın yanında değerin kaynağı görünür: **Varsayılan**, **Admin** (arayüzden değiştirilmiş) ya da ortam
  değişkeni. Öncelik: deployment lock › admin › ortam değişkeni › varsayılan.
- "Sonraki tur" etiketli alanlar bir sonraki iş periyodunda geçerli olur; yeniden başlatma gerekmez.
- Secret'lar girildikten sonra gösterilmez; yalnız referans olarak (`env:…` ya da `secret:…`) görünür.

**Model yönetimi:** Üst bardaki **LLM** seçimi (Yönetici) gömülü SRE Agent'ın modelini bir sonraki run'dan itibaren
değiştirir ve profildeki modeli ezer; "Otomatik" seçeneği profile ya da ortam değişkenine döner. Custom agent'lar
Agent Builder'daki kendi model ayarını kullanır. Açık bir fallback zinciri yoktur; başka provider'a geçilmez.

Ayrıntı: [settings.md](platform/settings.md).

## 24. Guardrails

**Amaç:** Agent'ın girdisini, tool çağrılarını, memory işlemlerini ve çıktısını denetleyen güvenlik kurallarını
izlemek ve yönetmek.
**Erişim:** Menü › Security & Governance › **Guardrails**.

![Guardrails genel görünüm](assets/screenshots/guardrails-overview.jpg)

![Guardrails policy listesi](assets/screenshots/guardrails-policies.jpg)

| Sekme | İçerik |
|---|---|
| Overview | Değerlendirme, ihlal, engellenen, maskelenen, uyarı, onay bekleyen sayıları; karar ve gecikme grafikleri |
| Policies | Policy listesi: kategori, mod, aksiyon, severity, kapsam, sürüm. "Effective policy" görünümü geçerli sonucu gösterir |
| Evaluation Logs | Tek tek değerlendirmeler; ayrıntıda Özet, Before / After, JSON |
| Violations | İhlaller; durum ve atama |
| Policy Tester | Bir girdiyi policy'lere karşı canlıya almadan deneme (tool ve LLM çağrılmaz) |
| Human Approvals | Onay gerektiren kararlar |
| Analytics | Policy bazında eğilimler; monitor ve enforce karşılaştırması |
| Settings | Genel ayarlar ve kill switch |

**Bilinmesi gerekenler:**

- Kararı sabit kurallar verir; dil modeli vermez. Platform 48 yerleşik policy ile gelir.
- Kilit simgeli policy'ler zorunludur ve `enforce` modundan çıkarılamaz.
- **Modlar:** `monitor` yalnız kaydeder, `enforce` uygular. Yeni bir policy'yi önce `monitor` modunda izlemek
  güvenlidir. Kapalı ya da `monitor` modundaki bir policy ilgili ekranlarda uyarıyla belirtilir.
- **Kill switch** tüm agent çalıştırmalarını durdurur; yalnız Yönetici kullanır.
- **Risk:** Zorunlu olmayan bir policy'yi kapatmak ilgili korumayı kaldırır; değişiklikler sürümlenir ve geri
  alınabilir.

Ayrıntı: [docs/platform/guardrails/](platform/guardrails/).

## 25. Hesabım

**Erişim:** Sağ üstte kullanıcı adınıza tıklayın.

Parolanızı değiştirir (değişiklikten sonra diğer oturumlar kapatılır), aktif oturumlarınızı görür ve sonlandırır,
rolünüzün yetkilerini görüntülersiniz.

## 26. Chaos Controller (laboratuvar)

Chaos Controller SRE platformunun bir ekranı **değildir**; laboratuvarın ayrı bir uygulamasıdır. Agent'ın analiz
edeceği gerçek arızaları üretmek için kullanılır.

**Erişim:** `http://<host>:8080/ui/` (ayrı kullanıcı adı ve parola; varsayılan olarak yalnız `127.0.0.1` adresine
bağlıdır).

| Ekran | Amaç |
|---|---|
| Overview | Servislerin ve veritabanının anlık durumu |
| Library | 10 hazır senaryo (S01, S02, S04, S05, S06, S09, S10, S12, S14, S16); hepsi paylaşılan PostgreSQL'de yük oluşturur: lock, connection, DB CPU, DB I/O ve WAL, vacuum |
| Builder | Senaryo, başlatan uygulama, hedefler ve yoğunluk seçerek deney oluşturma |
| Live | Çalışan deneyin canlı metrikleri ve durdurma |
| History | Geçmiş deneyler ve raporları |

**Tipik kullanım:**

1. Library'den bir senaryo seçin (örnek: S02 Row lock contention).
2. Başlatan uygulamayı ve yoğunluğu seçip deneyi başlatın.
3. Live ekranında etkiyi izleyin.
4. SRE platformunda AI Danışma'ya "Son 15 dakikada ne oldu?" diye sorun ya da watch'ın incident açmasını bekleyin.
5. Deney bittikten sonra Chaos raporundaki beklenen etkiyi agent'ın bulgusuyla karşılaştırın.

Agent hangi senaryonun çalıştığını bilmez; yalnız telemetriyi görür. Bu ekranların görüntüsü bu dokümantasyonda yer
almıyor ([neden](SCREENSHOTS.md#eksik-ekran-görüntüleri)).

Ayrıntı: [chaos-v2-architecture.md](lab/chaos-v2-architecture.md).

## 27. Sık karşılaşılan durumlar

| Durum | Anlamı | Yapılacak |
|---|---|---|
| Yanıtta "veri yok" ya da düşük data coverage | Bazı signal'lar ölçülemedi | İnceleme › Evidence sekmesinde veri durumlarına, MCP Çağrıları'nda boş ya da hatalı query'lere bakın |
| Risk score görünmüyor | Ölçülebilen veri skor için yetersiz | Telemetri kaynağını kontrol edin |
| Mechanism "açıklanamayan" | Etki var ama katalogdaki kurallardan hiçbiri tutmadı | Evidence'ı elle inceleyin; agent neden uydurmaz |
| Yanıt kısa ve şablon gibi | LLM kapalı ya da ulaşılamıyor; deterministik metin | Settings › LLM Providers'ta profili test edin |
| Üst barda "LLM hata veriyor" | Son LLM çağrıları hata ile bitti (kredi, API key, rate limit, timeout) | Uyarıya tıklayıp Context Windows'ta hatayı görün; API key ve bakiyeyi kontrol edin |
| "Dakikada en fazla N çalıştırma" hatası | Hız sınırı | Bir dakika bekleyin |
| Menüde bir ekran yok | Rolünüz yetmiyor | Yöneticiden rol isteyin |
| Yanıt engellendi | Bir guardrail policy'si devreye girdi | Guardrails › Violations'ta ayrıntıya bakın |
| Kimlik arama sonuç vermiyor | Kimlik eksik kopyalanmış, kayıt silinmiş ya da başkasının danışmasına ait | Kimliği tam kopyalayın |
| Üst barda Dynatrace MCP sarı | MCP yapılandırılmamış | Settings › MCP Servers'ta connector ekleyin ve bağlantıyı test edin |
| "Yeni bir sürüm yayınlandı" bildirimi | Arayüz güncellendi | **Yenile**'ye basın |

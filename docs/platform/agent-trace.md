# Agent Trace sayfası

Ana menü › Platform › **Agent Trace** (`/agent-trace`, detay `/agent-trace/<run_id>`). Bir agent çalıştırmasının
LangGraph node / state / stream olaylarını, LLM çağrılarını ve Pydantic doğrulamasını tek zaman çizelgesinde gösterir.
LangSmith'ten bağımsızdır: LangSmith'e allowlist gider, burada platform DB'sinde **maskeli** tam kopya tutulur.

## 1. Mimari

| Katman | Dosya | Görev |
|---|---|---|
| Kaydedici (DB'siz) | `sre-agent/src/airlab_agent/agent_trace.py` | `TraceRecorder`, `AgentTraceCallback`, `TracedChatAnthropic`, `safe_copy`, `state_diff` |
| Graph entegrasyonu | `graph.py` `run_analysis(trace_recorder=…)`, `chat.py` `_run_graph` | Kaydedici varsa `stream_mode=["updates","debug"]`; yoksa davranış aynı (`invoke` / `ainvoke`) |
| Kalıcı kayıt | `sre_platform/services/agent_trace.py` | Thread-safe kuyruk → 0.3 sn'de bir toplu insert; `finish` kalan her şeyi yazar |
| Şema | migration `0014_agent_trace.py` | `sre.agent_trace_runs`, `sre.agent_trace_events` |
| API | `sre_platform/api/routes/agent_traces.py` | liste, detay, olay, node çalıştırması, LLM çağrısı, SSE |
| UI | `frontend/src/pages/AgentTracePage.tsx`, `components/JsonView.tsx` | liste, zaman çizelgesi, Before/After/Node Update/Diff, LLM/Pydantic panelleri |

Run türleri: `analysis` (investigation; `run_id` = investigation `run_id`) ve `chat_turn` (`chat-<kullanıcı mesajı id>`;
sürdürülen tur `-a<n>` ekiyle yeni girişim). Sohbet turunda başlayan analiz, `parent_run_id` ile sohbet run'ına bağlanır.

## 2. Hangi veri hangi katmandan

| Görünen veri | Kaynak | Not |
|---|---|---|
| State In (Before) | LangGraph `debug` stream `task.payload.input` | Node'a verilen gerçek girdi |
| Node Update | `debug` `task_result.payload.result` | Node'un döndürdüğü değer (reducer öncesi) |
| State Out (After) | `debug` `checkpoint.payload.values` | Graph adımı sonu, reducer'lar uygulanmış. Paralel adımda **"Bu adımın birleşik state'i"** |
| Geçiş | `checkpoint.payload.next` | Gözlemlenen sonraki node'lar |
| Routing kararı | Koşullu kenar fonksiyonunun callback çıktısı (`needs_extra`, `after_route`) | Node run'ının çocuğu, `seq:step` etiketli zincir |
| Node fonksiyonu | Graph kurulurken `register_node_functions` ile kaydedilen tanım | `node_start.node_function` = ad, qualname, modül, dosya (modül adından; mutlak yol yok), satır. Sarmalayıcılar açılır. Koşullu kenar için `routing.function_ref` |
| Stream olayları | `updates` + `debug` chunk'ları (mode, namespace, tür) | Payload tekrar edilmez; `data_ref` hangi kayda karşılık geldiğini söyler |
| LLM Request (Framework payload) | `on_chat_model_start`: roller + mesajlar, invocation params, structured output şeması | |
| Provider Request (Provider payload) | `TracedChatAnthropic._get_request_payload` dönüşü | API anahtarı client'tadır, payload'da yoktur |
| LLM Response (Framework) | `on_llm_end`: mesaj, tool_calls, finish_reason, usage | |
| Provider Response | `TracedChatAnthropic._format_output` girdisi (`Message.model_dump`) | Yalnız streaming olmayan çağrı |
| Streaming chunk'ları | `on_llm_new_token` | Sıralı, en fazla 400 chunk; fazlası sayılır |
| Parser Input / Validated Output | `PydanticOutputParser` runnable'ının callback girdi/çıktısı | `with_structured_output(..., method="json_schema")` |
| Validation Error | Parser hatasının exception zincirindeki `pydantic.ValidationError.errors()` | Alan yolu (`loc`) korunur; sonraki retry/fallback bağlantısı |
| Fallback | Açık işaret (`agent_trace.mark`) | Sohbet yönlendirmesi LLM'den kural tabanlıya düştüğünde |
| Fonksiyon çağrısı (`fn_call`) | `@traced` dekoratörü (`airlab_agent.agent_trace.traced`) | Çağrı bitince tek olay: ad, tanım yeri, süre, sonuç, iç içe derinlik, başlangıç anı, girdi / çıktı **özeti**. `kind="tool"`: MCP `execute_dql` |
| İlgili kayıt sayıları | `GET /api/agent-traces/{run_id}` yanıtında `run.related` ve `children[].related` | Guardrail değerlendirmesi ve memory işlemi node başına, middleware kaydı run başına sayılır |

## 3. Kaydedilemeyen / gözlemlenemeyen veri

* **Streaming çağrının sağlayıcı yanıtı** (sohbet cevabı `answer`): sağlayıcı SSE olayları tek JSON oluşturmaz →
  "Kaydedilemedi"; Framework chunk'ları kaydedilir.
* **SDK içi HTTP retry'leri** (anthropic client `max_retries`): görünmez; uygulama düzeyindeki retry'ler ayrı deneme
  numarasıyla görünür.
* **Sahte / sağlayıcı dışı model** (testlerdeki `FakePort`, kural tabanlı yönlendirme): LLM olayı yoktur.
* **Routing**: koşullu kenar fonksiyonu callback üretmezse (ör. sabit kenar) yalnız `next` gösterilir; kaynak node'un
  kararı "Gözlemlenemedi" değildir, geçişin kendisi gözlemlenir.
* **Ham telemetri** (`results.*.records`): bilinçli olarak kopyalanmaz → `{_records_omitted, count, fields}`.
  MCP Çağrıları sayfasıyla aynı karar; agent'ın gerçek state'i değişmez.

## 4. Maskeleme ve boyut

`safe_copy` olay oluşturulurken (depoya, canlı yayına ve loga ulaşmadan önce) çalışır ve **kopya** üzerinde çalışır:

1. JSON'a çevirme (mesajlar, Pydantic modelleri, tarih),
2. ham telemetri `records` → özet,
3. hassas anahtar adları (`authorization`, `api_key`, `password`, `secret`, `token`, `cookie`…) → `***`,
4. `dql` / `dqlQueryString` → DQL şablonu (değerler `"…"`),
5. tüm stringlerde mevcut redaksiyon kuralları (`redact(…, "trace")`: Dynatrace/Anthropic/LangSmith token, JWT, private
   key, bearer, PII),
6. boyut sınırı yoktur: olay payload'ı kırpılmaz (`safe_copy(limit=False)`). Derinlik sınırı (14) ve streaming chunk
   kaydı sınırı (400) geçerlidir.

Maskeleme hatası olursa veri **yazılmaz** (`_capture_failed`), olay sayılır. UI'daki "kopyala" sunucudaki maskeli JSON'u
kopyalar.

## 5. Kararlılık

* Kayıt/maskeleme/yazma hatası agent'ı durdurmaz; `capture_errors` ve `lost_events` run satırında, log satırında
  yalnız run, sıra aralığı ve hata tipi (payload yok).
* `sequence` kaydedicide kilitle verilir (paralel node'larda da boşluksuz, kararlı).
* Kayıt kapalı: `SRE_AGENT_TRACE=0`.
* Kayıt durumu: `complete`, `truncated` (kırpılmış payload), `partial` (kayıp olay / yakalama hatası / yarıda kalma),
  `failed` (hiç olay yazılamadı), `none` (kayıt öncesinden kalma çalıştırma: "Bu çalıştırma için trace verisi
  kaydedilmemiş").
* `running` kalan run 3 saat sonra "yarıda kaldı" gösterilir (backend ve worker ayrı süreçler olduğu için açılışta toplu
  işaretleme yapılmaz).

## 6. API ve yetki

Tümü `observability:read` (SRE / admin). `chat_turn` run'ları konuşma gibi yalnız sahibine ve admin'e açıktır
(yetkisiz → 404); analiz run'ları investigation'lar gibi ekip geneli.

| Uç | İçerik |
|---|---|
| `GET /api/agent-traces` | Liste (kayıtlı run'lar + trace'i olmayan investigation'lar `recorded:false`), filtre: kind, status, trigger, q, recorded |
| `GET /api/agent-traces/{run_id}` | Run, olay metadata'sı (payload'sız), alt/üst run, LangSmith linki |
| `GET …/events/{event_id}` | Tek olayın maskeli payload'ı |
| `GET …/node-execs/{exec_id}` | Before / Node Update / After / Diff / geçişler |
| `GET …/calls/{call_id}` | LLM çağrısı + bağlı parser olayları; validation error'da `followup` (retry / fallback / yok) |
| `GET …/stream` | SSE; `id` = sequence, `Last-Event-ID` ile kaldığı yerden; run bitince `trace_done` |

Canlı takip, sohbetteki mevcut SSE istemcisini (`services/sse.ts` `streamRun`) kullanır; yeniden bağlanmada tekrar gelen
olaylar `seq` ve `event_id` ile elenir. Bitmiş trace sayfa yenilenince DB'den yeniden açılır.

## 7. Saklama

Retention kuralı `agent_trace_runs`: LLM Monitoring süresi (`llm_runs_days`); olaylar `ON DELETE CASCADE`. Investigation
silinince analiz trace'i de silinir.

## 8. Deploy ve geri alma

Migration 0014 yalnız iki yeni tablo ekler (mevcut veriye dokunmaz). Geri alma: `alembic downgrade 0013` + önceki imaj.

## 9. Arayüz notları (2026-11-28)

* **Özel agent çalıştırmaları**: listede ve detayda agent adı (`agent_name`) ve girdi (`title`, `agent_runs.inputs`) gösterilir;
  detay yanıtındaki `run.nodes` (node kimliği → etiket, tür) ile adımlar tasarımdaki adlarıyla listelenir.
* **Token**: olay özetine `input_tokens` / `output_tokens` eklenir (LLM Response); başlık kartı toplamı, adım satırı çağrı
  başına değeri gösterir.
* **Atlanan adım**: bilinen koşullu kenarlarda (`after_route`, `needs_extra`) karar sonraki node'u seçtiyse aradaki
  node'lar adım listesinde "atlandı" notuyla görünür; neden `node_update.extra_decision.reason` özetinden gelir.
* **Hata sayısı**: aynı hatanın zincirleme olayları (node içi hata → Node Update → Run bitti) tek sayılır.
* **LLM çağrısı**: istek varsayılan olarak "Mesajlar" (rol başlıklı düz metin) görünümünde açılır; JSON görünümü yanındadır.
* **Tüm olaylar**: "Tümü" filtresinde stream olayları gizlidir (sayısı gösterilir); LangGraph'ın -1 / 0 adımları
  "Graph başlangıcı" başlığında toplanır.
* **Klavye**: adım listesinde ↑ / ↓ önceki / sonraki adım, Esc ya da "Özete dön" seçimi kaldırır.

## 10. Oturum: aynı sohbetin turları tek sayfada (2026-11-28)

Aynı sohbette (conversation) sorulan her soru ayrı bir trace run'ıdır (`chat_turn`); kayıt yapısı değişmedi. Arayüz bu turları tek oturum olarak gösterir:

- **Liste:** Bir sohbetin turları tek satırdır. Satır ilk turdur; yanında tur sayısı (`N tur`) ve son turun zamanı görünür. Sıralama son tura göredir (en son soru sorulan sohbet üstte). Sohbeti olmayan çalıştırmalar (manuel / zamanlanmış analiz, zamanlanmış özel agent) eskisi gibi tek başına satırdır.
- **Detay:** Sayfanın üstünde "Bu sohbetteki turlar" şeridi vardır; her tur bir sekmedir (sıra, soru, zaman, süre, durum). Sekmeye tıklanınca o turun adımları aynı sayfada açılır. Hangi turdan girilirse girilsin şerit aynıdır.
- **Filtre ve arama:** Tür, durum, tetikleyici ya da metin filtresi verildiğinde liste gruplanmaz; filtre tek tek turlara uygulanır (ör. ikinci turun sorusu aranabilir). Satırdaki `N tur` etiketi yine görünür ve detayda şerit aynıdır.

API: `GET /api/agent-traces` yanıtında `session_count`, `session_last_at` ve `grouped` alanları; `group=false` gruplamayı kapatır. `GET /api/agent-traces/{key}` yanıtında `session` (aynı sohbetteki üst düzey çalıştırmalar, başlangıç sırasıyla). Oturum anahtarı `conversation_id`, yoksa `investigation_id`'dir; görünürlük kuralı aynıdır (sohbet turunu yalnız sahibi ve admin görür).

## 11. Adım satırında fonksiyon, LLM ve karar (2026-11-30)

Adım listesindeki her satır, node'un altında şunları gösterir:

- **Fonksiyon:** node'un çalıştırdığı Python fonksiyonu ve yeri (ör. `collect()` `airlab_agent/graph.py:212`). Aynı bilgi node detay panelinin başında da vardır. Analiz graph'ında guardrail sarmalayıcısı değil asıl node fonksiyonu, özel agent'ta node türünün işleyicisi (`AgentEngine.n_llm` gibi) gösterilir.
- **LLM çağrıları:** her çağrı ayrı satırdır: görev adı, model, girdi / çıktı token ve süre. Yanıtı henüz gelmeyen çağrıda "yanıt bekleniyor", hata ile biten çağrıda "hata" yazar.
- **Karar:** adımdan sonraki node'u bir koşullu kenar seçtiyse `karar: needs_extra() → explain` satırı görünür; tıklanınca routing olayı açılır. Atlanan node notu eskisi gibi ayrıca gösterilir.

Fonksiyon bilgisi kayıt sırasında yazılır; bu değişiklikten önceki run'larda satır görünmez. Yeni graph eklendiğinde `register_node_functions(<kaydedicinin graph adı>, {node: fonksiyon}, {karar_adı: fonksiyon})` çağrılmalıdır; çağrılmazsa yalnız fonksiyon satırı eksik kalır. Şema değişmedi (bilgi olay payload'ındadır).

## 12. Graph geçişi, node içi fonksiyonlar ve ilgili kayıtlar (2026-11-30)

**Graph geçişi.** Danışma turunun başlattığı analiz, `investigate` adımının içinde gösterilir. Bloğun başlığında hangi graph'tan hangisine geçildiği (`graph geçişi chat-turn → airlab-sre-analysis`), sonunda dönüş satırı (`dönüş → chat-turn`) yazar. Graph adı run kaydındaki `graph` alanıdır.

**Node içi fonksiyon çağrıları.** `@traced` ile işaretlenen fonksiyonlar, çağrıldıkları node'un altında listelenir:

| Node | İşaretli fonksiyonlar |
|---|---|
| plan | `window_list` |
| collect, extra_evidence | `build_queries`, `mcp.run_many`, her DQL için `execute_dql` (MCP) |
| analyze | `extract`, `assess_quality`, `score_all`, `detect`, `alternatives` |
| explain | `deterministic_explanation` (LLM çağrısı ayrı satırdadır) |
| finalize | `report.build`, `report.save` |
| route, investigate, recall, respond (danışma) | `heuristic_route`, `resolve_window`, `memory.recall`, `suggestions_for` |

- Satırlar başlangıç anına göre sıralanır; iç çağrılar girintilidir. Art arda gelen aynı çağrılar tek satırda toplanır (`execute_dql() ×14`, yanında en uzun çağrının süresi); satır açılınca çağrılar signal adıyla listelenir.
- Olayda girdi ve çıktının **özeti** vardır, içeriği yoktur: skaler değer aynen, koleksiyonda tür ve uzunluk (dict'te ilk 20 anahtar), nesnede yalnız tür adı. İçerik gerekiyorsa node'un State In / Node Update kaydına bakılır. Özet de diğer olaylar gibi maskelenir (hassas parametre adları `***`, `dql` şablona çevrilir).
- Run başına en fazla 400 `@traced` çağrı olayı yazılır (otomatik satırların sınırı ayrıdır, 13. bölüm); fazlası `run_end.fn_dropped` alanında sayılır.
- Kaydedici yokken (`SRE_AGENT_TRACE=0`, testler, CLI dışı kullanım) dekoratör fonksiyonu aynen çağırır.
- Proje fonksiyonları kendiliğinden listelenir (13. bölüm). Çağrıları tek tek ve girdi özetiyle görmek için tanımına `@traced()` eklenir (dış sisteme giden çağrıda `@traced("ad", kind="tool")`). Dekoratör yalnız etkin kaydedicinin bağlamında çalışır; ayrı bir thread'e taşınan iş, bağlam kopyalanmadıysa görünmez.
- "Tüm olaylar" görünümünde **Fonksiyon** filtresi yalnız bu olayları gösterir.

**İlgili kayıtlar.** Adım satırında o node'daki guardrail değerlendirmesi (durdurma ve maskeleme sayısıyla) ve memory işlemi sayısı görünür; bağlantılar Guardrails › Kayıtlar (`?tab=logs&run_id=`) ve Agent Memory sayfalarını açar. Middleware kayıtlarında node bilgisi olmadığı için sayı başlık kartında run düzeyindedir (`/agent-middleware?run_id=`). MCP çağrıları `execute_dql` satırlarıdır; ham kayıt MCP Çağrıları sayfasındadır.

Şema değişmedi: `fn_call` yeni bir `event_type` değeridir, sayılar mevcut tablolardan okunur. Bu değişiklikten önceki run'larda fonksiyon satırları yoktur.

## 13. Node içinde çalışan tüm fonksiyonlar (2026-11-30)

12. bölümdeki liste yalnız `@traced` ile işaretli fonksiyonları gösteriyordu. Artık node çalışırken **proje kodundaki her fonksiyon çağrısı** yakalanır; işaret koymak gerekmez.

**Nasıl yakalanır.** Kaydedici Python'un `sys.monitoring` arayüzünü kullanır (Python 3.12+). Yalnız `airlab_agent/` ve `sre_platform/` altındaki dosyalar izlenir; kütüphane kodu (LangGraph, httpx, pydantic …) ilk çağrısında kapatılır. Şunlar listeye girmez: node'un kendi fonksiyonu (adım başlığında zaten yazar), kaydın kendi kodu (`agent_trace.py` ve olay yazılırken çağrılan maskeleme), `lambda` ve comprehension gövdeleri.

**Ne yazılır.** Çağrılar tek tek yazılmaz. Her **çağrı yolu** (üst fonksiyon → fonksiyon) için bir `fn_call` olayı vardır:

| Alan | Anlamı |
|---|---|
| `auto: true` | Otomatik yakalanan satır |
| `sort` | Ağaçtaki yol (`0000.0005.0006`); arayüz satırları bu sırayla dizer |
| `depth` | Düzey (1 = node'un doğrudan çağırdığı) |
| `count` | Bu yoldan kaç çağrı yapıldı |
| `total_ms`, `max_ms` | Toplam ve en uzun çağrı süresi. Async fonksiyonda süre, beklemede geçen zamanı da kapsar |
| `failed` | Hata ile çıkan çağrı sayısı |
| `fn` | Ad (`Sınıf.metot`), dosya, satır |

Aynı fonksiyon farklı üstlerin altında ayrı satırdır. Girdi ve çıktı kaydedilmez. Olaylar node biterken (`node_end`'den önce) ağaç sırasıyla yazılır.

**`@traced` ne işe yarar.** İşaretli fonksiyonlar aynı ağaçta yer alır ama **çağrı başına** ayrı olay yazar ve girdi / çıktı özetini taşır (ör. her DQL sorgusu signal adıyla). Bir fonksiyonun çağrılarını tek tek görmek gerekiyorsa işaretlenir; yalnız listede görünmesi için gerekmez.

**Arayüz.** Adımın altında çağrı ağacı vardır. Başlangıçta bütün dallar kapalıdır ve yalnız node'un doğrudan çağırdıkları görünür; satırın solundaki `+` dalı açar, `−` kapatır, **tümünü aç** / **tümünü kapat** hepsine uygulanır. Birden çok kez çağrılan satırda `×N` ve toplam süre yazar (1 ms'nin altı `<1 ms`).

**Sınırlar ve maliyet.**

- Node yürütmesi başına en fazla 600 çağrı yolu tutulur; fazlası `run_end.fn_dropped` alanında sayılır. `run_end.fn_paths` yazılan satır sayısıdır.
- Ölçülen ek süre: kayıt açıkken proje fonksiyonu çağrısı başına yaklaşık 3 µs. Etkin kaydedici yokken izleme kapalıdır ve ek süre yoktur.
- `SRE_AGENT_TRACE_FUNCS=0` otomatik yakalamayı kapatır; `@traced` olayları yazılmaya devam eder.
- Kaydedicinin bağlamı taşınmayan bir thread'de çalışan kod görünmez (12. bölümdeki kısıt aynen geçerlidir).

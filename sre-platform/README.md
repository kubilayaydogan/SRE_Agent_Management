# SRE Agent Management Platform

Python SRE Agent'ın ([`sre-agent/`](../sre-agent/), Dynatrace Remote MCP üzerinden salt okunur analiz) üstüne kurulan çok
kullanıcılı operasyon platformu: kalıcı PostgreSQL kaydı, FastAPI backend, SSE ile canlı agent adımları, React arayüz,
incident / RCA / bilgi bankası / onay akışları, sürekli izleme (watch), zamanlanmış kontroller ve agent'ın her adımını
gösteren gözlem ekranları.

Bu dosya platformun iç yapısını özetler. Kurulum, kullanım ve mimari için ana dokümanlar:
[Kurulum Kılavuzu](../docs/INSTALLATION.md) · [Kullanıcı Kılavuzu](../docs/USER_GUIDE.md) ·
[Teknik Mimari](../docs/TECHNICAL_ARCHITECTURE.md) · [Agent Mimarisi](../docs/AGENT_ARCHITECTURE.md) ·
[Çalışma Akışları](../docs/WORKFLOWS.md)

Agent çekirdeği **yeniden yazılmadı**: signal kataloğu, scoring, attribution ve analiz graph'ı `airlab_agent`
paketinden aynen kullanılır. Platform; sohbet graph'ını, kalıcılığı, memory'yi, Agent Builder'ı ve yönetim katmanını
ekler.

## Mimari

```
tarayıcı ──:8090──► sre-frontend (nginx: SPA + /api reverse proxy, SSE ara belleksiz)
                         │
                         ▼
                    sre-backend (FastAPI, tek uvicorn worker) ──► Dynatrace Remote MCP (execute-dql)
                         │      └─ ChatOrchestrator → InvestigationRunner → airlab_agent.run_analysis ──► Claude
                         ▼
                    sre-postgres (ağ: airlab-sre-data, internal; port yayımlanmaz)
                         ▲
                    sre-worker (iş kiralama: FOR UPDATE SKIP LOCKED + lease)
                         ├─ watch          60 sn — airlab_agent.watch durum makinesi, durum PG'de → incident + inceleme
                         ├─ health-check   15 dk — tam analiz → inceleme (yüksek / kritik → incident)
                         ├─ agent_run      kullanıcı tanımlı — yayımlanmış custom agent schedule'ları
                         ├─ retention      1 sa  — eski kayıtlar, süresi dolan onaylar
                         ├─ langsmith-sync 5 dk  — LLM çalışma özetleri (anahtar varsa)
                         └─ security-ops   60 sn — güvenlik olayları (ayar açıksa)
```

- **Agent salt okunurdur.** Değişiklik gerektiren her adım (SQL_WRITE, RESTART, DB_CONFIG, INFRA) onay talebi olarak
  açılır; agent hiçbir şeyi uygulamaz (human-in-the-loop).
- **Sahte veri yok.** Dynatrace boş dönerse arayüz "veri yok" gösterir; evidence satırı `EMPTY` / `UNAVAILABLE` kalır.
- **Model karar vermez.** Risk score ve mechanism kuralla hesaplanır; LLM soruyu yorumlar ve yanıtı yazar.
- Roller: `viewer` (okur) < `sre` (agent çalıştırma, incident, feedback, gözlem ekranları) < `admin` (ayarlar,
  kullanıcılar, onay kararı, yayımlama). Rotalar rol yerine permission ister
  ([`security/permissions.py`](backend/sre_platform/security/permissions.py)).

## Dizinler

| Yol | İçerik |
|---|---|
| `backend/sre_platform/api/` | FastAPI uygulaması, şemalar, rotalar (`routes/`) |
| `backend/sre_platform/agent/` | Runtime, `ChatOrchestrator` (sohbet graph'ı), `InvestigationRunner`, prompt'lar |
| `backend/sre_platform/services/` | SSE run kaydı, RCA üretimi, telemetri özeti, `watch_pg`, model seçimi, `agent_eval` (Agent Evaluation), `run_links` (kimlik arama), Slack, LangSmith senkronu |
| `backend/sre_platform/builder/` | Agent Builder: tanım şeması, doğrulama, derleme ve çalıştırma motoru, import / export |
| `backend/sre_platform/memory/` | Agent memory: kayıtlar, retrieval pipeline'ı, policy, SQL kaydı |
| `backend/sre_platform/middleware/`, `guardrails/`, `context_window/` | Agent harness'in kalıcılık ve API katmanı (motorlar `sre-agent` içindedir) |
| `backend/sre_platform/settings/` | Settings bölümleri, connector'lar, LLM profilleri, şifreli secret deposu, ağ koruması |
| `backend/sre_platform/security/` | Kimlik doğrulama, oturumlar, permission'lar, audit |
| `backend/sre_platform/db/` | SQLAlchemy modelleri, Alembic migration'ları (`migrations/versions/0001` – `0019`), async oturum |
| `backend/sre_platform/repositories/` | Tablo başına veri erişimi (incident durum makinesi, dedup, iş kiralama …) |
| `backend/sre_platform/worker.py` | Zamanlanmış işler |
| `backend/sre_platform/seed/` | Bilgi bankası başlangıç kayıtları (6 bilinen sorun, 5 runbook) ve eski rapor içe aktarımı |
| `backend/tests/` | API ve servis testleri |
| `frontend/src/pages/` | Ekranlar: Overview, Nasıl çalışır, AI Danışma, İncelemeler, Agent Activity, RCA, Evidence, Incident'lar, Onaylar, Bilgi bankası, Kimlik arama, Agent Evaluation, Agent Trace, LLM Monitoring, MCP Çağrıları, Context Windows, Agent Memory, Agent Middleware, Agent Builder, Settings, Guardrails, Hesabım |
| `frontend/src/features/`, `components/`, `services/` | Ekran parçaları, ortak bileşenler, API ve SSE istemcisi |
| `../app-vm/docker-compose.yml` | `platform` profili: sre-postgres, sre-migrate, sre-backend, sre-worker, sre-frontend |
| `.env.example` | Tüm `SRE_*` değişkenleri ve varsayılanları |

## Veritabanı

Tek PostgreSQL 17 veritabanı, iki şema: `sre` (uygulama tabloları; Alembic `0001` – `0019`) ve `langgraph`
(checkpointer ve Store; `sre-platform migrate` kurar). Tablo grupları:
[Teknik Mimari › Veri katmanı](../docs/TECHNICAL_ARCHITECTURE.md#6-veri-katmanı).

## API

Hepsi `/api` altındadır. `health`, `ready` ve `auth/login` dışındaki uçlar oturum token'ı (JWT) ya da API anahtarı
ister.

| Alan | Uç noktalar |
|---|---|
| Sistem | `GET health`, `GET ready` (şema sürümü), `GET system/info`, `GET/PUT system/llm-model` (üst bar model seçimi) |
| Kimlik | `POST auth/login`, `POST auth/logout`, `GET auth/me`, `GET auth/permissions`, `POST auth/password`, `GET auth/sessions`, `DELETE auth/sessions/{sid}`, `POST auth/sessions/revoke-others` |
| Kullanıcılar ve anahtarlar | `GET/POST users`, `PATCH users/{id}`, `GET users/{id}/sessions`, `POST users/{id}/sessions/revoke`, `GET/POST api-keys`, `DELETE api-keys/{id}` |
| Katalog | `GET applications`, `GET applications/{id}/health`, `GET applications/{id}/metrics`, `GET dashboard/summary` |
| Agent | `POST agent/chat` (202), `POST agent/investigate`, `GET agent/stream/{run_id}` (SSE, `Last-Event-ID`), `GET agent/runs[/{id}]`, run iptali |
| Danışma | `GET/POST conversations`, `GET/PATCH conversations/{id}`, `GET conversations/{id}/messages`, `POST conversations/{id}/resume`, `GET conversations/{id}/memory`, `DELETE conversations/{id}/memory/focus` |
| İnceleme | `GET investigations`, `GET investigations/{id}` + `/trace` `/evidence` `/tools` `/similar` `/recommendations` `/feedback` |
| Evidence | `GET evidence` (kimlik, sinyal ya da özetle arama) |
| Incident | `GET/POST incidents`, `GET incidents/counts`, `GET/PATCH incidents/{id}`, `POST incidents/{id}/notes`, `POST incidents/{id}/investigations` |
| RCA | `GET rca`, `POST rca/{inv_id}/generate`, `GET rca/{id}`, `GET rca/{id}/markdown` |
| Feedback | `POST feedback`, `GET feedback/summary` |
| Bilgi bankası | `GET/POST known-issues`, `GET known-issues/{id}`, `GET/POST runbooks`, `GET runbooks/{id}` |
| Onay | `GET/POST approvals`, `POST approvals/{id}/decision`, `POST approvals/{id}/cancel` |
| İşler | `GET jobs`, `GET jobs/runs`, `POST jobs/{name}/enabled` |
| Gözlem | `GET agent-traces` (+ `/{key}`, olay, node ve çağrı ayrıntıları, `/stream`), `GET mcp-calls` (+ `/facets`, `/{id}`), `context-windows/*`, `GET observability/llm` |
| Kimlik arama | `GET id-lookup?q=<kimlik>` |
| Agent Evaluation | `GET evaluations`, `GET evaluations/{run_id}`, `POST evaluations/run` |
| Agent harness | `memory/*`, `middleware/*`, `guardrails/*` |
| Agent Builder | `agents/*` (taslak, doğrulama, yayım, sürüm, test, schedule, import / export) |
| Settings | `settings/*` (bölümler, revizyon ve rollback, connector'lar, LLM profilleri, secret'lar, zamanlama, risk önizleme, audit, güvenlik) — ayrıntı: [settings.md](../docs/platform/settings.md) |

Kesin uç listesi kaynak dosyalardadır: [`backend/sre_platform/api/routes/`](backend/sre_platform/api/routes/).
OpenAPI varsayılan olarak kapalıdır; `SRE_API_DOCS=true` ile `/api/docs` ve `/api/openapi.json` açılır.

SSE olayları: `investigation_started`, `agent_thinking`, `tool_started`, `tool_completed`, `tool_failed`,
`evidence_found`, `message_delta`, `investigation_completed`, `rca_ready`, `error`, `done` (+ keepalive).

## Memory

- **Working memory:** Danışma mesajları PostgreSQL'de; LangGraph `PostgresSaver` her graph adımının state'ini saklar
  (yarıda kalan çalışma `resume` ile sürdürülür).
- **Episodic memory:** Tamamlanan incelemelerin belirti parmak izi, hipotezi ve sonucu (`sre.agent_episodes`); yeni
  analizde benzer geçmiş kayıtlar önerilir. Embedding ve vektör araması yoktur.
- **Kurumsal bilgi:** Bilinen sorunlar ve runbook'lar (başlangıç kayıtları + kullanıcı), feedback.

Ayrıntı: [agent-memory.md](../docs/platform/agent-memory.md), [docs/platform/memory/](../docs/platform/memory/).

## Kurulum

Adım adım kurulum [Kurulum Kılavuzu](../docs/INSTALLATION.md) içindedir. Özet (`app-vm/` dizininde):

```bash
docker compose --profile platform build sre-migrate sre-frontend
docker compose --profile platform up -d sre-frontend sre-worker   # sre-migrate: migration + seed, sonra servisler
```

Yardımcı komutlar:

```bash
docker compose --profile platform run --rm sre-migrate            # = sre-platform migrate --seed
docker compose exec -e SRE_NEW_USER_PASSWORD='<parola>' sre-backend sre-platform create-user <ad> sre
docker compose exec sre-worker sre-platform import-reports /legacy/reports   # kaldırılan eski agent'ın raporları (idempotent)
```

Arayüz: `http://<host>:8090`. İlk giriş `app-vm/sre-platform.env` içindeki `SRE_ADMIN_USERNAME` ve
`SRE_ADMIN_PASSWORD` ile yapılır.

Kaynak sınırları: postgres 384 MB / 0.5 CPU, backend 640 MB / 1 CPU, worker 640 MB / 0.75 CPU, frontend 96 MB.

## Geliştirme ve test

```bash
# backend (SRE_TEST_DATABASE_URL yoksa veritabanı testleri atlanır)
cd sre-platform/backend && pip install -e ../../sre-agent -e ".[test]"
SRE_TEST_DATABASE_URL='postgresql+psycopg://<kullanıcı>:<parola>@127.0.0.1:5432/<veritabanı>' pytest
# frontend
cd sre-platform/frontend && npm ci && npx tsc -b --noEmit && npx vitest run && npm run build
```

CI aynı komutları çalıştırır: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

## Slack bildirimi

Risk score'u `SRE_SLACK_RISK_THRESHOLD` (varsayılan 75, "kritik" bant) değerine eşit veya üstünde olan tamamlanmış
(veya kısmi) RCA'lar Slack'e tek mesaj olarak gider: başlık, risk / severity, mechanism, source ve etkilenen
uygulamalar, Türkiye saatiyle pencere, RCA özeti ve inceleme bağlantısı. Danışma, manuel, zamanlanmış ve watch
incelemelerinin hepsi kapsanır. Aynı inceleme bir kez bildirilir; gönderim hatası incelemeyi etkilemez ve tool
kaydında (`slack:notify`) görünür. Kurulum: Slack'te bir app oluşturup Incoming Webhook ekleyin, URL'yi
`sre-platform.env` içindeki `SRE_SLACK_WEBHOOK_URL`'ye yazın, `sre-backend` ve `sre-worker`'ı yeniden başlatın.

## LangSmith ve LLM Monitoring

- **Tracing:** Her sohbet turu tek trace'tir (`chat-turn`; run id = kullanıcı mesajının id'si). Analiz graph'ı,
  Dynatrace DQL query'leri (tool run), yanıt ve Slack bildirimi altındadır. `conversation_id` metadata'sı LangSmith
  Threads görünümünde turları birleştirir. İnceleme ayrıntısında "LangSmith'te aç" bağlantısı vardır.
- **LLM Monitoring (`/llm`, sre / admin):** Worker işi `langsmith-sync` (`SRE_LANGSMITH_SYNC_MINUTES`, varsayılan 5)
  LangSmith'ten kök trace ve LLM çağrısı özetlerini `sre.llm_runs` tablosuna çeker. Prompt ve yanıt içeriği
  **tutulmaz**; yalnız token, maliyet (LangSmith fiyat tahmini), latency, ilk token süresi, durum ve kimlikler. Ekran
  (`GET /api/observability/llm?range=24h|7d|30d`) yalnız bu tablodan okur.
- İmleç `kv['langsmith_sync']`. Yeniden doldurmak için bu anahtarı silin; sonraki tur `SRE_LANGSMITH_BACKFILL_DAYS`
  geriye gider (upsert idempotent). Kayıtlar `SRE_RETENTION_DAYS` sonra silinir.

Ayrıntı: [langsmith-tracing.md](../docs/platform/langsmith-tracing.md).

## Bilinen sınırlar

- SSE run kaydı süreç içidir → backend tek uvicorn worker; yeniden başlatmada canlı akış kesilir (inceleme kaydı
  PostgreSQL'de kalır, yarım çalışma `resume` ile sürdürülür).
- Oturum token'ı tarayıcıda `localStorage`'da tutulur. Token sunucu tarafındaki oturum kaydıyla doğrulanır; oturumlar
  Hesabım sayfasından ve yönetici tarafından sonlandırılabilir (mutlak süre varsayılan 8 saat, boşta kalma 30 dakika).
- TLS yoktur; arayüz düz HTTP ile sunulur. Erişimi `SRE_UI_BIND_IP` ile sınırlayın ya da önüne TLS sonlandıran bir
  proxy koyun.
- Benzerlik araması PostgreSQL `simple` metin araması ve belirti parmak izi eşleşmesidir (Türkçe kök bulma yok).
- Agent Evaluation sonuçları veritabanında değil, agent veri dizininde (`AGENT_DATA_DIR`) dosya olarak tutulur.
- Kategorik renk paletinde check-in ↔ baggage ayrımı renk görme farklılıklarında düşüktür; grafiklerde lejant ve
  tooltip seri adı ikincil kodlama olarak vardır.

Daha kapsamlı liste: [Teknik Mimari › Bilinen sınırlar](../docs/TECHNICAL_ARCHITECTURE.md#12-bilinen-sınırlar).

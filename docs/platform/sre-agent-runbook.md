# SRE Agent runbook (Aşama 2)

Kod: `sre-agent/` (ayrıntı `sre-agent/README.md`). Karar kaydı: `docs/lab/decisions/ADR-007-sre-agent.md`.
Ajan yalnız SRE Agent Management Platform üzerinden çalışır (ayrı komut satırı aracı/container yoktur).

## 1. Kurulum / güncelleme

`sre-platform/README.md` → Kurulum. Ajan çekirdeği `sre-migrate` imaj derlemesine dahildir:

```bash
cd /opt/airlab/app-vm
docker compose --profile platform build sre-migrate sre-frontend
docker compose --profile platform run --rm sre-migrate
docker compose --profile platform up -d sre-backend sre-worker sre-frontend
```

Bağlantı kontrolü: arayüzde sistem durumu (`GET /api/system/info`: MCP, Claude, LangSmith) ve LLM Monitoring (`/llm`).

## 2. Arıza durumları

| Belirti | Anlamı | Eylem |
|---|---|---|
| Rapor `status: partial`, kanıtlar `UNAVAILABLE` | MCP'ye ulaşılamadı. Başka kaynağa geçilmedi | Sistem durumu (`/api/system/info`). Platform token süresi/kapsamı, tenant URL'si (trial bitti mi?), APP_VM dış ağı |
| Bir sinyal `PERMISSION` | Token kapsamı eksik | Platform token'a `storage:*:read` kapsamlarını ekleyin |
| `STALE` / `EMPTY` (http, hosts, collector) | Telemetri hattı sorunlu | OneAgent, `pg-lock-collector` (`docker logs airlab-pg-lock-collector`), ingest token |
| `explanation_source: deterministik (Claude erişilemedi)` | Anthropic API'ye ulaşılamadı | Rapor yine geçerli; anahtar ve kota kontrolü |
| Watch olayında `telemetry_gap` | 5 dk boyunca o koşul için veri yok | Sıfır değil, **bilinmiyor** demektir; hattı kontrol edin |
| Watch `mcp_unavailable` | MCP kesintisi | Pencereler ilerletilmez. MCP dönünce kaçırılan pencereler (≤10) değerlendirilir |
| `app_vm_cpu` mekanizmasında `self_is_source: true` | Agent'ın kendi CPU tüketimi artışın kaynağı | `watch.poll_seconds`'ı büyütün; sre-worker kaynak sınırı compose'da |

## 3. Yeni tenant

Yeni tenant boş gelir; yalnız agent'ın token'ını değiştirmek yetmez, telemetri hattı da yeni tenant'a bağlanmalıdır
(2026-12-01'de `mfi74785` → `phl52860` geçişinde uygulanan sıra):

1. **Dynatrace:** dört token üretin (OneAgent kurulum, ActiveGate kurulum, ingest, MCP; kapsamlar
   `docs/lab/deploy-plan.md` §1) ve token sahibine Grail okuma politikasını atayın.
2. **`deploy/out/secrets.env`:** `DT_ENV`, `T_ONEAGENT`, `T_ACTIVEGATE`, `T_INGEST`, `T_MCP` değerlerini değiştirin,
   `scripts/gen-agent-env.sh` çalıştırın. `scripts/gen-vm-env.sh` **çalıştırılmaz**: DB parolalarını da yeniden üretir.
3. **İki VM'de OneAgent:** eskisini kaldırın (`/opt/dynatrace/oneagent/agent/uninstall.sh`), yeni tenant'ın paketini
   `env LANG=C LC_ALL=C` ile kurun (APP_VM `fullstack`, DB_VM `infra-only`, host grubu `airlab`).
4. **APP_VM'de ActiveGate:** eskisini kaldırın (`/opt/dynatrace/gateway/uninstall.sh`), yenisini `--set-group=airlab`
   ile kurun. `extensionsmodule` için yerel ayar drop-in'i (`deploy-plan.md`, `INVALID_CONFIG_ERROR` bölümü) yerinde olmalı.
5. **APP_VM `.env`:** `DT_URL`, `DT_METRICS_URI`, `DT_INGEST_TOKEN`, `DT_METRICS_TOKEN`; **`agent.env`:** `DT_ENV`,
   `DT_PLATFORM_TOKEN`. Ardından bütün container'ları `--force-recreate` ile yeniden yaratın (Java servisleri yeni
   OneAgent'ın kod modülünü ancak böyle alır).
6. **OneAgent yönlendirmesi:** APP_VM OneAgent'ı ActiveGate'i kendiliğinden seçmezse
   `oneagentctl --set-server="https://app-vm:9999/communication" --restart-service`.
7. **PostgreSQL extension:** Hub'dan etkinleştirin (ActiveGate grubu `airlab`, `172.20.233.108:5432`, database `airlab`,
   kullanıcı `dynatrace`).
8. **Platform:** Settings › MCP Servers'ta `dynatrace` connector'ının adresini yeni tenant'a çevirin, test edin, tool'ları
   keşfedin ve `execute-dql`'i onaylayın. Bu kayıt veritabanında tutulur; `agent.env` değişince kendiliğinden güncellenmez.
9. **Doğrulama:** `scripts/mcp-probe.py --env <id> gate --since 30m`; ardından bir kilit senaryosu (S02) çalıştırıp
   `edges`, `lock_waiters` ve `pg_lock_logs` sinyallerinin dolduğunu kontrol edin.

Metrik anahtarları (`airlab.*`) ve log alanları Aşama 1 telemetri sözleşmesinden gelir; yeni tenant'ta da aynı
ingest ayarlarıyla oluşur. Eski tenant'ın telemetrisi taşınmaz; platformdaki geçmiş analizler durur ama içlerindeki
Dynatrace bağlantıları açılmaz.

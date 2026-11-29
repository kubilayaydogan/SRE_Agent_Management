# Chaos Controller v2: mimari, API ve çalıştırma

Chaos Controller v2, AIR lab ortamında **gerçek** ve **ölçülebilir** arıza senaryoları üretir. Her deney:

1. Seçilen uygulamalarda yük üretir (workload). Yük, uygulamanın kendi DB rolüyle çalışır.
2. Etkiyi bağımsız kaynaklardan ölçer: `actuator/prometheus`, `pg_stat_*` ve `/proc`.
3. Yükü kontrol hedefine göre ayarlar (adaptive control).
4. Güvenlik sınırları aşılırsa deneyi keser.
5. Cleanup sonrasında recovery'yi doğrular.
6. Beklenen ve gözlenen etkiyi rapor eder.

Backend tek doğruluk kaynağıdır; UI yalnızca gösterir. Ölçülemeyen değerler "—" olarak görünür, hiçbir değer uydurulmaz.

## 1. Mimari

```
                        ┌─────────────────────────── APP_VM (172.20.229.26) ───────────────────────────┐
  Tarayıcı ──Basic──▶   │  chaos-controller :8080                                                       │
  /ui/ (React SPA)      │   ├─ V2ApiController  /api/v2/*                                                │
  /classic (v1 panel)   │   ├─ Orchestrator  (validate → resolve(seed) → queue → dispatch, RunGate)     │
                        │   │    └─ ExperimentRunner (state machine, 1 aktif)                           │
                        │   │         ├─ Actuators: Loop ─HTTP▶ /lab/chaos/* (uygulama içinde workload) │
                        │   │         │             Netem ─HTTP▶ netem-<app>:9190 (tc qdisc, TTL)       │
                        │   │         │             Traffic (kullanıcı simülasyonu, X-Chaos-* başlıklar)│
                        │   │         ├─ AdaptiveController (P-kontrol, hedef metrik)                   │
                        │   │         ├─ SafetyGuard (budget, disk, DB conn, erişilemezlik, timeout)    │
                        │   │         └─ ImpactAnalyzer + ReportWriter                                  │
                        │   ├─ MetricsCollector (2 s): actuator/prometheus ◀── 4 uygulama               │
                        │   │                          /proc (APP_VM), disk                             │
                        │   └─ V2Store (/data/v2/*.json, audit.jsonl)                                   │
                        │                                                                               │
                        │  reservation:8081  checkin:8082  flightops:8083  baggage:8084                 │
                        │   └─ ChaosLabController /lab/chaos/* → ChaosWorkloads (uygulamanın svc_* rolü)│
                        │  netem-<app> (network_mode: service:<app>, cap_add NET_ADMIN, read_only)      │
                        └───────────────────────────────┬───────────────────────────────────────────────┘
                                                        │ JDBC (svc_* rolleri, lab_monitor read-only)
                        ┌──────────── DB_VM (172.20.233.108) ─────────────┐
                        │ PostgreSQL 17 (max_connections 100)              │
                        │  schema chaos.* (synthetic_data, shared_records, │
                        │   deadlock_pairs, write_sink)                    │
                        │  lab_os.host_stats()  SECURITY DEFINER → /proc   │
                        │  pg_stat_activity/locks/database/io/statements   │
                        └──────────────────────────────────────────────────┘
```

**Rol ayrımı.** Her deneyde üç rol ayrı tutulur:

- **Initiator:** yükü başlatan uygulama.
- **Direct target:** chaos'un doğrudan uygulandığı kaynak.
- **Observed affected:** ölçümle etkilendiği görülen uygulamalar.

Initiator ve direct target plandan gelir. Observed affected ise ölçümden çıkar: p95, error rate veya pool pending değerinin baseline'a göre anlamlı artmasıyla belirlenir.

**Dynatrace korelasyonu.**

- Chaos tarafından gönderilen tüm istekler şu başlıkları taşır: `X-Chaos-Experiment-Id`, `X-Chaos-Scenario`, `X-Chaos-Initiator`, `X-Chaos-Target`, `X-Chaos-Intensity` ve `X-Chaos-Phase`.
- Uygulamalar bu başlıkları MDC'ye `chaos.*` alanları olarak yazar ve log'larda görünürler.
- Deney raporu hazır DQL sorgularını içerir.
- SRE Agent'ın redaction katmanı `chaos.*` alanlarını siler. Böylece agent'a "cevap" verilmez.

## 2. State machine

```
CREATED → VALIDATING → BASELINING → RAMPING_UP → RUNNING → RECOVERING → COMPLETED
     \________\____________\___________\___________\__________\→ FAILED | ABORTED | TIMED_OUT
```

| Faz | Ne olur |
|---|---|
| VALIDATING | Kontroller: ortam lab mı (`CHAOS_V2_ENVIRONMENT`), allowlist, uygulamalar UP mı, DB ölçülebiliyor mu, APP_VM disk boş alanı, prerequisite'ler (chaos şeması, netem agent erişimi). |
| BASELINING | Yalnız arka plan trafiği çalışır; baseline metrikleri toplanır. |
| RAMPING_UP | Workload ve netem seviyesi doğrusal olarak hedefe yükselir. |
| RUNNING | Adaptive controller hedef metriği izler; SafetyGuard her örnekte budget kontrolü yapar. |
| RECOVERING | Cleanup çalışır: `/lab/chaos/cleanup`, `netem clear`, trafik durur. Ardından recovery doğrulanır: üst üste 3 örnekte p95 ≤ baseline×2.5+40 ms, error ≤ %2, pool pending = 0, lock waiters = 0, DB active ≤ baseline+3 ve DB CPU koşulu sağlanmalıdır. |
| Terminal | Rapor yazılır; deney JSON dosyası kalıcı hâle gelir. |

Diğer davranışlar:

- **Stop:** Deney RECOVERING fazına geçer; cleanup her zaman çalışır.
- **Emergency stop:** Kuyruk boşaltılır, aktif deney ABORTED olur ve tüm uygulamalarda cleanup çalışır.
- **`maxDurationSec` aşımı:** Deney TIMED_OUT olur.
- **Crash recovery:** Controller yeniden başlarken terminal olmayan deneyler ABORTED olarak işaretlenir ve cleanup çalışır.
- **RunGate:** Klasik (v1) ve v2 motorları aynı anda tek deney çalıştırabilir.

## 3. Senaryo şeması

Her senaryo (`ScenarioDef`) şu alanları içerir:

```
id, name, category, description
prerequisites[]           doğrulamada kontrol edilir
initiatorRole, directTarget
minApps, defaultAllTargets
expectedImpact[]          insan-okur açıklama
abortConditions[]         SafetyGuard'a ek koşullar
cleanup                   açıklama (cleanup her zaman genel /lab/chaos/cleanup + netem clear)
plan(ctx) → Plan {
  actions[]   LOOP (path, params, minWorkers..maxWorkers, controlled, dutyControlled)   — senaryolar yalnız LOOP (DB
              workload) kullanır; NETEM ve TRAFFIC eylem türleri motorda durur (iş trafiği TRAFFIC ile üretilir)
  traffic     {rpsPerApp, users, hotRows}   senaryonun istediği iş trafiği (tüm uygulamalara, baseline dahil)
  control     {metric, target, gain} | null   (adaptive)
  criteria[]  {metric, scope, agg, expected(atLeast/rise/stays), required}
  parameters  kalibre edilmiş değerler (rapor için)
  expectedAffected[]
}
```

Yoğunluk seviyeleri şunlardır: LIGHT, MEDIUM, HIGH, CRITICAL ve CUSTOM.

- Değerler sabit kodlanmaz, ortamdan kalibre edilir: pool boyutu, `max_connections`, role CONNECTION LIMIT, DB vCPU sayısı, heap max ve `lab.chaos.maxConcurrentOps`.
- CUSTOM aşağıdaki alanları kabul eder: workers, dbConnections, txDurationMs, queryFrequency, targetValue, errorPct, maxAffectedServices ve budget (DB CPU, DB conn, app CPU, heap, DB mem).

Senaryoların hepsinin kök nedeni **paylaşılan PostgreSQL**'dir; uygulama CPU'su, JVM heap'i ya da ağ (netem) üzerinden yük veren senaryo yoktur. 2026-11-28'den itibaren her senaryo, etkisi **iş uygulamalarının gerçek isteklerinde** görülecek biçimde kurulur.

- S01–S16 ve S18 birbirinden farklı tipte **tek** bir DB yükü üretir (17 farklı tip). S17, S19 ve S20 **birden fazla** yük tipini birleştirir.
- Yükü, initiator ile birlikte seçilen **her uygulama** kendi DB rolü ve kendi connection pool'u ile başlatır (MULTI / ALL / RANDOM modları; workload adı `<tip>-<uygulama>`). AUTO modda senaryonun önerdiği uygulamalar katılır.

### 3.1 Etki uygulamaya nasıl ulaşır

| Yol | Nasıl çalışır | Senaryolar |
|---|---|---|
| **İş nesneleri** (`scope=business`) | Lock'lar sıcak uçuşların (`flightops.flight.is_hot`) iş satırlarına ya da uygulamanın merkezi iş tablosuna alınır; aynı satırı / tabloyu kullanan iş istekleri bekler. Veri değişmez: satır lock'u `SELECT … FOR UPDATE`, tablo lock'u `LOCK TABLE`, UPDATE gereken yerde `SET updated_at = updated_at`. | S01, S02, S03, S08, S09; S06 ve S17 (salt okunur tarama); S19 (NO-OP UPDATE) |
| **Uygulamanın connection pool'u** | Yük, uygulamanın kendi Hikari pool'undan bağlantı alır ve çağrı boyunca elinde tutar. Worker sayısı pool boyutuna göre seçilir; pool dolduğunda iş istekleri bağlantı bekler. | tüm senaryolar (S10 hariç; S10 rolün connection limit'ini doldurur) |
| **Paylaşılan DB kaynağı** | CPU, WAL, connection slot'u gibi ortak kaynak doyduğunda yükü başlatmayan uygulamalar da yavaşlar. | S04, S06, S15, S17 ve yüksek yoğunlukta diğerleri |

**İş satırları (uygulamanın rolüne göre):** Reservation, Check-in ve Flight Ops sıcak uçuşun `flightops.flight_inventory` satırını kilitler (rezervasyon, check-in ve kapasite güncellemesi aynı satırı günceller). Baggage envanteri güncelleyemez; `baggage.flight_baggage_stats` ve `checkin.flight_checkin_stats` satırlarını kilitler. Bekleme, V5 lock zinciriyle diğer uygulamalara yayılır (envanter ← check-in sayacı ← bagaj sayacı ← uçuş durumu). **Merkezi iş tablosu (S01):** Reservation `reservation.booking`, Check-in `checkin.checkin`, Flight Ops `flightops.flight_inventory`, Baggage `baggage.bag`.

**Pool'a göre worker sayısı** (`ScenarioRegistry.poolWorkers`, pool = 8 için):

| Yoğunluk | Worker / uygulama | Pool'un durumu | Beklenen uygulama etkisi | Zorunlu ölçüt |
|---|---|---|---|---|
| LIGHT | pool × 0,25 = 2 | iş isteklerine yer kalır | yok (etki yalnız DB'de) | yalnız DB ölçütleri |
| MEDIUM | pool × 1 = 8 | dolu; iş isteği boşalan ilk bağlantıyı bekler | p95 ≥ 1,5× | p95 ≥ baseline × 1,5 + 10 ms |
| HIGH | pool × 1,5 = 12 | dolu, 4 worker de sırada | p95 ≥ 3×, pool'da bekleyen istek | p95 ≥ baseline × 3 + 30 ms |
| CRITICAL | pool × 2,5 = 20 | dolu, 12 worker sırada | connection timeout (2 sn) / 503 | p95 ≥ baseline × 3 + 50 ms |

Uygulama etkisi ölçütü `APP_P95_MS`, kapsam `ANY_PARTICIPANT`'tır (yükü başlatan uygulamalardan en az biri). "Pool'da bekleyen iş isteği" (HIGH+) ve "iş isteklerinde hata" (CRITICAL) ölçütleri bilgi amaçlıdır.

**Bağlantının tutulması** (`ChaosWorkloads.hold`): her `/lab/chaos/*` ucu iki ortak parametre alır. `cycleMs`: çağrı, işi bittikten sonra bağlantıyı toplam süre bu değere ulaşana dek tutar (hız hedefli yükler: S05, S11, S12, S16, S19). `dutyPct`: işin, bağlantının tutulduğu sürenin yüzde kaçı olacağı (CPU / I/O hedefli yükler). Bekleme 1 saniyelik dilimlerle yapılır: her dilimin sonunda bağlantı pool'a bırakılır ve yeniden istenir; sırada bekleyen iş istekleri bu anda bağlantı alır. Böylece iş isteği bir dilim ve önündeki bekleyenler kadar bekler, tek bir chaos çağrısı bağlantıyı saniyelerce kilitlemez. Bekleme sırasında session PostgreSQL'de `idle` görünür (transaction ve lock yok).

**Adaptive controller ve duty:** Kapalı döngü senaryolarda (S04, S06, S07, S15, S17) worker sayısı sabittir (pool'a göre); controller'ın `level` değeri worker sayısını değil **çağrı başına iş payını** (`dutyPct = level × 100`, en az 2) ayarlar. Böylece DB yükü hedefte tutulurken pool baskısı yoğunluğa göre sabit kalır. S09'da controller eskisi gibi worker sayısını ayarlar.

**İş trafiği:** Her plan `traffic` ister (uygulama başına 12 rps, 12 sanal kullanıcı; deney isteğindeki değer büyükse o geçerlidir). Lock senaryolarında `hotRows = true`: yazma istekleri kilitlenen sıcak uçuşlara gider. Trafik baseline'da başlar; etki bu isteklerin p95 / pool bekleyeni / error rate değerlerinde ölçülür.

**Durdurma kuralı:** Her plan `iş isteklerinde error rate ≥ %60` kuralını taşır; herhangi bir uygulamada iş isteklerinin error rate'i 8 örnek (16 sn) boyunca %60'ı aşarsa SafetyGuard deneyi durdurur.

### 3.2 Senaryolar

| ID | Senaryo | Kategori | Yük tipi (lab ucu) | Hedef nesne | Uygulamaya etki yolu |
|---|---|---|---|---|---|
| S01 | Table-level lock queue | lock | `table-lock` | uygulamanın merkezi iş tablosu (ACCESS EXCLUSIVE; zamanın %10 / 30 / 50 / 65'i) | tabloya dokunan her iş isteği bekler |
| S02 | Row lock contention | lock | `contend` | sıcak uçuşların iş satırları (`FOR UPDATE`) | row lock beklemesi + pool |
| S03 | Long-running transactions | lock | `long-tx` | sıcak uçuşun iş satırı, 2–30 sn açık transaction | blocking chain; lock_timeout (8 sn) → 503 |
| S04 | CPU-intensive queries | db-cpu | `cpu-query` | `chaos.synthetic_data` | pool + DB CPU |
| S05 | Bulk insert / WAL volume | db-io | `write-burst` | `chaos.write_sink` | pool + WAL flush |
| S06 | Sequential scan reads | db-io | `heavy-read` | `reservation.booking` (salt okunur) | pool + buffer cache / CPU |
| S07 | Temporary file pressure | db-io | `temp-spill` | temp dosyaları | pool + disk |
| S08 | Serialization conflicts | lock | `serialization` | sıcak uçuşların iş satırları (REPEATABLE READ, NO-OP UPDATE) | row lock beklemesi + 40001 retry'ları pool'da |
| S09 | Deadlock | lock | `deadlock` | sıcak uçuş iş satırı çiftleri (ters sıra) | deadlock çözülene kadar row lock beklemesi |
| S10 | Connection storm | connection | `connection-storm` | rolün CONNECTION LIMIT'i (40) + `evictPool` | pool yeni bağlantı kuramaz |
| S11 | Commit storm | db-io | `commit-storm` | `chaos.write_sink` | pool + WAL flush sırası |
| S12 | Update churn / dead tuples | db-maintenance | `update-churn` | `chaos.churn` | pool |
| S13 | Advisory lock contention | lock | `advisory-lock` | advisory key'ler (sınıf 424242) | yalnız pool (lock bekleyen job'lar bağlantıyı tutar) |
| S14 | Idle-in-transaction sessions | connection | `idle-in-tx` (`pooled=true`) | uygulamanın pool bağlantıları | pool'un yarısı sürekli, tümü aralıklarla tutulur |
| S15 | Parallel query fan-out | db-cpu | `parallel-query` | `chaos.synthetic_data` | pool + CPU çekirdekleri |
| S16 | Point-query flood | db-cpu | `point-queries` | `chaos.synthetic_data` | pool |
| S17 | CPU + scan saturation | combined | `cpu-query` + `heavy-read` | `chaos.synthetic_data` + `reservation.booking` | pool + DB doygunluğu (tüm uygulamalar) |
| S18 | In-memory sort pressure | db-memory | `memory-sort` | backend belleği | pool |
| S19 | Vacuum blocked by old snapshots | combined | `idle-in-tx` + `update-churn` | `chaos.churn` + sıcak uçuş iş satırları (NO-OP UPDATE) | iş satırlarında bloat + pool |
| S20 | Randomized mixed database load | combined | seed ile seçilen 2–3 tip | S02, S04, S06, S07, S10, S11, S12, S13, S15, S16 havuzundan | alt senaryoların yolları |

`scope` parametresi verilmezse uçlar eskisi gibi yalnız `chaos.*` nesnelerinde çalışır (`scope=chaos`); senaryolar yukarıdaki tabloda belirtilen yerlerde `scope=business` gönderir. Chaos nesneleri `V7__chaos_db_load_types.sql` migration'ı ile gelir; iş nesneleri için yeni migration ya da grant gerekmez (mevcut V3 / V5 yetkileri yeterlidir).

## 4. REST API (`/api/v2`, HTTP Basic)

| Method | Yol | Açıklama |
|---|---|---|
| GET | `/overview` | Uygulama kartları, DB, APP_VM, aktif deney, kuyruk, kalibrasyon |
| GET | `/metrics/history?max=N` | Son N örnek |
| GET | `/scenarios`, `/scenarios/{id}` | Senaryo kütüphanesi |
| GET | `/intensity-presets?initiator=` | Senaryo × yoğunluk için kalibre parametreler |
| POST | `/experiments/preview` | Dry-run: hedefler, eylemler, kontrol, criteria (deney başlamaz) |
| POST | `/experiments` | Kuyruğa al (`clientRequestId` ile idempotent); doğrulama hatasında 400 `{errors:[]}` |
| GET | `/experiments` | Geçmiş + kuyruk + aktif deney |
| GET | `/experiments/{id}?samples=bool` | Tam kayıt |
| GET | `/experiments/{id}/live?since=tMs` | Artımlı örnekler, durum, log, rapor |
| GET | `/experiments/{id}/report.md` | Markdown rapor |
| POST | `/experiments/{id}/stop` | Kontrollü durdurma (cleanup + recovery) |
| POST | `/experiments/{id}/rerun` | Aynı istek ve seed ile yeni deney |
| POST | `/emergency-stop` | Kuyruğu boşalt, aktif deneyi ABORTED yap, her yerde cleanup |
| POST | `/random-plans` | `{seed, allowed/excludedScenarios, allowed/excludedApps, maxIntensity, count, parallel, cooldownSec}` |
| GET | `/audit` | Denetim kaydı |
| GET | `/status` | `{state, busy, active, queued}` |

Örnek istek:

```json
POST /api/v2/experiments
{"scenarioId":"S17","initiator":"baggage","targetMode":"AUTO","targets":[],"intensity":"HIGH",
 "durations":{"baselineSec":180,"rampSec":30,"durationSec":120,"recoverySec":90,"maxDurationSec":0},
 "traffic":{"enabled":true,"rpsPerApp":6,"users":8},"seed":42,"clientRequestId":"ui-abc"}
```

`targetMode` şu değerleri alabilir: SINGLE, MULTI, ALL, SHARED_DB, RANDOM ve AUTO (senaryonun doğal hedefleri).

Uygulama tarafındaki uçlar `/lab/chaos/*`. Bu uçlar yalnızca `LAB_TOKEN` (≥16 karakter) ile çağrılabilir. Uçlar şunlardır: `contend`, `long-transaction`, `cpu-query`, `heavy-read`, `temp-spill`, `write-burst`, `deadlock`, `connection-storm`, `cpu-burn`, `memory`, `dependency-call`, `cleanup` ve `status`.

## 5. Güvenlik

- **Ortam kilidi:** `CHAOS_V2_ENVIRONMENT` değeri `lab` değilse hiçbir deney başlamaz. Hedefler yalnız compose içindeki 4 uygulamadan oluşan allowlist'ten seçilebilir.
- **Ağ kapsamı:** netem yalnız lab CIDR'larındaki hedeflere uygulanır. Her kural için TTL ≤ 900 s'dir; süre dolunca kural kendiliğinden silinir. Ayrıca token gerekir.
- **Workload limitleri:**
  - `maxConcurrentOps` 32, `maxLongTxMs` 60 s;
  - CPU thread sayısı ≤ `LAB_CHAOS_MAX_CPU_THREADS`, heap ballast ≤ max heap'in `LAB_CHAOS_MAX_MEMORY_FRACTION` oranı;
  - `svc_*` rolleri için CONNECTION LIMIT 40 ve `temp_file_limit` 2 GB.
- **Budget:**
  - Varsayılan sınırlar: DB CPU %92, DB conn %90, app CPU %100, heap %92, DB mem %95.
  - Ek koşullar: APP_VM'de en az `min-app-vm-disk-free-gb` boş alan; DB boyut artışı en fazla `max-db-growth-mb`.
  - Bir sınır üst üste aşılırsa deney ABORTED olur ve cleanup çalışır.
- **Restart tespiti:** `process_start_time_seconds` deney sırasında değişirse deney ilk örnekte ABORTED olur ve gerekçeye "olası OOM / crash" yazılır.
- **Heap budget'ı GC sonrası live set ile değerlendirilir** (`jvm_gc_live_data_size_bytes`). "used" değeri toplanmamış garbage'ı da içerdiği için G1'de doğal olarak max'a yaklaşır. Bu yüzden UI'da baskı göstergesi olarak gösterilir, safety kararlarında kullanılmaz.
- **Yıkıcı işlem yok:**
  - İş verisinde yalnız NO-OP UPDATE yapılır (`updated_at=updated_at`).
  - Yazma, silme ve sıkıştırma yalnız `chaos.*` şemasında yapılır.
  - DDL yoktur; process kill yoktur.
- **Least privilege:**
  - Controller DB'yi yalnız `lab_monitor` rolüyle okur.
  - `lab_os.host_stats()` SECURITY DEFINER'dır ve yalnız `/proc/stat`, `/proc/meminfo` ve `/proc/loadavg` dosyalarını okur.
  - netem sidecar'ları `cap_drop ALL` + `NET_ADMIN` ile ve read-only filesystem üzerinde çalışır.
- **Audit:** Her submit, stop, emergency-stop, rerun ve random-plan işlemi `audit.jsonl` dosyasına aktör bilgisiyle yazılır.

## 6. Dağıtım ve çalıştırma

```bash
# DB_VM (bir kez, superuser)
sudo -u postgres psql -d airlab -f db-vm/chaos-v2-superuser.sql
# APP_VM
cd /opt/airlab/app-vm
docker compose --profile tools run --rm db-migrator migrate          # V6 chaos şeması
docker compose --profile tools run --rm db-migrator chaos-seed --rows=400000
docker compose build && docker compose up -d                         # uygulamalar, chaos, netem-<app>
```

- **Arayüz:** `http://172.20.229.26:8080/ui/` adresinden açılır. Kimlik bilgileri `app-vm/.env` dosyasındaki `CHAOS_USER` ve `CHAOS_PASSWORD` değerleridir.
- **Ekranlar:** Genel durum → Senaryolar → Yeni deney ("Planı kontrol et", sonra "Deneyi başlat") → deney izleme → Geçmiş (tekrar çalıştırma). Durum, yoğunluk ve sonuç kodlarının ekrandaki karşılıkları `ui/src/labels.ts` içindedir; API değerleri değişmez.
- **Klasik panel:** `/classic` adresinden erişilir.

Uçtan uca doğrulama (APP_VM'de):

```bash
python3 scripts/chaos-e2e.py --quick                  # 20 senaryo, kanıt: deploy/evidence/chaos-v2/
python3 scripts/chaos-e2e.py --acceptance             # S17 HIGH (CPU + scan) acceptance
```

Testler:

- `mvn test -pl chaos-controller` (V2UnitTest, EngineTest);
- `mvn verify -pl flightops-service -Dit.test=ChaosLabIT`;
- `pytest observability/netem-agent`;
- `lab/chaos-controller/ui` içinde `npx vitest run`.

## 7. Bilinen sınırlamalar

- **DB_VM disk boş alanı doğrudan ölçülmez.** Koruma `temp_file_limit` (2 GB/rol), DB boyut artış limiti ve `chaos.write_sink` trim ile sağlanır.
- **S10 (connection storm) uygulamayı rolün connection limit'i üzerinden etkiler.** Storm, rolün pool dışındaki slot'larını (40 − pool) doldurur ve `evictPool` ile pool bağlantılarını yeniletir; pool yeni bağlantı kuramadığı sürece iş istekleri bekler. Etki tek uygulama seçildiğinde en belirgindir; birden fazla uygulamada toplam bağlantı `max_connections`'ın %85'ine göre kırpılır ve rol limiti dolmayabilir. Etkinin büyüklüğü canlı ortamda henüz kalibre edilmedi.
- **Senaryolar netem sidecar'ı kullanmaz.** Ağ gecikmesi / paket kaybı senaryoları kaldırıldı; netem altyapısı (sidecar, `Action.netem`) motorda durur ama hiçbir senaryo planına girmez. Sidecar'lar çalışmasa da deneyler başlar.
- **Dynatrace UI bağlantılarında query parametre biçimi garanti değildir.** Bu yüzden raporda kopyalanabilir DQL de verilir.
- **S13 (advisory lock) iş nesnelerini kilitlemez.** Baggage'ın iş akışındaki advisory lock rezervasyon başınadır (`hashtext('baggage'), bookingId`); chaos bunu genel olarak hedefleyemez. S13'ün uygulama etkisi yalnız pool üzerinden gelir (lock bekleyen job'lar bağlantıyı tutar).
- **LIGHT yoğunlukta uygulama etkisi beklenmez ama lock senaryolarında görülebilir.** S01–S03, S08 ve S09 LIGHT'ta da iş satırlarını / tablolarını kısa süreli kilitler; iş trafiği o ana denk gelirse p95 yükselir. LIGHT'ta uygulama etkisi ölçütü zorunlu değildir.
- **Hız hedefli senaryolarda (S05, S11, S12, S16, S19) hız open-loop'tur.** Çağrı başına birim sayısı (`rowsPerCall`, `commitsPerCall`, `queriesPerCall`) hedef hız ÷ (aynı anda çalışabilen worker ÷ `cycleMs`) olarak hesaplanır; controller kullanılmaz. Hedefler DB_VM diskine göre kalibre edilmemiştir; ulaşılamıyorsa CUSTOM `targetValue` ile düşürülmelidir.
- **Duty kontrollü senaryolarda çok uygulama seçilirse pool baskısı azalabilir.** DB hedefi (ör. %55 CPU) sabitken worker sayısı uygulama sayısıyla arttığı için çağrı başına iş payı düşer; bekleme uzar ama bağlantı her saniye bir kez sıradaki isteğe bırakılır.
- **Yeni senaryo seti canlı ortamda henüz koşulmadı.** Eşikler (worker çarpanları, p95 çarpanları, error rate durdurma sınırı) tasarım değerleridir; canlı kalibrasyon koşularından sonra güncellenmelidir. SRE Agent'ın mechanism doğrulama seti de (`sre-agent/eval`) bu senaryolarla yeniden koşulmalıdır.
- **Birleşik planlarda (S20, paralel random) alt senaryolar bir seviye düşük yoğunlukla çalışır.** Aksi halde toplam yük budget sınırını aşar.
- **Chaos CPU ve okuma sorguları (S04, S06, S17, S18) parallel query kapalı çalışır** (`SET LOCAL max_parallel_workers_per_gather = 0`, yalnız o transaction'da). Böylece 1 worker yaklaşık 1 vCPU'ya karşılık gelir ve adaptive controller hedefe ince adımlarla yaklaşabilir. Parallel query'yi bilinçli olarak açan tek senaryo S15'tir (yalnız kendi transaction'ında; sunucu ayarı değişmez). S15'te 2 worker'lı tek sorgu 6 vCPU'lu DB_VM'de yaklaşık %50 CPU kullandığı için yük DB CPU hedefine göre, çağrı başına iş payıyla (duty) kontrol edilir.
- **S18 (in-memory sort) open-loop çalışır.** Sort bittikten sonra bellek 4–7 s boyunca CPU harcamadan tutulur (`holdMs`); tutma olmadan art arda sort'lar yükü belleğe değil CPU'ya bindiriyordu (ölçüm: 5 worker ile DB CPU %97). Bellek sert bir kaynaktır; üst sınır = uygulama × worker × sort boyutu olarak planda hesaplanır (`estimatedPeakMb`, en fazla ≈ 1,3 GB) ve CUSTOM worker sayısıyla aşılamaz. DB_VM belleği %95'i geçerse SafetyGuard deneyi durdurur.
- **S14 ve S19'daki idle-in-transaction oturumları en fazla 25 s tutulur** (rolün `idle_in_transaction_session_timeout` değeri 30 s). S14'te oturumlar uygulamanın pool'undan alınır (`pooled=true`); S19'da havuz dışıdır (`application_name = <servis>-lab-idle`) ve rol başına CONNECTION LIMIT (40) içinde kalır.
- **S12 ve S19 `chaos.churn` tablosunda bloat bırakır.** Satır sayısı sabittir (50 000); dead tuple'ları autovacuum temizler, ayrılan alan sonraki deneylerde yeniden kullanılır.
- **S19 iş tablolarında da sınırlı bloat bırakır.** Sıcak uçuşların (en çok 4) iş satırlarına NO-OP UPDATE yapılır; her UPDATE bir dead tuple bırakır ve snapshot açıkken vacuum bunları temizleyemez. Deney bitince autovacuum temizler; boşalan yer yeniden kullanılır ama dosya boyutu küçülmez. Veri değeri değişmez.
- **Metrik örnekleme aralığı 2 saniyedir.** p95 değeri Prometheus histogram bucket'larından hesaplanır, bu yüzden bucket çözünürlüğü kadar yaklaşıktır.

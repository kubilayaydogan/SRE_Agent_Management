// Ekranda gösterilen adlar ve kısa açıklamalar. Backend değerleri (durum, yoğunluk, sonuç kodları) değişmez;
// burada yalnız okurun göreceği karşılıkları tutulur. Bilinmeyen değer olduğu gibi gösterilir.
import type { Durations, Intensity, State, TargetMode } from './types'

export const STATE_LABEL: Record<State, string> = {
  CREATED: 'Sırada',
  VALIDATING: 'Ön kontrol',
  BASELINING: 'Baseline ölçümü',
  RAMPING_UP: 'Yük artırılıyor',
  RUNNING: 'Chaos uygulanıyor',
  RECOVERING: 'Toparlanma izleniyor',
  COMPLETED: 'Tamamlandı',
  FAILED: 'Başarısız',
  ABORTED: 'Durduruldu',
  TIMED_OUT: 'Süre sınırı aşıldı',
}

export const STATE_HELP: Record<State, string> = {
  CREATED: 'Deney kaydedildi, sırasını bekliyor.',
  VALIDATING: 'Uygulamalar ve PostgreSQL erişilebilir mi, güvenlik sınırları uygun mu kontrol ediliyor.',
  BASELINING: 'Chaos başlamadan önce sistemin olağan değerleri ölçülüyor. Sonuç bu değerlerle karşılaştırılır.',
  RAMPING_UP: 'Yük kademeli olarak hedef seviyeye çıkarılıyor.',
  RUNNING: 'Senaryo hedef seviyede çalışıyor. Etki bu aşamada ölçülür.',
  RECOVERING: 'Yük durduruldu, temizlik yapıldı. Sistemin baseline değerlerine dönüp dönmediği izleniyor.',
  COMPLETED: 'Deney bitti, rapor hazır.',
  FAILED: 'Deney bir hata nedeniyle tamamlanamadı.',
  ABORTED: 'Deney kullanıcı ya da bir güvenlik sınırı tarafından durduruldu.',
  TIMED_OUT: 'Deney izin verilen en uzun süreyi aştığı için sonlandırıldı.',
}

export function stateLabel(s: string | null | undefined): string {
  return (s && (STATE_LABEL as Record<string, string>)[s]) || s || '—'
}

export const INTENSITY_LABEL: Record<Intensity, string> = {
  LIGHT: 'Hafif', MEDIUM: 'Orta', HIGH: 'Yüksek', CRITICAL: 'Kritik', CUSTOM: 'Özel',
}
export const INTENSITY_HELP: Record<Intensity, string> = {
  LIGHT: 'Etki yalnız veritabanında görülür; uygulamaların iş isteklerinde yavaşlama beklenmez. İlk deneme için uygun.',
  MEDIUM: 'Uygulamalarda belirgin yavaşlama (p95 en az 1,5 katı); hata beklenmez.',
  HIGH: 'Ciddi yavaşlama (p95 en az 3 katı); connection pool dolar, iş istekleri bağlantı bekler.',
  CRITICAL: 'Sınıra kadar zorlar; iş isteklerinde connection timeout ve 503 görülür.',
  CUSTOM: 'Değerleri kendiniz girersiniz. Boş bıraktığınız alanlar ortama göre ayarlanır.',
}
export function intensityLabel(i: string | null | undefined): string {
  return (i && (INTENSITY_LABEL as Record<string, string>)[i]) || i || '—'
}

export const TARGET_MODES: { v: TargetMode; label: string; help: string }[] = [
  { v: 'AUTO', label: 'Otomatik', help: 'Senaryonun önerdiği uygulamalar yüke katılır. Emin değilseniz bunu seçin.' },
  { v: 'SINGLE', label: 'Tek uygulama', help: 'Yükü, başlatan uygulamayla birlikte yalnız seçtiğiniz uygulama üretir.' },
  { v: 'MULTI', label: 'Seçtiklerim', help: 'İşaretlediğiniz her uygulama aynı veritabanı yükünü kendi bağlantılarıyla başlatır.' },
  { v: 'ALL', label: 'Tüm uygulamalar', help: 'Dört uygulamanın hepsi veritabanı yükünü birlikte başlatır.' },
  { v: 'SHARED_DB', label: 'Paylaşılan PostgreSQL', help: 'Dört uygulama da yükü başlatır; etki paylaşılan veritabanı üzerinden hepsine yansıyabilir.' },
  { v: 'RANDOM', label: 'Rastgele', help: 'Yüke katılan uygulamalar seed değerine göre rastgele seçilir.' },
]

export const VERDICT_LABEL: Record<string, string> = {
  IMPACT_CONFIRMED: 'Etki doğrulandı',
  IMPACT_NOT_OBSERVED: 'Etki gözlenmedi',
  INCONCLUSIVE: 'Sonuç belirsiz',
}
export const VERDICT_HELP: Record<string, string> = {
  IMPACT_CONFIRMED: 'Zorunlu ölçütlerin hepsi sağlandı: senaryo beklenen etkiyi üretti.',
  IMPACT_NOT_OBSERVED: 'Zorunlu ölçütlerden en az biri sağlanmadı: beklenen etki ölçülmedi.',
  INCONCLUSIVE: 'Karar vermek için yeterli ölçüm yok ya da deney yarıda kaldı.',
}
export function verdictLabel(v: string | null | undefined): string {
  return (v && VERDICT_LABEL[v]) || v || '—'
}

export const RESULT_LABEL: Record<string, string> = { PASS: 'Sağlandı', FAIL: 'Sağlanmadı', NO_DATA: 'Veri yok' }

export const ROLE_LABEL: Record<string, string> = {
  initiator: 'yükü başlatan',
  'direct target': 'doğrudan hedef',
  'observed affected': 'etkilendiği ölçüldü',
}

/** Backend rol adı ("INITIATOR", "direct target", "DIRECT_TARGET" …) → okunur karşılık. */
export function roleLabel(r: string): string {
  return ROLE_LABEL[r.toLowerCase().replace(/[_-]/g, ' ')] ?? (r === 'participant' ? 'katılımcı' : r)
}

export const CATEGORY_LABEL: Record<string, string> = {
  connection: 'Connection Pool ve bağlantı',
  lock: 'Lock ve transaction',
  'db-cpu': 'Veritabanı CPU',
  'db-io': 'Veritabanı I/O ve WAL',
  'db-memory': 'Veritabanı belleği',
  'db-maintenance': 'Vacuum ve dead tuple',
  combined: 'Birden fazla yük tipi',
  // eski deney kayıtlarındaki kategoriler (artık senaryo üretmez)
  'app-resource': 'Uygulama kaynakları (CPU, bellek)',
  network: 'Network',
  amplification: 'Retry ve yük çoğalması',
  cascade: 'Zincirleme etki',
  load: 'Yük',
}
/** Lab workload ucu → okurun anlayacağı yük tipi (plan önizlemesinde kullanılır). */
export const LOAD_LABEL: Record<string, string> = {
  '/lab/chaos/table-lock': 'tablo kilidi',
  '/lab/chaos/contend': 'aynı satırlarda UPDATE ve bekletme (row lock)',
  '/lab/chaos/long-tx': 'uzun süre açık tutulan transaction',
  '/lab/chaos/cpu-query': 'CPU-yoğun sorgular',
  '/lab/chaos/write-burst': 'toplu INSERT',
  '/lab/chaos/heavy-read': 'tabloyu baştan sona tarayan okumalar (seq scan)',
  '/lab/chaos/temp-spill': 'temp dosyasına taşan büyük sort',
  '/lab/chaos/serialization': 'REPEATABLE READ altında çakışan güncellemeler',
  '/lab/chaos/deadlock': 'ters sırayla kilitleme (deadlock)',
  '/lab/chaos/connection-storm': 'havuz dışı kısa ömürlü bağlantılar',
  '/lab/chaos/commit-storm': 'tek satırlık, ayrı ayrı commit edilen INSERT\'ler',
  '/lab/chaos/update-churn': 'sürekli toplu UPDATE (dead tuple üretir)',
  '/lab/chaos/advisory-lock': 'advisory lock tutma ve bekleme',
  '/lab/chaos/idle-in-tx': 'boşta bekleyen açık transaction oturumları',
  '/lab/chaos/parallel-query': 'parallel query ile çalışan sorgular',
  '/lab/chaos/point-queries': 'çok sayıda küçük primary key sorgusu',
  '/lab/chaos/memory-sort': 'bellekte yapılan büyük sort',
}

/** Kontrol ve ölçüt metriklerinin okunur adları; bilinmeyen metrik olduğu gibi kalır. */
export const METRIC_LABEL: Record<string, string> = {
  DB_CPU_PCT: 'DB CPU (%)',
  DB_MEM_PCT: 'DB bellek (%)',
  DB_CONNECTIONS_PCT: 'DB bağlantı doluluğu (%)',
  DB_TPS: 'transaction hızı (TPS)',
  LOCK_WAITERS: 'lock bekleyen session sayısı',
  IDLE_IN_TX: 'idle in transaction session sayısı',
  ROLLBACKS_PER_SEC: 'rollback hızı (/sn)',
  DEADLOCKS_PER_MIN: 'deadlock sayısı (/dk)',
  INSERTS_PER_SEC: 'insert hızı (satır/sn)',
  UPDATES_PER_SEC: 'update hızı (satır/sn)',
  TEMP_MB_PER_SEC: 'temp dosyası yazımı (MB/sn)',
  PARALLEL_WORKERS: 'parallel worker sayısı',
}
export function metricLabel(m: string): string {
  return METRIC_LABEL[m] ?? m
}

/** Backend'in kabul ettiği süre aralıkları (sn); form göndermeden önce aynı kural gösterilir. */
export const DURATION_RANGE: Partial<Record<keyof Durations, [number, number]>> = {
  baselineSec: [10, 600], rampSec: [0, 600], durationSec: [10, 3600], recoverySec: [15, 900],
}

export function categoryLabel(c: string): string {
  return CATEGORY_LABEL[c] ?? c
}

export const DURATION_FIELDS: { k: keyof Durations; label: string; help: string; tone?: string }[] = [
  { k: 'baselineSec', label: 'Baseline ölçümü', help: 'Chaos öncesi olağan değerlerin ölçüldüğü süre. SRE Agent karşılaştırması için en az 180 sn önerilir.', tone: 'base' },
  { k: 'rampSec', label: 'Yük artırma', help: 'Yükün hedef seviyeye çıkarıldığı süre.', tone: 'ramp' },
  { k: 'durationSec', label: 'Chaos', help: 'Senaryonun hedef seviyede çalıştığı süre.', tone: 'run' },
  { k: 'recoverySec', label: 'Toparlanma', help: 'Yük durduktan sonra sistemin izlendiği süre.', tone: 'rec' },
  { k: 'maxDurationSec', label: 'En uzun süre', help: 'Deney bu süreyi aşarsa sonlandırılır. 0 = ortamın varsayılan sınırı.' },
]

export const PHASE_TONE: Partial<Record<State, string>> = { BASELINING: 'base', RAMPING_UP: 'ramp', RUNNING: 'run', RECOVERING: 'rec' }

/** Saniyeyi "7 dk 30 sn" biçiminde yazar. */
export function humanDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return '—'
  const s = Math.round(sec)
  const m = Math.floor(s / 60)
  const r = s % 60
  if (m === 0) return `${r} sn`
  return r === 0 ? `${m} dk` : `${m} dk ${r} sn`
}

/** Önizleme ve preset parametrelerinde anahtar adlarının okunur karşılıkları; bilinmeyen anahtar olduğu gibi kalır. */
export const PARAM_LABEL: Record<string, string> = {
  poolMax: 'Connection Pool boyutu',
  holdMs: 'Bağlantıyı tutma süresi (ms)',
  targetDemandPct: 'Hedef pool talebi (%)',
  maxWorkers: 'En fazla eşzamanlı worker',
  minWorkers: 'En az worker',
  workers: 'Worker sayısı',
  rps: 'İstek hızı (rps)',
  txMs: 'Transaction süresi (ms)',
  txDurationMs: 'Transaction süresi (ms)',
  delayMs: 'Eklenen network latency (ms)',
  lossPct: 'Packet loss (%)',
  targetCpuPct: 'Hedef CPU (%)',
  targetPct: 'Hedef seviye (%)',
  errorPct: 'Hata olasılığı (%)',
  retries: 'Retry sayısı',
  timeoutMs: 'Timeout (ms)',
  apps: 'Yükü başlatan uygulamalar',
  loadTypes: 'Birleştirilen yük tipleri',
  records: 'Paylaşılan satır sayısı',
  keys: 'Advisory lock anahtarı sayısı',
  pairs: 'Satır çifti sayısı',
  targetLockWaiters: 'Hedef lock bekleyen session',
  targetDbCpuPct: 'Hedef DB CPU (%)',
  targetInsertsPerSec: 'Hedef insert hızı (satır/sn)',
  targetUpdatesPerSec: 'Hedef update hızı (satır/sn)',
  targetTempMbPerSec: 'Hedef temp yazımı (MB/sn)',
  targetTps: 'Hedef transaction hızı (TPS)',
  targetRollbacksPerSec: 'Hedef rollback hızı (/sn)',
  workersPerQuery: 'Sorgu başına parallel worker',
  targetIdleSessions: 'Hedef idle in transaction session',
  rowsPerCall: 'Çağrı başına satır',
  commitsPerCall: 'Çağrı başına commit',
  queriesPerCall: 'Çağrı başına sorgu',
  sessionsPerCall: 'Çağrı başına session',
  connectionsPerCall: 'Çağrı başına bağlantı',
  achievablePct: 'Ulaşılabilir doluluk (%)',
  snapshotHoldMs: 'Snapshot tutma süresi (ms)',
  sortMb: 'Sort başına bellek (MB)',
  workersPerApp: 'Uygulama başına worker',
  businessTraffic: 'İş trafiğinin hedefi',
  cycleMs: 'Çağrı başına bağlantı tutma süresi (ms)',
  lockedPct: 'Tablonun kilitli kaldığı süre (%)',
  hotFlights: 'Kilitlenen sıcak uçuş sayısı',
  lockMs: 'Row lock tutma süresi (ms)',
  table: 'Hedef tablo',
  stormConnectionsPerApp: 'Uygulama başına açılan bağlantı',
  evictPool: 'Pool bağlantıları yenilenir',
  longSessions: 'Sürekli açık session',
  poolFullMs: 'Pool\'un tümüyle tutulduğu süre (ms)',
  poolFullEverySec: 'Tekrar aralığı (sn)',
  businessUpdateRoundsPerCall: 'Çağrı başına iş satırı UPDATE turu',
  estimatedPeakMb: 'Tahmini en yüksek bellek (MB)',
  subScenarios: 'Seçilen senaryolar',
}
export function paramLabel(k: string): string {
  return PARAM_LABEL[k] ?? k
}

/** Düz bir değeri okunur metne çevirir (nesne ise "anahtar: değer" listesi). */
export function showValue(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '')
  if (typeof v === 'boolean') return v ? 'evet' : 'hayır'
  if (Array.isArray(v)) return v.map(showValue).join(', ') || '—'
  if (typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${paramLabel(k)}: ${showValue(x)}`).join(' · ')
  }
  return String(v)
}

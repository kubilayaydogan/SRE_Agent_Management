package com.lab.air.chaos.v2.scenario;

import com.lab.air.chaos.v2.model.Model.Intensity;
import com.lab.air.chaos.v2.scenario.ScenarioDef.Action;
import com.lab.air.chaos.v2.scenario.ScenarioDef.Agg;
import com.lab.air.chaos.v2.scenario.ScenarioDef.BusinessTraffic;
import com.lab.air.chaos.v2.scenario.ScenarioDef.Control;
import com.lab.air.chaos.v2.scenario.ScenarioDef.Criterion;
import com.lab.air.chaos.v2.scenario.ScenarioDef.Ctx;
import com.lab.air.chaos.v2.scenario.ScenarioDef.Plan;
import com.lab.air.chaos.v2.scenario.ScenarioDef.Scope;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Random;

import static com.lab.air.chaos.v2.scenario.Metric.*;

/**
 * 20 GERÇEK chaos senaryosu. Hepsinin kök nedeni paylaşılan PostgreSQL'dir ve hepsi iş uygulamalarını etkileyecek
 * biçimde kurulmuştur. Hiçbiri sahte metrik üretmez: her eylem gerçek bir HTTP çağrısıdır ve uygulama, kendi DB
 * rolüyle gerçek SQL çalıştırır (bkz. lab-common ChaosWorkloads).
 *
 * <p>Etki üç yoldan uygulamaya ulaşır:
 * <ul>
 *   <li><b>İş nesneleri</b>: lock senaryoları sıcak uçuşların iş satırlarını ya da uygulamanın merkezi iş tablosunu
 *       kilitler; aynı satırı / tabloyu kullanan gerçek iş istekleri bekler (veri değişmez).</li>
 *   <li><b>Uygulamanın connection pool'u</b>: yük, uygulamanın kendi pool'undan bağlantı alır ve tutar. Worker sayısı
 *       pool boyutuna göre seçilir ({@link #poolWorkers}); pool dolduğunda iş istekleri bağlantı bekler.</li>
 *   <li><b>Paylaşılan DB kaynağı</b>: CPU, connection slot'u gibi ortak kaynak doyduğunda diğer uygulamalar da yavaşlar.</li>
 * </ul>
 * Her senaryo deney boyunca tüm iş uygulamalarına iş trafiği ister ({@link BusinessTraffic}); etki bu gerçek
 * isteklerin p95'inde, pool'da bekleyen istek sayısında ve error rate'inde ölçülür.
 *
 * <p>S01–S16 ve S18 birbirinden farklı tipte tek bir DB yükü üretir; S17, S19 ve S20 birden fazla yük tipini
 * birleştirir. Yükü, initiator ile birlikte seçilen tüm hedef uygulamalar başlatır ({@link #each}).
 *
 * <p>Yoğunluk değerleri dizileri [LIGHT, MEDIUM, HIGH, CRITICAL] sırasıyladır. Beklenen uygulama etkisi: LIGHT'ta
 * yok (yalnız DB'de görünür), MEDIUM'da p95 ≥ 1,5×, HIGH'da p95 ≥ 3× ve pool'da bekleyen istek, CRITICAL'da
 * connection timeout / 503. Worker üst sınırları keşfedilen kapasiteye (pool boyutu, max_connections, uygulama
 * başına chaos op limiti) göre kırpılır.
 */
public final class ScenarioRegistry {

    private final Map<String, ScenarioDef> defs = new LinkedHashMap<>();

    /** S20'nin rastgele birleştirebileceği, tek başına güvenli (ve birbirinden farklı tipte) DB yükleri. */
    public static final List<String> CASCADE_POOL = List.of("S02", "S04", "S06", "S07", "S10", "S11", "S12", "S13",
            "S15", "S16");

    /**
     * Hız hedefli yüklerde bir çağrının pool bağlantısını tuttuğu süre (iş + bekleme). Pool dolu olduğunda bir
     * bağlantı yaklaşık CYCLE_MS / pool aralıkla boşalır; iş isteğinin beklemesi bu aralıkla ve sıradaki fazla
     * worker sayısıyla orantılıdır.
     */
    public static final int CYCLE_MS = 1200;

    /** Senaryonun istediği iş trafiği: uygulama başına rps ve sanal kullanıcı (deney isteğindeki değer büyükse o geçer). */
    static final double TRAFFIC_RPS = 12;
    static final int TRAFFIC_USERS = 12;

    public ScenarioRegistry() {
        register();
    }

    public List<ScenarioDef> all() {
        return List.copyOf(defs.values());
    }

    public Optional<ScenarioDef> get(String id) {
        return Optional.ofNullable(defs.get(id));
    }

    private void add(ScenarioDef d) {
        defs.put(d.id(), d);
    }

    // ------------------------------------------------------------------ yardımcılar

    private static Map<String, String> p(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put(kv[i], kv[i + 1]);
        }
        return m;
    }

    private static int workersCap(Ctx c, int want) {
        int custom = c.custom() != null && c.custom().workers() != null ? c.custom().workers() : want;
        return Math.max(1, Math.min(custom, c.cal().labMaxConcurrentOps() - 2));
    }

    /**
     * Uygulamanın pool'una göre worker sayısı. LIGHT: pool'un dörtte biri (iş isteklerine yer kalır, etki yok).
     * MEDIUM: pool kadar (pool dolar; iş isteği boşalan ilk bağlantıyı bekler). HIGH: pool'un 1,5 katı (fazla
     * worker'lar da sırada; bekleme uzar, pool'da bekleyen istek görülür). CRITICAL: 2,5 katı (bekleme connection
     * timeout'a yaklaşır; 503).
     */
    static int poolWorkers(Ctx c, String app) {
        return workersCap(c, (int) Math.ceil(c.cal().pool(app) * c.pick(0.25, 1.0, 1.5, 2.5)));
    }

    private static int share(int workers, double share) {
        return Math.max(1, (int) Math.round(workers * share));
    }

    private static double target(Ctx c, double def) {
        return c.custom() != null && c.custom().targetValue() != null ? c.custom().targetValue() : def;
    }

    private static int txMs(Ctx c, int def) {
        int v = c.custom() != null && c.custom().txDurationMs() != null ? c.custom().txDurationMs() : def;
        return Math.max(0, v);
    }

    private static Map<String, Object> params(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put((String) kv[i], kv[i + 1]);
        }
        return m;
    }

    private static List<String> participants(Ctx c) {
        List<String> l = new ArrayList<>();
        l.add(c.initiator());
        c.targets().stream().filter(t -> !l.contains(t)).forEach(l::add);
        return l;
    }

    /** Aynı workload'ı yüke katılan HER uygulamada başlatır (part adı: "<part>-<app>"). */
    private static List<Action> each(Ctx c, String part, String path, Map<String, String> query, int minWorkers,
                                     int maxWorkers, double ratePerWorker, boolean controlled) {
        List<Action> l = new ArrayList<>();
        for (String app : participants(c)) {
            l.add(Action.loop(part + "-" + app, app, path, new LinkedHashMap<>(query), minWorkers, maxWorkers,
                    ratePerWorker, controlled));
        }
        return l;
    }

    /**
     * Pool'a göre boyutlanan workload: her uygulamada {@link #poolWorkers} × share kadar worker. duty=true ise yük
     * seviyesi çağrı başına iş payıyla (adaptive controller) ayarlanır; değilse worker'lar kesintisiz döner ve
     * bağlantıyı tutma süresi query'deki cycleMs / holdMs ile belirlenir.
     */
    private static List<Action> pooled(Ctx c, String part, String path, Map<String, String> query, boolean duty,
                                       double share) {
        List<Action> l = new ArrayList<>();
        for (String app : participants(c)) {
            int w = share(poolWorkers(c, app), share);
            Map<String, String> q = new LinkedHashMap<>(query);
            l.add(duty ? Action.duty(part + "-" + app, app, path, q, w)
                    : Action.loop(part + "-" + app, app, path, q, w, w, 0, false));
        }
        return l;
    }

    private static List<Action> pooled(Ctx c, String part, String path, Map<String, String> query, boolean duty) {
        return pooled(c, part, path, query, duty, 1.0);
    }

    /**
     * Hız hedefli yüklerde çağrı başına birim (row, commit, query): aynı anda çalışabilen worker'lar (uygulama
     * başına en çok pool kadar; fazlası bağlantı bekler) CYCLE_MS'de bir çağrı yapınca toplam hız ≈ hedef olur.
     */
    static int unitsPerCall(Ctx c, double targetPerSec, double share) {
        int active = 0;
        for (String app : participants(c)) {
            active += Math.min(share(poolWorkers(c, app), share), c.cal().pool(app));
        }
        return (int) Math.max(1, Math.round(targetPerSec * CYCLE_MS / 1000.0 / Math.max(1, active)));
    }

    /** Initiator'ın kendi workload part adı (ölçütlerde kullanılır). */
    private static String own(Ctx c, String part) {
        return part + "-" + c.initiator();
    }

    /** Uygulama etkisi ölçütleri: iş isteklerinin p95'i (MEDIUM ve üstünde zorunlu), pool bekleyeni, error rate. */
    private static List<Criterion> impact(Ctx c) {
        List<Criterion> l = new ArrayList<>();
        l.add(Criterion.rise("iş isteklerinde p95 artışı (" + c.pick("LIGHT: beklenmez", "≥ 1,5×", "≥ 3×", "≥ 3×") + ")",
                APP_P95_MS, Scope.ANY_PARTICIPANT, Agg.P90, c.pick(1.0, 1.5, 3.0, 3.0), c.pick(0.0, 10.0, 30.0, 50.0),
                c.i() >= 1));
        if (c.i() >= 2) {
            l.add(new Criterion("connection pool'da bekleyen iş isteği", APP_POOL_PENDING, Scope.ANY_PARTICIPANT, Agg.MAX,
                    true, 1.0, 0, 0, false, null));
        }
        if (c.i() >= 3) {
            l.add(new Criterion("iş isteklerinde hata (connection timeout / 503, %)", APP_ERROR_PCT,
                    Scope.ANY_PARTICIPANT, Agg.MAX, true, 1.0, 0, 0, false, null));
        }
        return l;
    }

    /**
     * Planı tamamlar: uygulama etkisi ölçütleri, iş trafiği ve "iş isteklerinde error rate" durdurma kuralı eklenir.
     * hotRows → iş trafiğinin yazma istekleri sıcak uçuşlara gider (lock senaryoları bu satırları kilitler).
     */
    private static Plan plan(Ctx c, List<Action> actions, Control control, List<Criterion> criteria,
                             List<String> abortExtra, Map<String, Object> parameters, boolean hotRows) {
        List<Criterion> crit = new ArrayList<>(criteria);
        crit.addAll(impact(c));
        List<String> abort = new ArrayList<>(abortExtra);
        abort.add(com.lab.air.chaos.v2.engine.SafetyGuard.APP_ERRORS_RULE);
        Map<String, Object> prm = new LinkedHashMap<>(parameters);
        Map<String, Integer> workers = new LinkedHashMap<>();
        actions.forEach(a -> workers.merge(a.app(), a.maxWorkers(), Integer::sum));
        prm.put("workersPerApp", workers);
        prm.put("businessTraffic", hotRows ? "sıcak uçuşlar" : "normal karışım");
        return new Plan(actions, control, crit, abort, prm, new BusinessTraffic(TRAFFIC_RPS, TRAFFIC_USERS, hotRows));
    }

    private static List<String> stop(String... specific) {
        List<String> l = new ArrayList<>(List.of(specific));
        l.add("İş isteklerinin error rate'i herhangi bir uygulamada 16 sn boyunca %60'ı aşarsa");
        l.add("Deney için belirlenen güvenlik sınırları (budget) aşılırsa");
        return l;
    }

    // ------------------------------------------------------------------ senaryolar

    private void register() {
        add(new ScenarioDef("S01", "Table-level lock queue", "lock",
                "Uygulama, kendi merkezi iş tablosunu (Reservation: booking, Check-in: checkin, Flight Ops: "
                        + "flight_inventory, Baggage: bag) ACCESS EXCLUSIVE lock ile tutar; o tabloya gelen tüm "
                        + "query'ler, SELECT dahil, lock bırakılana kadar sırada bekler. Gerçek hayattaki karşılığı:"
                        + " yoğun saatte çalıştırılan ALTER TABLE, VACUUM FULL ya da uzun süren bir migration.",
                List.of("iş şemaları (V2)", "log_lock_waits=on"),
                "tabloyu lock'layan uygulama",
                "uygulamanın merkezi iş tablosu (relation lock kuyruğu)", 1, false,
                List.of("pg_locks'ta granted = false olan relation lock'ları ve Lock wait event'i artar",
                        "Tabloya dokunan her iş isteği, hangi uygulamadan gelirse gelsin, lock'un tutulduğu süre "
                                + "kadar bekler; bekleyen istekler pool bağlantısını tuttuğu için o uygulamanın "
                                + "diğer istekleri de yavaşlar",
                        "Kritik yoğunlukta pool dolar: connection timeout (2 sn) ve 503"),
                stop("lock_timeout hataları yaygınlaşırsa"),
                "Yük durdurulur ve lock'u tutan session sonlandırılır; bekleyen query'ler hemen devam eder. İş "
                        + "verisi değişmez.",
                c -> {
                    int hold = Math.min(6000, txMs(c, c.pick(300, 800, 2000, 4000)));
                    double locked = c.pick(0.10, 0.30, 0.50, 0.65);       // tablonun kilitli kaldığı süre payı
                    List<Action> a = each(c, "tablelock-hold", "/lab/chaos/table-lock",
                            p("scope", "business", "mode", "hold", "holdMs", "" + hold), 1, 1, locked * 1000.0 / hold,
                            false);
                    return plan(c, a, null,
                            List.of(Criterion.atLeast("lock waiters gözlendi", LOCK_WAITERS, Scope.DB, Agg.MAX, 1)),
                            List.of(), params("holdMs", hold, "lockedPct", Math.round(locked * 100),
                                    "apps", participants(c)), false);
                }));

        add(new ScenarioDef("S02", "Row lock contention", "lock",
                "Uygulamalar sıcak uçuşların iş satırlarını (envanter; Baggage için bagaj ve check-in sayaçları) "
                        + "kilitleyip transaction'ı bir süre açık tutar; aynı satırları güncelleyen rezervasyon, "
                        + "check-in, kapasite ve bagaj istekleri row lock için bekler. Gerçek hayattaki karşılığı: "
                        + "sayaç, stok ya da bakiye gibi herkesin güncellediği 'sıcak' row'lar.",
                List.of("seed'de sıcak uçuşlar (lab.seed hot-flights)", "log_lock_waits=on"),
                "row lock'u tutan ilk transaction",
                "sıcak uçuşların iş satırları (row lock)", 1, false,
                List.of("pg_locks'ta bekleyen (granted = false) lock'lar ve PostgreSQL logunda 'still waiting"
                                + " for ShareLock' satırları",
                        "Sıcak uçuşlara giden yazma isteklerinde süre, lock'un tutulduğu süre kadar artar; bekleme "
                                + "lock zinciriyle diğer uygulamalara yayılır (envanter ← check-in sayacı ← bagaj "
                                + "sayacı ← uçuş durumu)",
                        "Yüksek yoğunlukta lock bekleyen worker'lar pool'u doldurur; okuma istekleri de bekler"),
                stop("lock_timeout hataları yaygınlaşırsa"),
                "Yük durdurulur ve lock tutan session'lar sonlandırılır; row lock'lar bırakılır. İş verisi değişmez.",
                c -> {
                    int hold = txMs(c, c.pick(200, 500, 1000, 2000));
                    String rec = "" + c.pick(4, 3, 2, 2);
                    // LIGHT'ta worker, lock'u kısa tutup uzun süre bekler: satır zamanın küçük bir kısmında kilitlidir
                    int cycle = (int) Math.min(15_000, hold * c.pick(8.0, 3.0, 1.5, 1.0));
                    // MEDIUM'da pool'un yarısı kadar worker: tam pool, p95'i 30 katına çıkarıp hata üretiyordu
                    List<Action> a = pooled(c, "contend", "/lab/chaos/contend",
                            p("scope", "business", "records", rec, "holdMs", "" + hold, "cycleMs", "" + cycle,
                                    "errorPct", "" + c.err()), false, c.pick(1.0, 0.5, 1.0, 1.0));
                    return plan(c, a, null,
                            List.of(Criterion.part("lock workload'ı çalıştı", WL_CALLS_PER_SEC, own(c, "contend"),
                                            Agg.AVG, 0.05, true),
                                    new Criterion("lock waiters gözlendi", LOCK_WAITERS, Scope.DB, Agg.MAX, true, 1.0, 0,
                                            0, c.i() >= 1, null)),
                            List.of(), params("hotFlights", rec, "holdMs", hold, "cycleMs", cycle), true);
                }));

        add(new ScenarioDef("S03", "Long-running transactions", "lock",
                "Uygulama, sıcak bir uçuşun iş satırını kilitleyen transaction'ı uzun süre açık bırakır; aynı "
                        + "satıra gelen iş istekleri arkasında zincirleme bekler (blocking chain). Gerçek hayattaki "
                        + "karşılığı: transaction içinde dış servis çağrısı yapan ya da commit etmeyi unutan kod.",
                List.of("seed'de sıcak uçuşlar (lab.seed hot-flights)"),
                "transaction'ı açık tutan uygulama",
                "açık transaction ve tuttuğu iş satırı", 1, true,
                List.of("En uzun transaction'ın yaşı ve lock bekleyen session sayısı artar",
                        "O uçuşa giden check-in, booking, kapasite ve bagaj isteklerinde p95 / p99 yükselir; "
                                + "bekleme lock_timeout'a (8 sn) ulaşırsa 503 döner",
                        "Bekleyen istekler pool bağlantısını tuttuğu için uygulamanın diğer istekleri de yavaşlar"),
                stop("En uzun transaction planlanan süreyi 30 sn'den fazla aşarsa (temizlik başarısız demektir)"),
                "Açık transaction'lar kapatılır; kapanmayan session'lar sonlandırılır. İş verisi değişmez.",
                c -> {
                    int dur = txMs(c, c.pick(2000, 2500, 15000, 30000));   // MEDIUM 5 sn iken isteklerin yarısı timeout alıyordu
                    int w = workersCap(c, c.pick(1, 1, 2, 3));
                    // LIGHT: zamanın ~%10'u, MEDIUM: ~%50'si; HIGH ve CRITICAL: kesintisiz. MEDIUM kesintisiz olunca
                    // iş isteklerinin %50 - %85'i hata alıyordu (canlı kalibrasyon, 2026-11-29).
                    double rate = c.i() == 0 ? 1000.0 / (dur * 10.0) : c.i() == 1 ? 1000.0 / (dur * 2.0) : 0;
                    List<Action> a = each(c, "long-tx", "/lab/chaos/long-tx",
                            p("scope", "business", "durationMs", "" + dur, "errorPct", "" + c.err()), w, w, rate, false);
                    return plan(c, a, null,
                            List.of(Criterion.atLeast("uzun transaction gözlendi (s)", LONGEST_XACT_SEC, Scope.DB,
                                            Agg.MAX, Math.min(dur, 8000) / 1000.0 * 0.6),
                                    new Criterion("blocking: lock waiters ≥ 1", LOCK_WAITERS, Scope.DB, Agg.MAX, true, 1.0,
                                            0, 0, c.i() >= 1, null)),
                            List.of(), params("txDurationMs", dur, "apps", participants(c)), true);
                }));

        add(new ScenarioDef("S04", "CPU-intensive queries", "db-cpu",
                "Uygulama; hash hesaplayan, join ve aggregation yapan pahalı query'ler gönderir. Yük, DB CPU'su "
                        + "seçilen yüzdeye ulaşacak şekilde kendiliğinden ayarlanır ve query'ler uygulamanın pool "
                        + "bağlantılarını meşgul eder. Gerçek hayattaki karşılığı: index'siz bir rapor query'si ya "
                        + "da kötü bir execution plan.",
                List.of("chaos.synthetic_data (chaos-seed)", "lab_os.host_stats() (DB CPU ölçümü)"),
                "pahalı query'leri gönderen uygulama",
                "PostgreSQL CPU'su ve uygulamanın connection pool'u", 1, false,
                List.of("DB_VM CPU kullanımı hedef yüzdeye çıkar, active session sayısı artar",
                        "Query'leri gönderen uygulamada pool dolar; iş istekleri bağlantı bekler",
                        "Yüksek yoğunlukta diğer uygulamaların query süreleri de artar (CPU paylaşılır)"),
                stop("DB CPU, güvenlik sınırını art arda 3 ölçümde aşarsa",
                        "Query'ler yaygın biçimde statement_timeout'a takılırsa"),
                "Yük durdurulur, çalışan query'ler iptal edilir.",
                c -> {
                    double tgt = target(c, c.pick(35.0, 55.0, 75.0, 85.0));
                    return plan(c, pooled(c, "cpu-query", "/lab/chaos/cpu-query",
                                    p("work", "" + c.pick(100, 200, 300, 400), "errorPct", "" + c.err()), true),
                            new Control(DB_CPU_PCT, Scope.DB, tgt, 10),
                            List.of(Criterion.atLeast("DB CPU hedefin %80'ine ulaştı", DB_CPU_PCT, Scope.DB, Agg.P90,
                                    tgt * 0.8)),
                            List.of(), params("targetDbCpuPct", tgt), false);
                }));

        add(new ScenarioDef("S05", "Bulk insert / WAL volume", "db-io",
                "Uygulama büyük partiler hâlinde INSERT yapar; WAL hacmi, checkpoint yükü ve disk write artar. "
                        + "INSERT job'ları uygulamanın pool bağlantılarını tutar. Gerçek hayattaki karşılığı: "
                        + "toplu veri yükleme, ETL job'ı ya da kontrolsüz bir import.",
                List.of("chaos.write_sink", "pg_stat_io (PG16+)"),
                "INSERT yükünü üreten uygulama",
                "WAL, disk write ve uygulamanın connection pool'u", 1, false,
                List.of("Saniyede eklenen row sayısı, WAL üretimi ve disk write hızı artar",
                        "INSERT job'ları pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "Diğer uygulamaların write işlemlerinde commit süresi (WAL flush) yükselebilir"),
                stop("Veritabanı boyutu deney başından beri 1 GB'tan fazla artarsa"),
                "Yük durdurulur ve deneyin yazdığı tablo boşaltılır (TRUNCATE).",
                c -> {
                    double tgt = target(c, c.pick(1000.0, 4000.0, 10000.0, 20000.0));
                    int rows = Math.min(5000, unitsPerCall(c, tgt, 1.0));
                    return plan(c, pooled(c, "write-burst", "/lab/chaos/write-burst",
                                    p("rows", "" + rows, "payloadBytes", "256", "cycleMs", "" + CYCLE_MS,
                                            "errorPct", "" + c.err()), false),
                            null,
                            List.of(Criterion.atLeast("insert hızı hedefin %50'si", INSERTS_PER_SEC, Scope.DB, Agg.AVG,
                                            tgt * 0.5),
                                    Criterion.rise("I/O write artışı", IO_WRITE_MB_PER_SEC, Scope.DB, Agg.P90, 1.5, 0.5,
                                            false)),
                            List.of(), params("rowsPerCall", rows, "targetInsertsPerSec", tgt), false);
                }));

        add(new ScenarioDef("S06", "Sequential scan reads", "db-io",
                "Uygulama, rezervasyon tablosunu (reservation.booking; dört uygulamanın da okuduğu tablo) index "
                        + "kullanmadan baştan sona tarayan query'ler gönderir. Gerçek hayattaki karşılığı: eksik "
                        + "index, WHERE koşulu index'e uymayan bir query ya da tüm tabloyu okuyan bir rapor.",
                List.of("reservation.booking (seed)"),
                "tarama query'lerini gönderen uygulama",
                "rezervasyon tablosu, buffer cache, CPU ve uygulamanın connection pool'u", 1, false,
                List.of("DB CPU ve okunan row sayısı artar; veri bellekte değilse disk read de artar",
                        "Tarama query'leri pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "Rezervasyon tablosunu okuyan diğer uygulamaların query'leri yavaşlayabilir"),
                stop("DB CPU, güvenlik sınırını art arda 3 ölçümde aşarsa"),
                "Yük durdurulur, çalışan query'ler iptal edilir. Tarama salt okunurdur.",
                c -> {
                    double tgt = target(c, c.pick(30.0, 50.0, 65.0, 80.0));
                    return plan(c, pooled(c, "heavy-read", "/lab/chaos/heavy-read",
                                    p("scope", "business", "scanPct", "" + c.pick(25, 50, 100, 100),
                                            "errorPct", "" + c.err()), true),
                            new Control(DB_CPU_PCT, Scope.DB, tgt, 10),
                            List.of(Criterion.atLeast("DB CPU hedefin %80'i", DB_CPU_PCT, Scope.DB, Agg.P90, tgt * 0.8),
                                    Criterion.rise("query süresi artışı", QUERY_MEAN_MS, Scope.DB, Agg.P90, 1.2, 0.5,
                                            false)),
                            List.of(), params("targetDbCpuPct", tgt, "table", "reservation.booking"), false);
                }));

        add(new ScenarioDef("S07", "Temporary file pressure", "db-io",
                "Uygulama, belleğe sığmayan büyük sort'lar yapar; PostgreSQL ara sonucu diskteki temp dosyalarına "
                        + "yazar. Uzun süren sort'lar uygulamanın pool bağlantılarını tutar. Gerçek hayattaki "
                        + "karşılığı: work_mem'e sığmayan ORDER BY, hash join ya da büyük bir GROUP BY.",
                List.of("svc_* temp_file_limit=2GB (disk koruması)"),
                "sort query'lerini gönderen uygulama",
                "temp dosyaları, disk ve uygulamanın connection pool'u", 1, false,
                List.of("temp_files / temp_bytes sayaçları ve disk write artar; PostgreSQL logunda 'temporary"
                                + " file' satırları görülür",
                        "Sort query'leri pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "Aynı diski kullanan diğer query'ler yavaşlayabilir"),
                stop("temp_file_limit hataları yaygınlaşırsa",
                        "Veritabanı boyutu deney başından beri 1 GB'tan fazla artarsa"),
                "Yük durdurulur; temp dosyalarını PostgreSQL query bitince kendisi siler.",
                c -> {
                    double tgt = target(c, c.pick(5.0, 15.0, 40.0, 80.0));
                    return plan(c, pooled(c, "temp-spill", "/lab/chaos/temp-spill",
                                    p("kRows", "" + c.pick(100, 200, 400, 800), "errorPct", "" + c.err()), true),
                            new Control(TEMP_MB_PER_SEC, Scope.DB, tgt, 20),
                            List.of(Criterion.atLeast("temp yazımı hedefin %50'si (MB/s)", TEMP_MB_PER_SEC, Scope.DB,
                                    Agg.P90, tgt * 0.5)),
                            List.of(), params("targetTempMbPerSec", tgt), false);
                }));

        add(new ScenarioDef("S08", "Serialization conflicts", "lock",
                "Uygulamalar REPEATABLE READ isolation level'ında sıcak uçuşların iş satırlarını okuyup günceller "
                        + "(veri değişmez); bu arada satırı başka bir transaction güncellediyse PostgreSQL çakışan "
                        + "transaction'ı 'could not serialize access' (40001) hatasıyla iptal eder ve uygulama "
                        + "sınırlı sayıda retry yapar. Gerçek hayattaki karşılığı: yüksek isolation level kullanan "
                        + "ve iş akışlarıyla aynı kayıtlar üzerinde yarışan batch job'lar.",
                List.of("seed'de sıcak uçuşlar (lab.seed hot-flights)", "en az 2 uygulama"),
                "çakışan transaction'ları başlatan ilk uygulama",
                "sıcak uçuşların eşzamanlı güncellenen iş satırları (snapshot isolation)", 2, true,
                List.of("PostgreSQL logunda 'could not serialize access due to concurrent update' satırları "
                                + "ve rollback sayısında artış",
                        "Çakışan transaction'lar satırı kilitli tuttuğu sürece sıcak uçuşlara giden iş istekleri "
                                + "row lock için bekler",
                        "Retry yapan worker'lar pool'u doldurur; uygulamanın diğer istekleri bağlantı bekler"),
                stop(),
                "Yük durdurulur; açık transaction kalmaz. İş verisi değişmez.",
                c -> {
                    int hold = Math.min(5000, txMs(c, c.pick(50, 100, 150, 250)));
                    int lock = c.pick(0, 100, 300, 600);
                    String rec = "" + c.pick(4, 4, 2, 2);
                    String retries = "" + c.pick(1, 1, 2, 2);
                    int cycle = c.pick(1500, 1200, 900, 900);
                    List<Action> a = pooled(c, "serial", "/lab/chaos/serialization",
                            p("scope", "business", "records", rec, "holdMs", "" + hold, "lockMs", "" + lock,
                                    "retries", retries, "cycleMs", "" + cycle), false);
                    return plan(c, a, null,
                            List.of(Criterion.rise("rollback artışı (/s)", ROLLBACKS_PER_SEC, Scope.DB, Agg.MAX, 1.2,
                                            0.5, true),
                                    Criterion.part("40001 → workload hataları", WL_ERROR_PCT, own(c, "serial"), Agg.MAX,
                                            0.1, false)),
                            List.of(), params("hotFlights", rec, "holdMs", hold, "lockMs", lock,
                                    "apps", participants(c)), true);
                }));

        add(new ScenarioDef("S09", "Deadlock", "lock",
                "İki uygulama sıcak uçuşların iş satırlarını ters sırayla lock'lar ve birbirini bekler; PostgreSQL "
                        + "bunu 1 saniye sonra fark edip transaction'lardan birini 'deadlock detected' (40P01) "
                        + "hatasıyla iptal eder. Bu sürede aynı satırları isteyen iş istekleri de bekler. Gerçek "
                        + "hayattaki karşılığı: aynı kayıtları farklı sırayla güncelleyen iki kod yolu.",
                List.of("seed'de en az 2 sıcak uçuş", "deadlock_timeout=1s"),
                "row'ları ilk sırayla lock'layan uygulama",
                "ters sırayla lock'lanan iş satırı çiftleri", 1, false,
                List.of("pg_stat_database.deadlocks sayacı artar; PostgreSQL logunda 'deadlock detected' "
                                + "satırları görülür",
                        "Sıcak uçuşlara giden yazma istekleri, deadlock çözülene kadar (yaklaşık 1 sn + tutma "
                                + "süresi) row lock bekler",
                        "Katılan uygulamalarda 40P01 hataları ve retry'lar"),
                stop(),
                "Yük durdurulur; açık transaction kalmaz. İş verisi değişmez.",
                c -> {
                    double tgt = target(c, c.pick(2.0, 6.0, 15.0, 30.0));
                    int hold = txMs(c, c.pick(300, 300, 500, 800));
                    String pairs = "" + c.pick(4, 3, 2, 2);
                    String retries = "" + c.pick(0, 1, 1, 2);
                    int w = workersCap(c, c.pick(2, 4, 6, 8));
                    List<String> apps = participants(c);
                    List<Action> a = new ArrayList<>();
                    // Her uygulama iki tarafı da (a→b ve b→a) çalıştırır: iş satırları uygulamaya göre değişir
                    // (Baggage kendi sayaçlarını kilitler), bu yüzden taraflar farklı uygulamalara dağıtılırsa aynı
                    // satırlarda karşılaşmaz ve deadlock oluşmaz (canlı kalibrasyon, 2026-11-29).
                    int side = Math.max(1, w / 2);
                    for (String app : apps) {
                        for (String order : List.of("ab", "ba")) {
                            a.add(Action.loop("deadlock-" + order + "-" + app, app, "/lab/chaos/deadlock",
                                    p("scope", "business", "pair", "{pair:" + pairs + "}", "order", order,
                                            "holdMs", "" + hold, "retries", retries), 1, side, 0, true));
                        }
                    }
                    return plan(c, a, new Control(DEADLOCKS_PER_MIN, Scope.DB, tgt, 30),
                            List.of(Criterion.atLeast("deadlock gözlendi (/dk)", DEADLOCKS_PER_MIN, Scope.DB, Agg.MAX,
                                            Math.max(1, tgt * 0.3)),
                                    Criterion.part("40P01 → workload hataları", WL_ERROR_PCT,
                                            "deadlock-ab-" + c.initiator(), Agg.MAX, 0.1, false)),
                            List.of(), params("apps", apps, "pairs", pairs, "holdMs", hold), true);
                }));

        add(new ScenarioDef("S10", "Connection storm", "connection",
                "Uygulama, connection pool kullanmadan çok sayıda kısa ömürlü connection açıp kapatır ve rolünün "
                        + "connection limit'ini (40) doldurur; aynı anda pool bağlantılarını yeniler. Pool yeni "
                        + "bağlantı kuramadığı için iş istekleri bağlantı bekler. Gerçek hayattaki karşılığı: "
                        + "pool'suz çalışan bir script, yanlış ayarlanmış bir pool ya da restart / failover sonrası "
                        + "aynı anda bağlanan servisler.",
                List.of("rol CONNECTION LIMIT (40)", "max_connections"),
                "connection'ları açan uygulama",
                "rolün connection limit'i ve max_connections (connection slot'ları)", 1, false,
                List.of("DB connection kullanımı artar; connection kurma maliyeti CPU'yu artırır",
                        "Uygulamanın pool'u yeni bağlantı kuramaz ('too many connections for role'); iş istekleri "
                                + "bağlantı bekler, kritik yoğunlukta connection timeout alır",
                        "Etki tek uygulama seçildiğinde en belirgindir; birden fazla uygulamada toplam bağlantı "
                                + "max_connections'a göre kırpılır"),
                stop("DB connection kullanımı art arda 3 ölçümde %95'e ulaşırsa"),
                "Yük durdurulur; açılan connection'lar kısa süre içinde kendiliğinden kapanır ve pool "
                        + "bağlantılarını yeniden kurar.",
                c -> {
                    List<String> apps = participants(c);
                    // tüm uygulamaların storm'u birlikte max_connections'ın %85'ini aşmasın (pool'lar için ~45 slot).
                    // Bütçe önce deneyi başlatan uygulamaya verilir: rol limit'i dolmadan pool etkilenmez; bütçe eşit
                    // bölününce hiçbir uygulamada limit dolmuyordu (canlı kalibrasyon, 2026-11-29).
                    int budget = Math.max(8, (int) (c.cal().maxConnections() * 0.85 - 45));
                    int hold = txMs(c, c.pick(1000, 1500, 2500, 3000));
                    int w = c.pick(1, 3, 3, 3);
                    List<Action> a = new ArrayList<>();
                    Map<String, Integer> totals = new LinkedHashMap<>();
                    List<String> ordered = new ArrayList<>(apps);
                    if (ordered.remove(c.initiator())) {
                        ordered.add(0, c.initiator());
                    }
                    for (String app : ordered) {
                        // ilk uygulama bütçenin tamamını kullanabilir; kalan, diğerleri arasında bölünür
                        int globalCap = totals.isEmpty() ? budget
                                : Math.max(2, budget / (ordered.size() - totals.size()));
                        int free = c.cal().roleConnectionLimit() - c.cal().pool(app);     // pool dışında kalan rol slot'u
                        // MEDIUM ve üstü: pool'un kendi slot'ları da istenir (pool yenilenirken slot bulamaz)
                        int total = Math.min(globalCap, (int) (free * c.pick(0.3, 1.0, 1.0, 1.0)) + c.pick(0, 4, 8, 12));
                        if (c.custom() != null && c.custom().dbConnections() != null) {
                            total = Math.min(globalCap, c.custom().dbConnections());
                        }
                        int count = Math.max(1, Math.min(15, (int) Math.round(total / (double) w)));
                        totals.put(app, count * w);
                        budget = Math.max(2, budget - count * w);
                        a.add(Action.loop("storm-" + app, app, "/lab/chaos/connection-storm",
                                p("count", "" + count, "holdMs", "" + hold, "evictPool", "" + (c.i() >= 1)), w, w, 0,
                                false));
                    }
                    return plan(c, a, null,
                            List.of(Criterion.rise("DB connection kullanımı arttı (puan)", DB_CONNECTIONS_PCT, Scope.DB,
                                    Agg.MAX, 1.0, c.pick(3.0, 8.0, 12.0, 15.0), true)),
                            List.of("DB connections ≥ %95"),
                            params("stormConnectionsPerApp", totals, "holdMs", hold, "evictPool", c.i() >= 1), false);
                }));

        add(new ScenarioDef("S11", "Commit storm", "db-io",
                "Uygulama tek row'luk INSERT'leri ayrı ayrı commit eder: veri hacmi küçük, commit sayısı çok "
                        + "yüksektir ve her commit WAL'ın diske yazılmasını (fsync) bekler. Job'lar uygulamanın pool "
                        + "bağlantılarını tutar. Gerçek hayattaki karşılığı: döngü içinde her kaydı ayrı "
                        + "transaction'da yazan kod (batch yerine tek tek INSERT).",
                List.of("chaos.write_sink", "synchronous_commit=on"),
                "commit yükünü üreten uygulama",
                "WAL flush (commit yolu) ve uygulamanın connection pool'u", 1, false,
                List.of("Saniyedeki commit sayısı (TPS) ve WAL flush sıklığı artar; disk write küçük ama çok "
                                + "sık olur",
                        "Commit job'ları pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "Diğer uygulamaların commit'leri aynı WAL flush sırasına girer"),
                stop("Veritabanı boyutu deney başından beri 1 GB'tan fazla artarsa"),
                "Yük durdurulur ve deneyin yazdığı tablo temizlenir.",
                c -> {
                    double tgt = target(c, c.pick(200.0, 500.0, 1000.0, 2000.0));
                    int commits = Math.min(2000, unitsPerCall(c, tgt, 1.0));
                    return plan(c, pooled(c, "commit-storm", "/lab/chaos/commit-storm",
                                    p("commits", "" + commits, "payloadBytes", "64", "cycleMs", "" + CYCLE_MS), false),
                            null,
                            List.of(Criterion.atLeast("commit hızı hedefin %50'si (TPS)", DB_TPS, Scope.DB, Agg.AVG,
                                    tgt * 0.5)),
                            List.of(), params("commitsPerCall", commits, "targetTps", tgt), false);
                }));

        add(new ScenarioDef("S12", "Update churn / dead tuples", "db-maintenance",
                "Uygulama aynı row'ları sürekli ve toplu hâlde günceller; her UPDATE eski row sürümünü dead tuple "
                        + "olarak bırakır. Tablo, index'ler ve WAL büyür, autovacuum'un işi artar. UPDATE job'ları "
                        + "uygulamanın pool bağlantılarını tutar. Gerçek hayattaki karşılığı: sık güncellenen durum "
                        + "ya da sayaç tabloları; vacuum'un yetişemediği yoğun UPDATE trafiği.",
                List.of("V7 chaos şeması (chaos.churn)", "autovacuum açık"),
                "UPDATE yükünü üreten uygulama",
                "dead tuple birikimi, autovacuum ve uygulamanın connection pool'u", 1, false,
                List.of("Saniyede güncellenen row sayısı ve dead tuple sayısı artar; autovacuum worker'ları "
                                + "devreye girer",
                        "UPDATE job'ları pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "Disk write artar (tablo, index ve WAL birlikte)"),
                stop("Veritabanı boyutu deney başından beri 1 GB'tan fazla artarsa"),
                "Yük durdurulur; dead tuple'ları autovacuum temizler. Tablodaki row sayısı sabit olduğu için "
                        + "boyut sınırlı kalır.",
                c -> {
                    double tgt = target(c, c.pick(2000.0, 6000.0, 15000.0, 30000.0));
                    int batches = 5;
                    int rows = Math.max(1, Math.min(5000, unitsPerCall(c, tgt, 1.0) / batches));
                    return plan(c, pooled(c, "update-churn", "/lab/chaos/update-churn",
                                    p("rows", "" + rows, "batches", "" + batches, "cycleMs", "" + CYCLE_MS), false),
                            null,
                            List.of(Criterion.atLeast("update hızı hedefin %50'si", UPDATES_PER_SEC, Scope.DB, Agg.AVG,
                                            tgt * 0.5),
                                    Criterion.rise("dead tuple birikimi", DEAD_TUPLES, Scope.DB, Agg.MAX, 1.0, tgt,
                                            false)),
                            List.of(), params("rowsPerCall", rows * batches, "targetUpdatesPerSec", tgt), false);
                }));

        add(new ScenarioDef("S13", "Advisory lock contention", "lock",
                "Uygulamalar az sayıdaki advisory lock key'ini transaction boyunca tutar; aynı key'i isteyen "
                        + "diğer session'lar sırada bekler. Tablo ya da row lock'lanmaz; bekleyen her session bir "
                        + "pool bağlantısını tutar. Gerçek hayattaki karşılığı: 'aynı anda tek işlem çalışsın' diye "
                        + "advisory lock alan job'lar ya da PostgreSQL'in distributed lock olarak kullanılması.",
                List.of("en az 2 uygulama"),
                "key'i ilk alan uygulama",
                "advisory lock key'leri ve uygulamanın connection pool'u", 2, true,
                List.of("pg_locks'ta bekleyen advisory lock'lar (locktype = advisory) ve Lock wait event'i",
                        "Lock bekleyen job'lar pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "İş tabloları ve satırları lock'lanmaz; etki yalnız pool üzerinden gelir"),
                stop("lock_timeout hataları yaygınlaşırsa"),
                "Yük durdurulur; advisory lock'lar transaction bitince kendiliğinden bırakılır.",
                c -> {
                    int hold = Math.min(10000, txMs(c, c.pick(200, 400, 600, 1000)));
                    String keys = "" + c.pick(8, 4, 2, 1);
                    List<Action> a = pooled(c, "advisory", "/lab/chaos/advisory-lock",
                            p("keys", keys, "holdMs", "" + hold), false);
                    return plan(c, a, null,
                            List.of(Criterion.part("advisory workload'ı çalıştı", WL_CALLS_PER_SEC, own(c, "advisory"),
                                            Agg.AVG, 0.1, true),
                                    new Criterion("lock waiters gözlendi", LOCK_WAITERS, Scope.DB, Agg.MAX, true, 1.0, 0,
                                            0, c.i() >= 1, null)),
                            List.of(), params("keys", keys, "holdMs", hold, "apps", participants(c)), false);
                }));

        add(new ScenarioDef("S14", "Idle-in-transaction sessions", "connection",
                "Uygulama, kendi pool'undan aldığı bağlantılarda transaction başlatır ve commit / rollback "
                        + "etmeden bekler ('idle in transaction'; connection leak). Pool'daki bağlantı azalır, açık "
                        + "snapshot yüzünden vacuum eski row sürümlerini temizleyemez; lock tutulmaz. Gerçek "
                        + "hayattaki karşılığı: hata yolunda transaction'ı kapatmayan kod ya da uzun süre bağlantıyı"
                        + " elinde tutan bir işlem.",
                List.of("idle_in_transaction_session_timeout=30s"),
                "session'ları açık bırakan uygulama",
                "uygulamanın connection pool'u ve en eski snapshot", 1, false,
                List.of("pg_stat_activity'de 'idle in transaction' session sayısı ve en uzun transaction'ın yaşı "
                                + "artar; CPU ve I/O belirgin değişmez",
                        "Pool'un bir kısmı sürekli, kalanı aralıklarla tutulur: tümü tutulduğu anlarda iş istekleri "
                                + "bağlantı bekler; kritik yoğunlukta connection timeout (2 sn) alır",
                        "Açık snapshot yüzünden vacuum geride kalır"),
                stop("DB connection kullanımı art arda 3 ölçümde %95'e ulaşırsa"),
                "Açılan session'lar kapatılır; kapanmayan olursa PostgreSQL 30 sn sonra kendisi sonlandırır "
                        + "(idle_in_transaction_session_timeout).",
                c -> {
                    int hold = Math.min(25000, Math.max(3000, txMs(c, c.pick(8000, 12000, 15000, 15000))));
                    int burstHold = c.pick(0, 300, 1200, 2600);     // pool'un TÜMÜNÜN tutulduğu süre (3 sn'de bir)
                    List<Action> a = new ArrayList<>();
                    int longTotal = 0;
                    for (String app : participants(c)) {
                        int pool = c.cal().pool(app);
                        int longN = Math.max(1, (int) Math.ceil(pool * c.pick(0.25, 0.5, 0.5, 0.5)));
                        longTotal += longN;
                        a.add(Action.loop("idle-tx-" + app, app, "/lab/chaos/idle-in-tx",
                                p("sessions", "" + longN, "holdMs", "" + hold, "pooled", "true"), 1, 1, 0, false));
                        if (burstHold > 0 && pool > longN) {
                            a.add(Action.loop("idle-tx-burst-" + app, app, "/lab/chaos/idle-in-tx",
                                    p("sessions", "" + (pool - longN), "holdMs", "" + burstHold, "pooled", "true"), 1, 1,
                                    1.0 / 3, false));
                        }
                    }
                    return plan(c, a, null,
                            List.of(Criterion.atLeast("idle in transaction session'ları gözlendi", IDLE_IN_TX, Scope.DB,
                                            Agg.MAX, Math.max(1, longTotal * 0.6)),
                                    Criterion.atLeast("transaction yaşı (s)", LONGEST_XACT_SEC, Scope.DB, Agg.MAX,
                                            hold / 1000.0 * 0.5)),
                            List.of("DB connections ≥ %95"),
                            params("longSessions", longTotal, "holdMs", hold, "poolFullMs", burstHold,
                                    "poolFullEverySec", 3), false);
                }));

        add(new ScenarioDef("S15", "Parallel query fan-out", "db-cpu",
                "Uygulama, her biri birkaç parallel worker process'i kullanan query'ler gönderir; tek bir query "
                        + "aynı anda birden fazla CPU çekirdeğini meşgul eder ve eşzamanlı query'ler sunucunun ortak "
                        + "worker havuzunu tüketir. Query'ler uygulamanın pool bağlantılarını tutar. Gerçek "
                        + "hayattaki karşılığı: büyük tablolar üzerinde çalışan analitik ve rapor query'leri.",
                List.of("chaos.synthetic_data", "max_parallel_workers > 0"),
                "parallel query'leri gönderen uygulama",
                "parallel worker havuzu, CPU çekirdekleri ve uygulamanın connection pool'u", 2, false,
                List.of("Parallel worker process sayısı artar; CPU çekirdeklerinin çoğu aynı anda meşgul olur",
                        "Rapor query'leri pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "CPU paylaşıldığı için diğer uygulamalarda da p95 yükselebilir"),
                stop("DB CPU, güvenlik sınırını art arda 3 ölçümde aşarsa"),
                "Yük durdurulur, çalışan query'ler iptal edilir.",
                c -> {
                    // Ölçüm (2026-11-27, 6 vCPU): 2 worker'lı tek query ≈ 3 process ≈ %50 DB CPU. Yük, parallel
                    // worker sayısına göre değil DB CPU'ya göre (çağrı başına iş payıyla) kontrol edilir.
                    double tgt = target(c, c.pick(30.0, 45.0, 60.0, 75.0));
                    int perQuery = c.pick(1, 2, 2, 3);
                    return plan(c, pooled(c, "parallel-query", "/lab/chaos/parallel-query",
                                    p("workers", "" + perQuery, "scanPct", "" + c.pick(30, 50, 70, 100)), true),
                            new Control(DB_CPU_PCT, Scope.DB, tgt, 15),
                            List.of(Criterion.atLeast("parallel worker gözlendi", PARALLEL_WORKERS, Scope.DB, Agg.MAX, 1),
                                    Criterion.rise("DB CPU artışı", DB_CPU_PCT, Scope.DB, Agg.P90, 1.2, 5, false)),
                            List.of(), params("targetDbCpuPct", tgt, "workersPerQuery", perQuery,
                                    "apps", participants(c)), false);
                }));

        add(new ScenarioDef("S16", "Point-query flood", "db-cpu",
                "Uygulama çok sayıda küçük primary key query'si gönderir; her biri çok ucuzdur ama sayıları çok "
                        + "yüksektir. Yük, query başına sabit maliyetten (parse, plan, network round-trip) gelir ve "
                        + "döngüler uygulamanın pool bağlantılarını tutar; write yoktur. Gerçek hayattaki karşılığı:"
                        + " N+1 query pattern'i ya da döngü içinde tek tek lookup yapan kod.",
                List.of("chaos.synthetic_data"),
                "query selini üreten uygulama",
                "query işleme kapasitesi (TPS) ve uygulamanın connection pool'u", 1, false,
                List.of("Saniyedeki query / transaction sayısı (TPS) artar, query başına süre düşük kalır; "
                                + "CPU query sayısıyla orantılı yükselir",
                        "Lookup döngüleri pool'u doldurur; uygulamanın iş istekleri bağlantı bekler",
                        "Disk write ve lock sayısı değişmez"),
                stop("DB CPU, güvenlik sınırını art arda 3 ölçümde aşarsa"),
                "Yük durdurulur.",
                c -> {
                    double tgt = target(c, c.pick(500.0, 1500.0, 4000.0, 8000.0));
                    int queries = Math.min(5000, unitsPerCall(c, tgt, 1.0));
                    return plan(c, pooled(c, "point-queries", "/lab/chaos/point-queries",
                                    p("queries", "" + queries, "cycleMs", "" + CYCLE_MS), false),
                            null,
                            List.of(Criterion.atLeast("query hızı hedefin %50'si (TPS)", DB_TPS, Scope.DB, Agg.AVG,
                                            tgt * 0.5),
                                    Criterion.rise("DB CPU artışı", DB_CPU_PCT, Scope.DB, Agg.P90, 1.1, 3, false)),
                            List.of(), params("queriesPerCall", queries, "targetTps", tgt), false);
                }));

        add(new ScenarioDef("S17", "CPU + scan saturation", "combined",
                "İki yük birlikte uygulanır: CPU-intensive query'ler (S04) ve rezervasyon tablosunun sequential "
                        + "scan'i (S06). Veritabanı doygunluğa ulaşır; aynı veritabanını kullanan tüm uygulamaların "
                        + "query'leri yavaşlar. Gerçek hayattaki karşılığı: yoğun saatte çalışan ağır bir rapor ile "
                        + "index'siz bir query'nin üst üste gelmesi.",
                List.of("chaos.synthetic_data", "reservation.booking (seed)", "en az 2 uygulama"),
                "veritabanını doyuran uygulamalar",
                "PostgreSQL CPU, buffer cache, active session'lar ve uygulamaların connection pool'ları", 2, true,
                List.of("DB CPU yüksek kalır; active session sayısı ve ortalama query süresi artar",
                        "Tüm uygulamalarda p95 ve connection pool kullanımı yükselir; yüksek yoğunlukta pool "
                                + "timeout görülür"),
                stop("DB CPU, güvenlik sınırını art arda 3 ölçümde aşarsa"),
                "Yük durdurulur, çalışan query'ler iptal edilir.",
                c -> {
                    double tgt = target(c, c.pick(50.0, 65.0, 80.0, 88.0));
                    List<Action> a = pooled(c, "cpu-query", "/lab/chaos/cpu-query",
                            p("work", "" + c.pick(200, 300, 400, 400), "errorPct", "" + c.err()), true, 0.4);
                    a.addAll(pooled(c, "heavy-read", "/lab/chaos/heavy-read", p("scope", "business", "scanPct", "100"),
                            true, 0.25));
                    return plan(c, a, new Control(DB_CPU_PCT, Scope.DB, tgt, 10),
                            List.of(Criterion.atLeast("DB CPU hedefin %80'i", DB_CPU_PCT, Scope.DB, Agg.P90, tgt * 0.8),
                                    Criterion.rise("query mean latency artışı", QUERY_MEAN_MS, Scope.DB, Agg.P90, 1.3, 0.2,
                                            false)),
                            List.of(), params("targetDbCpuPct", tgt, "loadTypes", List.of("cpu-query", "heavy-read"),
                                    "apps", participants(c)), false);
                }));

        add(new ScenarioDef("S18", "In-memory sort pressure", "db-memory",
                "Uygulama, tamamı bellekte yapılan büyük sort'lar çalıştırır; temp dosyası yazılmaz, her backend "
                        + "onlarca MB bellek kullanır ve sort bitene kadar pool bağlantısını tutar. Gerçek hayattaki"
                        + " karşılığı: work_mem'in yüksek ayarlandığı bir sistemde aynı anda çalışan çok sayıda "
                        + "büyük sort ya da hash işlemi.",
                List.of("lab_os.host_stats() (DB bellek ölçümü)"),
                "sort query'lerini gönderen uygulama",
                "PostgreSQL backend belleği (DB_VM RAM) ve uygulamanın connection pool'u", 1, false,
                List.of("DB_VM bellek kullanımı artar (eşzamanlı sort sayısı × sort boyutu); CPU yalnız sort "
                                + "sırasında kısa süre yükselir",
                        "Temp dosyası yazılmaz (S07'nin tersi)",
                        "Sort'lar pool'u doldurur; uygulamanın iş istekleri bağlantı bekler"),
                stop("DB_VM bellek kullanımı %95'i aşarsa"),
                "Yük durdurulur; bellek query bitince serbest kalır.",
                c -> {
                    List<String> apps = participants(c);
                    int n = apps.size();
                    // bellek sert bir kaynaktır: uygulama başına en çok 12 eşzamanlı sort ve toplam boyut uygulama
                    // sayısına bölünür (üst sınır ≈ 12 × 110 MB ≈ 1,3 GB, kaç uygulama seçilirse seçilsin)
                    int mb = Math.max(16, c.pick(24, 48, 80, 110) / n);
                    // Sort bitince bellek holdMs boyunca CPU harcamadan tutulur. Ölçüm (2026-11-27): tutma olmadan
                    // art arda sort'lar 5 worker ile DB CPU'yu %97'ye çıkardı (yük belleğe değil CPU'ya biniyordu).
                    int hold = c.pick(3000, 2000, 2500, 4000);
                    List<Action> a = new ArrayList<>();
                    int total = 0;
                    for (String app : apps) {
                        int pool = c.cal().pool(app);
                        int w = Math.min(12, workersCap(c, c.pick(Math.max(1, pool / 4), pool, pool + 2, pool + 4)));
                        total += w;
                        a.add(Action.loop("memory-sort-" + app, app, "/lab/chaos/memory-sort",
                                p("workMemMb", "" + (mb * 2), "kRows", "" + (mb * 3), "holdMs", "" + hold), w, w, 0,
                                false));
                    }
                    return plan(c, a, null,
                            List.of(Criterion.part("sort workload'ı çalıştı", WL_CALLS_PER_SEC, own(c, "memory-sort"),
                                            Agg.AVG, 0.1, true),
                                    Criterion.rise("DB_VM bellek artışı (puan)", DB_MEM_PCT, Scope.DB, Agg.MAX, 1.0,
                                            c.pick(0.5, 1.5, 4.0, 8.0), false),
                                    Criterion.stays("temp dosyası yazılmadı", TEMP_MB_PER_SEC, Scope.DB, Agg.P90, 1.0, 1)),
                            List.of(), params("sortMb", mb, "holdMs", hold, "estimatedPeakMb", mb * total,
                                    "apps", apps), false);
                }));

        add(new ScenarioDef("S19", "Vacuum blocked by old snapshots", "combined",
                "İki yük birlikte uygulanır: idle in transaction session'ları eski snapshot'ı açık tutar (S14) ve "
                        + "yoğun UPDATE dead tuple üretir (S12); UPDATE'lerin bir kısmı sıcak uçuşların iş "
                        + "satırlarına gider (veri değişmez). Vacuum, açık snapshot yüzünden bu dead tuple'ları "
                        + "temizleyemez; satırların sürüm zinciri uzar ve aynı satırları okuyan iş istekleri "
                        + "yavaşlar. Gerçek hayattaki karşılığı: unutulmuş açık bir transaction yüzünden "
                        + "autovacuum'un işe yaramadığı ve tabloların şiştiği durum.",
                List.of("V7 chaos şeması (chaos.churn)", "seed'de sıcak uçuşlar", "en az 2 uygulama"),
                "snapshot'ı tutan ve UPDATE yükünü başlatan uygulama",
                "vacuum (en eski snapshot ve dead tuple'lar), sıcak uçuşların iş satırları", 2, true,
                List.of("En uzun transaction'ın yaşı artar; idle in transaction session'ları görülür",
                        "Güncellenen row sayısı artar; dead tuple sayısı autovacuum çalışsa da düşmez",
                        "Sıcak uçuşların iş satırları şişer: bu satırları okuyan ve güncelleyen iş istekleri "
                                + "yavaşlar; UPDATE job'ları pool'u doldurur"),
                stop("Veritabanı boyutu deney başından beri 1 GB'tan fazla artarsa"),
                "Session'lar kapatılır ve yük durdurulur; snapshot bırakılınca autovacuum dead tuple'ları temizler."
                        + " İş tablolarında boşalan yer yeniden kullanılır ama dosya boyutu küçülmez.",
                c -> {
                    double tgt = target(c, c.pick(2000.0, 5000.0, 10000.0, 20000.0));
                    int batches = 5;
                    int rows = Math.max(1, Math.min(5000, unitsPerCall(c, tgt, 0.6) / batches));
                    int bizBatches = c.pick(50, 100, 200, 400);     // çağrı başına iş satırı UPDATE turu
                    int hold = 25000;
                    List<Action> a = each(c, "snapshot-hold", "/lab/chaos/idle-in-tx",
                            p("sessions", "" + c.pick(1, 2, 3, 4), "holdMs", "" + hold), 1, 1, 0, false);
                    a.addAll(pooled(c, "update-churn", "/lab/chaos/update-churn",
                            p("rows", "" + rows, "batches", "" + batches, "cycleMs", "" + CYCLE_MS), false, 0.6));
                    a.addAll(pooled(c, "bloat-business", "/lab/chaos/update-churn",
                            p("scope", "business", "rows", "4", "batches", "" + bizBatches, "cycleMs", "" + CYCLE_MS),
                            false, 0.4));
                    return plan(c, a, null,
                            List.of(Criterion.atLeast("eski snapshot tutuldu (transaction yaşı, s)", LONGEST_XACT_SEC,
                                            Scope.DB, Agg.MAX, hold / 1000.0 * 0.5),
                                    Criterion.atLeast("update hızı hedefin %50'si", UPDATES_PER_SEC, Scope.DB, Agg.AVG,
                                            tgt * 0.5),
                                    Criterion.rise("dead tuple birikimi (vacuum temizleyemiyor)", DEAD_TUPLES, Scope.DB,
                                            Agg.MAX, 1.0, tgt * 5, false)),
                            List.of(), params("targetUpdatesPerSec", tgt, "snapshotHoldMs", hold,
                                    "businessUpdateRoundsPerCall", bizBatches,
                                    "loadTypes", List.of("idle-in-tx", "update-churn"), "apps", participants(c)), true);
                }));

        add(new ScenarioDef("S20", "Randomized mixed database load", "combined",
                "Tek başına güvenli olan yük tiplerinden 2–3'ü rastgele seçilir ve farklı uygulamalardan kademeli "
                        + "olarak başlatılır; aynı seed aynı seçimi üretir. Gerçek hayattaki karşılığı: nedeni tek "
                        + "olmayan, birden fazla sorunun üst üste bindiği incident'lar. Teşhis pratiği için uygundur.",
                List.of("CASCADE_POOL senaryolarının önkoşulları"),
                "seçilen yükleri başlatan uygulamalar",
                "PostgreSQL (birden fazla kaynak aynı anda) ve uygulamaların connection pool'ları", 2, true,
                List.of("Seçilen yük tiplerinin belirtileri birlikte görülür",
                        "Yükü başlatan uygulamaların iş isteklerinde etki gözlenir"),
                stop("Seçilen yüklerden herhangi birinin durma koşulu oluşursa"),
                "Tüm yükler durdurulur ve her biri kendi temizliğini yapar.",
                c -> composite(c, pickCascade(c.rnd(), c.i() >= 2 ? 3 : 2), true)));
    }

    static List<String> pickCascade(Random rnd, int n) {
        List<String> pool = new ArrayList<>(CASCADE_POOL);
        Collections.shuffle(pool, rnd);
        return List.copyOf(pool.subList(0, n));
    }

    /**
     * Birden fazla senaryoyu tek planda birleştirir (S20 ve rastgele mod paralel yürütme). Her alt senaryo
     * initiator'ı katılımcılardan sırayla alır (seed'e bağlı bir başlangıçtan; ardışık alt yükler farklı uygulamada); staggered=true ise başlangıçlar 20 s arayla kaydırılır.
     * Kontrol, ilk kontrollü alt senaryodan alınır; ölçütler birleşir ve yalnız ilk alt senaryonunkiler zorunludur.
     * Uygulama etkisi ölçütleri alt senaryolardan değil birleşik planın kendisinden gelir (seçilen yoğunlukta).
     */
    public Plan composite(Ctx c, List<String> ids, boolean staggered) {
        List<String> apps = participants(c).size() >= 2 ? participants(c) : c.cal().apps();
        List<Action> actions = new ArrayList<>();
        List<Criterion> crit = new ArrayList<>();
        LinkedHashSet<String> abort = new LinkedHashSet<>();
        Control control = null;
        boolean hot = false;
        Map<String, Object> parts = new LinkedHashMap<>();
        int first = c.rnd().nextInt(apps.size());       // alt yükler FARKLI uygulamalardan başlar (sırayla)
        for (int k = 0; k < ids.size(); k++) {
            ScenarioDef d = defs.get(ids.get(k));
            String init = apps.get((first + k) % apps.size());
            List<String> others = apps.stream().filter(a -> !a.equals(init)).toList();
            // birleşik etkide toplam yük budget'ı aşmasın: alt senaryolar bir seviye düşük yoğunlukta
            Ctx sub = new Ctx(init, d.minApps() > 1 || d.defaultAllTargets() ? others : List.of(init),
                    lower(c.intensity()), c.custom(), c.cal(), c.rnd());
            Plan p = d.plan().apply(sub);
            int off = staggered ? 20 * k : 0;
            for (Action a : p.actions()) {
                actions.add(a.renamed(d.id() + ":" + a.part()).offset(off + a.startOffsetSec()));
            }
            if (control == null && p.control() != null) {
                control = p.control().scope() == Scope.INITIATOR
                        ? new Control(p.control().metric(), Scope.INITIATOR, p.control().target(), p.control().tolerancePct())
                        : p.control();
            }
            for (Criterion cr : p.criteria()) {
                if (cr.metric().perApp()) {
                    continue;       // alt senaryonun uygulama etkisi ölçütleri: birleşik plan kendi ölçütünü ekler
                }
                Criterion x = cr.part() == null ? cr : new Criterion(cr.description(), cr.metric(), cr.scope(), cr.agg(),
                        cr.gte(), cr.absolute(), cr.factor(), cr.add(), cr.required(), d.id() + ":" + cr.part());
                crit.add(k == 0 ? x : x.optional());
            }
            abort.addAll(p.abortExtra());
            hot |= p.traffic() != null && p.traffic().hotRows();
            parts.put(d.id(), Map.of("initiator", init, "offsetSec", off, "parameters", p.parameters()));
        }
        // alt yükler farklı uygulamalardadır: etki, yüke katılan uygulamaların herhangi birinde aranır
        Ctx all = new Ctx(c.initiator(), apps, c.intensity(), c.custom(), c.cal(), c.rnd());
        crit.addAll(impact(all));
        if (control != null && control.scope() == Scope.INITIATOR) {
            control = null;        // alt senaryonun initiator'ı ana initiator ile aynı olmayabilir → sabit seviye
        }
        return new Plan(actions, control, crit, List.copyOf(abort), params("subScenarios", ids, "parts", parts),
                new BusinessTraffic(TRAFFIC_RPS, TRAFFIC_USERS, hot));
    }

    static Intensity lower(Intensity i) {
        return switch (i) {
            case MEDIUM -> Intensity.LIGHT;
            case HIGH -> Intensity.MEDIUM;
            case CRITICAL -> Intensity.HIGH;
            default -> i;
        };
    }

    /** UI / API için senaryo özeti (plan fonksiyonu hariç). */
    public static Map<String, Object> describe(ScenarioDef d) {
        return params("id", d.id(), "name", d.name(), "category", d.category(), "description", d.description(),
                "prerequisites", d.prerequisites(), "initiatorRole", d.initiatorRole(), "directTarget", d.directTarget(),
                "minApps", d.minApps(), "defaultAllTargets", d.defaultAllTargets(), "expectedImpact", d.expectedImpact(),
                "abortConditions", d.abortConditions(), "cleanup", d.cleanup(),
                "intensities", List.of(Intensity.LIGHT, Intensity.MEDIUM, Intensity.HIGH, Intensity.CRITICAL,
                        Intensity.CUSTOM));
    }
}

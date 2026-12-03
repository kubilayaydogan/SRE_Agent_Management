/* Agent Trace'te state alanlarının kısa açıklamaları (fare alanın üzerinde 1 sn durunca gösterilir).
   Önce tam yol ("report.status"), sonra yalnız alan adı aranır; dizi indeksleri yok sayılır.
   Kaynak: analiz state'i sre-agent/src/airlab_agent/graph.py (AgentState), danışma state'i backend/sre_platform/agent/chat.py (ChatState). */

const GLOSSARY: Record<string, string> = {
  // ---- danışma graph'i
  question: "Kullanıcının bu turda sorduğu soru.",
  messages: "Konuşmanın son mesajları. Model yanıt yazarken bağlam olarak kullanır.",
  digests: "Eski turların kısa özetleri (working memory). Uzun konuşmalarda geçmişi az yer kaplayarak taşır.",
  route: "Sorunun yapılandırılmış yorumu: intent, zaman aralığı ve uygulamalar. Hangi node'ların çalışacağını belirler.",
  "route.intent": "Sorunun türü: analyze (yeni analiz), history (geçmiş kayıtlar), compare (analiz + geçmiş), followup (önceki yanıt hakkında), smalltalk.",
  "route.minutes": "Soruda ya da arayüzde verilen süre: son kaç dakika incelenecek. Mutlak aralık verildiyse boştur.",
  "route.start_utc": "İncelenecek aralığın başlangıcı. Soruda ya da arayüzde mutlak aralık verildiyse dolar.",
  "route.end_utc": "İncelenecek aralığın bitişi. Soruda ya da arayüzde mutlak aralık verildiyse dolar.",
  baseline_start_utc: "Soruda açıkça verilen baseline aralığının başlangıcı. Verilmediyse boştur.",
  baseline_end_utc: "Soruda açıkça verilen baseline aralığının bitişi. Verilmediyse boştur.",
  focus_apps: "Soruda adı geçen ya da arayüzde seçilen uygulamalar. Analiz yine tüm uygulamaları kapsar.",
  history_scope: "Geçmiş sorularında aranacak kayıt türleri: investigation, incident, RCA, runbook, known issue, konuşma.",
  since_days: "Geçmiş araması için gün sınırı (ör. \"geçen hafta\" → 7).",
  mechanism: "Problemin türü (ör. row_lock, pool_saturation). Kurallarla tespit edilir ya da sorudan çıkarılır.",
  search_terms: "Geçmiş kayıtlarda aranacak anahtar kelimeler.",
  focus: "Konuşmanın odağı (working memory): son konuşulan uygulamalar, zaman aralığı ve problem. Eksik bilgili sorular buradan tamamlanır.",
  investigation: "Bu turda çalışan analizin özeti: risk score, severity, etkilenen uygulamalar ve Root Cause hipotezi.",
  last_investigation_id: "Konuşmadaki son investigation'ın kimliği. Takip soruları bu kayda bakar.",
  memory: "Hafızadan getirilen geçmiş kayıtlar: benzer investigation'lar, incident'lar, RCA'lar, runbook'lar ve known issue'lar.",
  answer: "Kullanıcıya gösterilen yanıt metni.",
  answer_source: "Yanıtı kimin yazdığı: model ya da (model kullanılamadıysa) kurallarla üretilen metin.",
  suggestions: "Yanıtın altında önerilen takip soruları.",

  // ---- analiz graph'i: girdiler
  run_id: "Bu çalıştırmanın kimliği. Trace, evidence ve rapor kayıtları bununla eşlenir.",
  mode: "Analizin nereden başlatıldığı: chat, manual, scheduled ya da watch.",
  window_source: "İncelenen aralığın nereden geldiği: kullanıcının sorusu, arayüz ya da varsayılan.",
  generated_at: "Analizin başlatıldığı an.",
  start: "İncelenen aralığın başlangıcı.",
  end: "İncelenen aralığın bitişi.",
  baseline_start: "Karşılaştırma döneminin (baseline) başlangıcı. Boşsa incelenen aralığın hemen öncesi kullanılır.",
  baseline_end: "Karşılaştırma döneminin (baseline) bitişi.",
  use_llm: "Açıklamayı modelin yazıp yazmayacağı. Kapalıysa metin kurallarla üretilir.",
  fixture: "Analiz gerçek Dynatrace verisi yerine kayıtlı test verisiyle mi çalışıyor.",
  notes: "Analize eklenen notlar (ör. odak uygulama, baseline'ın kaynağı). Yanıta ve rapora taşınır.",
  started_monotonic: "Süre ölçümü için başlangıç sayacı. Rapordaki toplam süre bundan hesaplanır.",

  // ---- plan
  windows: "Karşılaştırılan iki dönem: baseline (önceki dönem) ve window (incelenen aralık).",
  "windows.name": "Dönemin adı: baseline ya da window.",
  iterations: "Ek evidence turu sayısı. Sınıra ulaşınca agent daha fazla query çalıştırmaz.",

  // ---- collect
  results: "Sabit query kataloğundaki her sinyalin Dynatrace sonucu. Anahtar sinyalin adıdır.",
  dql: "Çalıştırılan DQL metni. Sabit katalogdan gelir; model yazmaz.",
  records: "Query'nin döndürdüğü satırlar. Büyükse yalnız özeti (satır sayısı, alanlar) tutulur.",
  query_id: "Query'nin Dynatrace tarafındaki kimliği.",
  dynatrace_query_id: "Query'nin Dynatrace tarafındaki kimliği.",
  elapsed_ms: "Query'nin süresi (milisaniye).",
  evidence_id: "Bu sonuçtan üretilen evidence kaydının kimliği (ev-…). Yanıttaki iddialar buna bağlanır.",
  notifications: "Dynatrace'in query için döndürdüğü uyarılar (ör. sonuç kırpıldı).",
  evidence: "Toplanan evidence kayıtları. Her bulgu bunlardan birine dayanır.",
  signal: "Evidence'ın hangi sinyalden geldiği (ör. uygulama latency'si, lock beklemeleri).",
  mcp_failure: "Dynatrace MCP bağlantısında hata olduysa nedeni. Doluysa analiz kısmi kalabilir.",
  budget: "Query bütçesi: kullanılan ve izin verilen query sayısı. Aşılırsa yeni query çalışmaz.",

  // ---- analyze
  features_summary: "Ham sonuçlardan çıkarılan ölçümler: her uygulama için baseline ve incelenen aralıktaki değerler.",
  "features_summary.baseline": "Önceki dönemde ölçülen değerler.",
  "features_summary.window": "İncelenen aralıkta ölçülen değerler.",
  quality: "Veri kalitesi değerlendirmesi: hangi sinyaller geldi, hangileri eksik. Data coverage buradan hesaplanır.",
  scores: "Kurallarla hesaplanan risk score ve bileşenleri. Model bu değerleri değiştiremez.",
  attribution: "Etkinin kime bağlandığı: tespit edilen problemler, etkilenen uygulamalar ve açıklanamayan etkiler.",
  mechanisms: "Tespit edilen problemler ve her birinin dayandığı evidence.",
  impacted: "Etkilenen uygulamalar ve etkinin nedeni.",
  unexplained_impacted: "Etkilenmiş görünen ama bilinen bir problemle açıklanamayan uygulamalar.",
  alternatives: "Değerlendirilen alternatif açıklamalar.",
  status: "Adımın ya da kaydın durumu (ör. OK, complete, partial).",
  extra_decision: "Ek evidence gerekip gerekmediği kararı ve gerekçesi. Kuralla verilir.",
  decision: "Verilen karar (ör. ek evidence topla ya da devam et).",
  reason: "Kararın gerekçesi.",
  next: "Bu adımdan sonra çalışacak node.",
  iteration: "Kaçıncı ek evidence turu olduğu.",

  // ---- extra_evidence / explain / finalize
  extra: "Ek evidence turlarında çalıştırılan query'lerin sonuçları.",
  explanation: "Bulguları anlatan metin. Model hesaplanmış bulgulardan yazar; skoru ve Root Cause'u değiştiremez.",
  explanation_source: "Açıklamayı kimin yazdığı: model ya da kurallar.",
  report: "Analizin son raporu: risk, etki, problemler, evidence ve açıklama. Investigation kaydına yazılır.",
  report_paths: "Raporun dosya olarak yazıldığı yollar (yalnız dosyaya yazma açıksa).",
  errors: "Analiz sırasında oluşan hatalar. Boş değilse sonuç kısmi olabilir.",
  step_summary: "Node'un ne yaptığının kısa özeti. Agent Trace adım listesinde gösterilir.",

  // ---- step_summary alanları
  analysis_window: "İncelenen aralık.",
  baseline_window: "Karşılaştırma dönemi.",
  baseline_source: "Baseline'ın nereden geldiği: kullanıcı ya da varsayılan.",
  signals_requested: "Toplanması istenen sinyal sayısı.",
  signals: "Toplanan sinyaller.",
  outcomes: "Query sonuçlarının dağılımı (başarılı, boş, hatalı).",
  queries_used: "Şimdiye kadar çalıştırılan query sayısı.",
  data_quality: "Veri kalitesinin özeti.",
  risk: "Risk değerlendirmesi: score, severity ve bileşenleri.",
  components: "Risk score'u oluşturan bileşenler ve ağırlıkları.",
  evidence_ids: "Bu adımın dayandığı evidence kimlikleri.",
  failed_signals: "Alınamayan sinyaller.",
  keys: "Ek turda çalıştırılan query'lerin adları.",
  next_reason: "Sonraki adımın neden seçildiği.",
  llm_called: "Bu adımda model çağrıldı mı.",
  model: "Kullanılan model.",
  outcome: "Çağrının ya da kaydın sonucu.",
  source: "Değerin kaynağı.",
  duration_ms: "Süre (milisaniye).",
  input_tokens: "Modele gönderilen token sayısı.",
  output_tokens: "Modelin ürettiği token sayısı.",
  structured_output: "Model yapılandırılmış (şemalı) çıktı mı verdi.",
  report_id: "Raporun kimliği.",
  partial_reasons: "Rapor kısmiyse nedenleri (ör. eksik sinyal, MCP hatası).",
  elapsed_s: "Analizin toplam süresi (saniye).",
  llm_calls: "Analizdeki model çağrısı sayısı.",

  // ---- rapor alanları
  id: "Kaydın kimliği.",
  kind: "Kaydın türü.",
  data_coverage: "Hesap için gereken verinin ne kadarı toplanabildi (0–1).",
  causality: "Root Cause hipotezi ve ona ne kadar güvenildiği (confidence).",
  data_gaps: "Eksik kalan veriler.",
  true_zero_signals: "Verisi gelen ve değeri gerçekten sıfır olan sinyaller (eksik veriyle karıştırılmaz).",
  human_review: "İnsan incelemesi gerektiren noktalar.",
  extra_evidence: "Ek turlarda toplanan evidence.",
  score: "Risk score (0–100). Kurallarla hesaplanır.",
  band: "Risk score'un seviyesi: düşük, orta, yüksek, kritik.",
  severity: "Sorunun seviyesi: düşük, orta, yüksek, kritik ya da unknown.",
  confidence: "Root Cause hipotezine ne kadar güvenildiği: yüksek, orta, düşük.",
  coverage: "Data coverage: gereken verinin ne kadarı toplanabildi (0–1).",
  affected_apps: "Etkilenen uygulamalar.",
  source_apps: "Etkinin kaynağı olarak görülen uygulamalar.",
};

/** JSON path'i (a.b[0].c) için açıklama. Önce indekssiz tam yol, sonra son iki parça, sonra alan adı aranır. */
export function describeStateKey(path: string): string | undefined {
  const parts = path.replace(/\[\d+\]/g, "").split(".").filter(Boolean);
  if (!parts.length) return undefined;
  const last = parts[parts.length - 1];
  return GLOSSARY[parts.join(".")] ?? (parts.length > 1 ? GLOSSARY[`${parts[parts.length - 2]}.${last}`] : undefined) ?? GLOSSARY[last];
}

/** Değerin yanına yazılan kısa not: tek başına okunamayan değerler için (ör. süre sayacı). */
export function stateValueHint(path: string, value: unknown): string | undefined {
  const key = path.replace(/\[\d+\]/g, "").split(".").pop();
  if (key === "started_monotonic" && typeof value === "number") return "süre sayacı (saniye) · tarih ya da saat değildir, yalnız geçen süreyi ölçmek içindir";
  return undefined;
}

# SRE Agent Platform — GitHub Dokümantasyon Görevi

## 1. Amaç ve çalışma kuralları
Senior SRE, AI Engineer, Software Architect ve Technical Writer olarak repository'nin tamamını incele. GitHub üzerinde Türkçe, profesyonel, sade ve gezilebilir bir dokümantasyon merkezi oluştur. Hem son kullanıcıya hem teknik okuyucuya hitap et. Teknik terimleri koru ve ilk kullanımda açıkla. Mevcut dokümanları ve ekran görüntülerini değerlendir; doğru içerikleri koru. Kaynak kod, bağımlılık manifestleri, Compose dosyaları, migration, API rotaları, frontend ve testler doğruluk kaynağıdır. Aşağıdaki kapsam öneridir; yalnızca gerçekten mevcut özellikleri belgeleyip eksikleri açıkça belirt. Uygulama kodunu, konfigürasyonu ve çalışan Agent davranışını değiştirme.

## 2. Dosya yapısı
- README.md
- docs/INSTALLATION.md
- docs/USER_GUIDE.md
- docs/TECH_STACK.md
- docs/TECHNICAL_ARCHITECTURE.md
- docs/AGENT_ARCHITECTURE.md
- docs/WORKFLOWS.md
- docs/SCREENSHOTS.md
- docs/assets/screenshots/
- docs/assets/diagrams/ (gerektiğinde)

Mevcut dokümantasyon yapısı uygunsa tekrar üretmek yerine uyumlu biçimde güncelle. Tüm bağlantılar GitHub uyumlu göreli bağlantılar olsun.

## 3. Ana README.md
Projenin amacı, çözdüğü SRE problemleri, hedef kullanıcıları, temel özellikleri, gerçek bir platform ekran görüntüsü (varsa), kısa teknoloji özeti, hızlı başlangıç ve dokümantasyon bağlantı tablosu yer alsın. Kurulum Kılavuzu, Kullanıcı Kılavuzu, Teknoloji Yığını, Teknik Mimari, Agent Mimarisi, Çalışma Akışları ve Ekran Görüntüleri bağlantıları görünür olsun. Mevcut lisans ve katkı bilgilerini koru. Doğrulanmamış badge, başarı metriği veya pazarlama iddiası ekleme.

## 4. Kurulum Kılavuzu — INSTALLATION.md
- Desteklenen işletim sistemleri, doğrulanabilen sürümler, gerekli araçlar ve kaynak gereksinimleri; ölçülmemiş donanım değerlerini öneri olarak etiketle.
- Repository klonlama, çalışma dizini, bağımlılık kurulumu, Docker/Compose ve varsa native geliştirme kurulumu.
- Environment variable tablosu: isim, amaç, ilgili servis, zorunluluk, güvenli örnek değer. Gerçek secret kullanma.
- PostgreSQL, pgvector, migration, Agent veri deposu ve izlenen veritabanı ayrımı; yalnızca mevcutsa.
- Dynatrace/MCP bağlantısı, gereken izinler, LLM provider seçimi ve varsa aktif/pasif failover yapılandırması.
- Servisleri doğru sırada başlatma, gerçek port ve URL'ler, sağlık kontrolü, ilk Agent çalıştırma, durdurma ve temel hata çözümü.
- Komutların hangi dizinde ve shell'de çalışacağını, beklenen sonucu ve doğrulama adımını belirt. Test edilmeyen adımları açıkça işaretle. Üretim sistemlerinde veya dış servislerde izinsiz değişiklik yapma.

## 5. Kullanıcı Kılavuzu — USER_GUIDE.md
Gerçek menü ve ekran adlarına göre platformu tanıt. Her özellik için amaç, erişim yolu, ön koşullar, adım adım kullanım, örnek senaryo, beklenen sonuç ve varsa ekran görüntüsü bağlantısı ver. Mevcutsa dashboard, soru-cevap, risk skoru ve RCA, zamanlanmış Agent, Agent Builder, import/export, model yönetimi, Memory, Middleware, Guardrails, Context Inspector, MCP Logging, Agent State Logging, LLM Monitoring ve Chaos Controller ekranlarını açıkla. Gömülü Agent ile kullanıcı tarafından oluşturulan Agent'ları ayır. Teknik ayarların çalışma üzerindeki etkisini ve risklerini anlat. Gerçek yetkilendirme davranışını doğrula. Kullanıcıya ait olmayan veya uygulanmamış ekranları uydurma.

## 6. Teknoloji Yığını — TECH_STACK.md
Frontend, backend, Agent runtime, orchestration, LLM, MCP, veri depolama, observability, container ve test teknolojilerini tablo halinde göster. Teknoloji, doğrulanmış sürüm/sürüm aralığı, kullanım amacı ve kaynak dosya referansı ekle. Sabitlenmemiş sürümü sabitmiş gibi yazma. Teknoloji tercih nedenlerini kod veya mevcut karar kayıtları desteklemiyorsa mimari değerlendirme olarak etiketle.

## 7. Teknik Mimari — TECHNICAL_ARCHITECTURE.md
Sistem bağlamı, bileşenler, frontend/backend ilişkisi, API, veri katmanı, dış entegrasyonlar, deployment topolojisi, servisler arası protokoller, güven sınırları ve hata davranışını açıkla. GitHub uyumlu Mermaid diyagramları oluştur: system context, container/component ve deployment. Diyagramları gerçek bağlantılara göre çiz; olmayan servis veya bağlantı ekleme. Önemli bileşenler için göreli kaynak kod bağlantıları ver.

## 8. Agent Mimarisi — AGENT_ARCHITECTURE.md
Agent runtime, graph/node/edge, state, tool calling, MCP, LLM provider, prompt/context yönetimi, memory/checkpointing, middleware, guardrails, structured output, risk scoring, evidence/RCA, retry/failover ve observability bileşenlerini mevcut implementasyona göre açıkla. Gömülü Agent ve custom Agent lifecycle ayrımını göster. Graph diyagramı ve bileşen sorumluluk tablosu oluştur. Gerçek node, class ve fonksiyon adlarını kaynak bağlantılarıyla destekle. Modelin gizli düşünce zincirini görünür veri gibi sunma; yalnızca uygulamanın gerçekten kaydettiği state, mesaj ve olayları belgeleyebilirsin.

## 9. Çalışma Akışları — WORKFLOWS.md
Mevcutsa aşağıdaki akışları Mermaid sequenceDiagram veya flowchart ile göster:
- Kullanıcı sorusu → Agent → LLM/MCP → kanıt analizi → yanıt
- Zamanlanmış Agent çalışması
- Dynatrace MCP veri toplama ve korelasyon
- Risk skoru ve RCA üretimi
- Agent graph node geçişleri ve state değişimleri
- LLM retry/failover ve hata akışları
- Guardrail/middleware kararları
- Memory retrieval ve persistence
- Agent Builder oluşturma, seçme, çalıştırma ve import/export
- Chaos senaryosu → izlenen sistem → Agent analizi
Her akışta tetikleyici, ön koşul, bileşenler, başarılı/hatalı yollar ve çıktı açıklansın. Yalnızca mevcut akışları göster.

## 10. Ekran Görüntüleri — SCREENSHOTS.md
Repository'deki mevcut görselleri incele ve güncel arayüzle uyumunu kontrol et. Güvenli yerel test ortamı ve uygun tarayıcı aracı mevcutsa gerçek çalışan platformdan ekran görüntüsü al. Üretim verisi, token, API key, müşteri verisi, hassas URL veya kimlik bilgisi kullanma. Örnek/sentetik veri tercih et. Sahte ekran görüntüsü veya mockup üretip gerçekmiş gibi gösterme. Ekran görüntüsü alınamıyorsa nedeni ve kullanıcının eklemesi gereken ekranları listele; kırık görsel bağlantısı bırakma. Görselleri docs/assets/screenshots/ altında açıklayıcı kebab-case isimlerle sakla. Her görsel için ekran adı, amacı, nasıl erişileceği ve görünen temel işlevleri belirt. README ve User Guide'da ilgili görselleri göreli bağlantılarla kullan. Mevcut görselleri izinsiz silme.

## 11. Görsel ve dil standartları
Türkçe başlıklar, tutarlı terminoloji, kısa paragraflar, kod bloklarında shell dili, okunabilir tablolar, GitHub uyumlu Mermaid ve açıklayıcı görsel alt metinleri kullan. Uzun içeriklerde içindekiler ekle. Aynı bilgiyi farklı dosyalarda tekrar etmek yerine bağlantı ver. Gereksiz emoji ve badge kullanımından kaçın. Teknik doğruluğu pazarlama dilinin önünde tut.

## 12. Doğrulama ve teslim
Tüm göreli bağlantıları, dosya yollarını, görselleri, Mermaid sözdizimini, komutları, teknoloji sürümlerini ve environment variable isimlerini kontrol et. Mümkün olan güvenli yerel kurulum ve smoke testlerini gerçekleştir; çalıştırılmayan kontrolleri belirt. Secret sızıntısı olmadığını kontrol et. Yalnızca dokümantasyon ve güvenli görsel dosyalarını oluştur/güncelle. Commit/push yapma. Sonuçta değişen dosyaları, doğrulanan kontrolleri, test edilemeyen adımları, eksik ekran görüntülerini ve kullanıcı müdahalesi gerektiren engelleri raporla. Sadece plan sunma; dosyaları gerçekten oluştur.

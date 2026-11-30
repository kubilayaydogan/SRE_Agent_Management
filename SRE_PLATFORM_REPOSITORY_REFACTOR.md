# SRE Agent Platformu — Repo ve klasör yapısını iyileştirme

## Amaç

SRE Agent Platformu’nda kaynak kodun, testlerin, konfigürasyonun ve çalıştırma dosyalarının yerini daha kolay bulunur hâle getir. Repo incelemesinden hareketle gerekli taşıma, yeniden adlandırma ve referans düzeltmelerini bu oturumda uygula. Bu görev yapısal refaktör kapsamındadır. Mevcut çalışma akışlarını ve dış sözleşmeleri koru.

## 1. Mevcut yapıyı çıkar

- Varsa `CLAUDE.md`, `AGENTS.md`, README, paket manifestleri ve çalıştırma talimatlarını oku. `git status --short` ile kullanıcı değişikliklerini belirle ve koru.
- Git tarafından izlenen dosyalardan başlayarak kök dizini, bağımsız servisleri, paketleri ve giriş noktalarını çıkar. Build çıktıları, sanal ortamlar, cache, yerel veriler ve vendor dizinlerini kaynak ağacından ayır.
- Repoda varsa frontend, API, gömülü agent runtime, Agent Builder, scheduler, MCP ve LLM entegrasyonları, konfigürasyon, veritabanı migration’ları, testler, Docker Compose ve lab servislerinin sahipliğini ve bağımlılıklarını belirle.
- Her öneriyi gözlenen bir sorunla ilişkilendir. Örneğin bir modülü bulmak zor olabilir, kökte farklı servislere ait dosyalar karışabilir veya iki bileşen birbirinin iç paketlerine bağımlı olabilir.
- Mevcut test, build ve yerel başlatma komutlarından uygulanabilir olanları değişiklik öncesinde çalıştır. Başlangıçtaki hataları kaydet.

## 2. Hedef yapıyı seç

Kısa bir mevcut ve hedef ağaç ile eski yol → yeni yol eşlemesi çıkar. Sonra uygulamaya geç.

- Bağımsız build veya dağıtımı olan bileşenlerin sınırlarını repo yapısında görünür kıl. Bir servis içindeki ilişkili dosyaları mevcut framework kurallarına uygun biçimde aynı paket veya özellik altında topla.
- Agent tarafında mevcut kod bunu destekliyorsa graph ve node’ları, run yürütmesini ve entegrasyon adaptörlerini sorumluluklarına göre yerleştir. Test, fixture, prompt, şema ve migration gibi öğeleri onları kullanan bileşenden kolay bulunacak bir yerde tut.
- Kök dizinde repo genelinden kullanılan giriş noktalarını ve ortak belgeleri kolay erişilebilir tut. Bir dosya framework, CI veya Docker tarafından kökten keşfediliyorsa yerleşimi seçerken bu davranışı hesaba kat.
- `apps/`, `services/`, `packages/`, `infra/` ve `docs/` olası klasör adlarıdır. Yalnızca repo ölçeğine ve gerçek sahipliğe uyanları seç. Genel amaçlı `common/` veya `utils/` altına ilgisiz kodları yığma. Var olan proje yapısı yeterliyse yerel düzenlemelerle ilerle.

## 3. Taşımaları uygula

- İlişkili dosyaları küçük gruplar hâlinde taşı. Her grupta dosyaları, iç referansları ve çalıştırma girişlerini birlikte düzelt. Git diff’inde taşıma ile içerik değişikliğinin izlenebilmesini sağla. Sadece harf büyüklüğü değişen adlarda geçici ad kullanarak Windows ve Linux uyumunu koru.
- Python paket ve dinamik importlarını, CLI entry point’lerini, frontend alias’larını, asset yollarını ve test keşfini kontrol et. Prompt, fixture ve şema dosyalarının çalışma dizini değiştiğinde de desteklenen giriş noktalarından bulunabildiğini doğrula.
- Docker build context, Dockerfile COPY, Compose profilleri, bind mount, env_file, healthcheck, çalışma dizini, CI path filtreleri ve script yollarını kontrol et. Windows kullanımı belgelenmişse ilgili PowerShell komutlarını da güncelle.
- Gömülü ve özel agent’ların seçim ve çalıştırma davranışını, manuel ve zamanlanmış tetiklemeleri, API rotalarını, event ve export şemalarını, env değişkeni adlarını ve ayar önceliğini koru. İçe aktarılan agent tanımları, checkpoint ve plugin ayarları modül yolu saklıyorsa eski kayıtların yüklenebildiğini doğrula. Gerekiyorsa mevcut uyumluluk mekanizmasını kullan.
- Migration kimliklerini ve sırasını, volume adlarını ve kalıcı veri yollarını koru. Kişisel değişiklikleri, secret’ları ve yerel veri dosyalarını taşıma veya Git’e ekleme. Yapısal ihtiyaç dışındaki davranış değişikliklerini, bağımlılık güncellemelerini ve toplu formatlamayı kapsam dışında tut.
- README’de eski yollara işaret eden komut ve bağlantıları güncelle. Çalışmayı yerel değişikliklerle tamamla. Commit, push ve deploy yapma.

## 4. Doğrula ve teslim et

- Repo içinde eski yolları ara. Kalan her referansın geçerli olduğundan emin ol. `git diff --check` ve `git status --short` ile son değişiklikleri incele.
- Başlangıçta çalıştırılan test ve build komutlarını tekrarla. Etkilenen servislerin import, başlatma, frontend build, migration keşfi ve Compose config kontrollerini repo araçlarıyla çalıştır. Çalıştırma giriş noktasını taşıdıysan uygun yerel smoke test yap. Dış servislere erişim gerekiyorsa mevcut fixture veya mock’ları kullan.
- Etkilendiyse gömülü agent ile manuel soru ve scheduler akışını, Agent Builder’ın mevcut import/export davranışını ve eski ayar veya kayıtların okunmasını doğrula.
- Sonuçta önemli taşımaları eski → yeni yollarla, seçilen yapının gerekçesini, güncel çalıştırma komutlarını ve test sonuçlarını özetle. Başlangıçta var olan hataları ve çalıştırılamayan kontrolleri nedenleriyle belirt. İşlevsel bir regresyon görürsen teslimden önce düzelt.

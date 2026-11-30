# GitHub README Documentation Task

## Amaç
SRE Agent ve SRE Agent Platform için profesyonel, anlaşılır ve GitHub üzerinde doğrudan yayınlanabilir bir İngilizce README.md hazırla. Odak noktası proje tanıtımı, teknoloji yığını ve kurulumdur. Ayrı ayrı kapsamlı operasyon dokümanları oluşturma.

## Kaynak kod analizi
- Repository yapısını, mevcut README'yi, bağımlılık dosyalarını, Dockerfile ve Compose dosyalarını, örnek environment dosyalarını ve başlangıç scriptlerini incele.
- Gerçek teknolojileri, sürümleri, servisleri, entegrasyonları ve kurulum komutlarını belirle. Doğrulanmamış özellikleri ekleme.

## README içeriği
1. **Project Overview:** Projenin amacı, SRE Agent ile platformun ilişkisi ve çözdüğü problemler.
2. **Key Features:** Gerçekte mevcut olan özelliklerin kısa tanıtımı.
3. **Tech Stack:** Frontend, backend, AI/LLM, agent orchestration, database, observability, MCP, infrastructure ve testing kategorilerinde teknoloji, doğrulanabilen sürüm ve kullanım amacı. Mevcut olmayan kategorileri çıkar.
4. **Architecture:** GitHub uyumlu Mermaid diyagramı ile servisler, agent, veri kaynakları ve entegrasyonlar arasındaki ilişkiler.
5. **Prerequisites:** Gerekli yazılımlar, sürümler ve harici servisler. Doğrulanmamış donanım gereksinimlerini kesin değer olarak sunma.
6. **Installation & Configuration:** Repository clone, çalışma dizini, bağımlılıklar, environment ayarları, veritabanı hazırlığı, migration ve servis başlatma adımları. Mevcut Docker Compose ve lokal kurulum yöntemlerini desteklendikleri ölçüde açıkla. Dynatrace MCP, LLM API ve diğer entegrasyonların gerçekten gerekli ayarlarını belirt. Zorunlu ve opsiyonel değişkenleri ayır. Agent veritabanı ile izlenen veritabanını karıştırma.
7. **Quick Start:** Platforma erişim adresi, ilk agent çalıştırma ve temel sağlık kontrolü. Gerçek portları ve endpointleri kullan.
8. **Project Structure:** Önemli klasörlerin kısa açıklaması; gereksiz dosya ağacı üretme.
9. **Troubleshooting:** Sık karşılaşılabilecek birkaç kurulum sorunu ve doğrulanabilir çözümü.

## Yazım ve güvenlik kuralları
- İngilizce, sade, teknik ve profesyonel bir dil kullan. GitHub Flavored Markdown, kod blokları, tablolar ve uygun Mermaid diyagramı kullan.
- Komutların hangi dizinde ve hangi işletim sisteminde çalıştırılacağını belirt. Kopyalanabilir komutlar üret.
- Gerçek API key, token, parola, özel IP veya hassas konfigürasyonları yayımlama. Placeholder kullan.
- Mevcut uygulama kodunu, servis davranışlarını veya konfigürasyonları değiştirme. Kurulum engellerini raporla.
- Test edilmemiş komutları test edilmiş gibi gösterme. Güvenli ve mümkün olan doğrulamaları yap; dış servis erişimi veya kimlik bilgisi gerektiren kontrollerin durumunu belirt.
- Gereksiz rozet, pazarlama iddiası, uydurma ekran görüntüsü, lisans veya repository URL'si ekleme.
- Mevcut README'deki geçerli önemli bilgileri koru. Tek ana README.md dosyasında kal; tekrarları önle.

## Teslimat ve kabul kriterleri
Repository kökündeki README.md dosyasını oluştur veya güncelle. Bir geliştirici README üzerinden projenin amacını ve teknoloji yığınını anlayabilmeli, ön koşulları tamamlayabilmeli ve desteklenen kurulum yolunu izleyerek sistemi başlatabilmelidir. Son yanıtta değiştirilen dosyayı, yapılan doğrulamaları ve doğrulanamayan adımları kısaca raporla. Sadece taslak sunma; README.md dosyasını gerçekten düzenle.

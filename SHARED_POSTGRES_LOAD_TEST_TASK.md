# Chaos Lab — Paylaşımlı PostgreSQL etkisinin LLM ile analizi

## Amaç

Mevcut Chaos Lab’da dört uygulama aynı PostgreSQL veritabanını kullanıyor. Kullanıcı, Chaos Controller üzerinden bir veya birden fazla uygulama seçer. Seçilen uygulamalar mevcut senaryo mekanizmasıyla PostgreSQL’de yük oluşturan işlemler yapar. Diğer uygulamalar arka planda halihazırdaki işlerini sürdürür. SRE Agent, Dynatrace ve mevcut telemetri kaynaklarından kanıtları toplar. LLM, PostgreSQL üzerindeki yükün diğer uygulamaları nasıl etkilediğini yorumlar.

## Uygulama

1. Repoda Chaos Controller’ın uygulama seçimini, senaryo yürütmesini, koşu kayıtlarını, Dynatrace MCP araçlarını ve SRE Agent analiz akışını incele. Dört uygulamanın ortak PostgreSQL hedefini ve telemetri servis kimliklerini eşle. Eksik bağlantıları mevcut bileşenler içinde tamamla.
2. Mevcut Chaos Lab ekranından bir veya birden fazla kaynak uygulama ve senaryo seçilebilsin. Seçilmeyen uygulamalar otomatik olarak gözlem kapsamına girsin. Bu analiz için en az bir uygulama gözlem kapsamında kalsın. Seçilmeyen uygulamalara ilave trafik gönderme, senaryo tetikleme veya yeniden başlatma uygulama.
3. Her koşuda koşu kimliğini, kaynak ve gözlemlenen servisleri, yürütülen işlemleri, PostgreSQL hedefini ve her kaynağın gerçek başlangıç/bitiş zamanını kaydet. Kısmi veya başarısız çalışmayı analiz girdisine dahil et.
4. Senaryo öncesi, senaryo sırası ve toparlanma dönemlerinde telemetriyi karşılaştırılabilir aralıklarla sorgula. Gözlemlenen uygulamanın mevcut HTTP iş isteklerini, zamanlanmış görevlerini veya DB işlemlerini kullan. Health check ya da container’ın ayakta olması iş trafiği sayılmaz.
5. Ölçüm farklarını ve örnek sayılarını kodda hesapla. Koşu bilgilerini, kanıt referanslarını ve ölçüm özetlerini mevcut LLM sağlayıcısına yapılandırılmış girdi olarak ver. LLM’in raporunu mevcut koşu veya SRE Agent sonuç ekranına bağla. Analiz yeniden denendiğinde kaos senaryosu yeniden tetiklenmesin.

## Toplanacak kanıtlar

| Kapsam | Örnek ölçümler |
|---|---|
| Seçilen uygulama | Tetiklenen işlem, yürütme sayısı, DB span süresi, servis kimliği ve zaman damgası |
| PostgreSQL | Aktif/bekleyen bağlantılar, lock ve wait event, varsa blocker/waiter eşleşmesi, sorgu ve transaction süreleri, CPU ve disk I/O |
| Arka plandaki uygulama | Mevcut iş işlem sayısı ve hızı, yeterli örnek varsa p95, hata oranı, timeout, DB span süresi ve varsa bağlantı havuzu beklemesi |
| Alternatif nedenler | Ortak uygulama hostunun CPU/bellek doygunluğu, rutin iş hacmi veya işlem karışımı değişikliği, çakışan başka koşular |

Dynatrace MCP ile mevcut metrik, trace ve log kaynaklarını kullan. Her kanıtın zaman aralığını, kaynağını ve varsa sorgu veya trace referansını sakla. Eksik ölçümleri ve yetersiz örneklemi belirt. Birden fazla kaynak seçildiyse uygulama bazında atıf için trace, sorgu, oturum veya lock zinciri gibi servisle eşleşen kanıt ara. Yalnızca eşzamanlı metrik hareketi varsa ilişkiyi olası olarak ifade et.

## LLM raporu

- Türkçe kısa özet ve kanıta dayalı etki zinciri sun. Hangi seçili uygulamanın hangi işlemi yaptığını, PostgreSQL’de neyin değiştiğini ve bunun hangi arka plan işine nasıl yansıdığını belirt.
- Seçilmeyen her uygulama için gözlenen iş operasyonunu, yük öncesi ve yük sırasındaki değerleri, farkı, yük sonrası toparlanmayı ve kanıt referanslarını göster.
- Uygulama başına “Etki gözlendi”, “Etki gözlenmedi” veya “Kanıt yetersiz” sonucunu ver. Rutin iş işlemi gözlenmediyse veya örneklem yetersizse “Kanıt yetersiz” kullan.
- Kaynak atfının gücünü ve kanıtla desteklenen alternatif nedenleri açıkla. Metrik veya trace kimliği uydurma. Varsa mevcut risk skoru hesaplama akışından gelen skoru rapora ekle.

## Doğrulama ve teslim

- Bir kaynak seçildiğinde kalan üç, iki kaynak seçildiğinde kalan iki uygulamanın aynı koşu içinde gözlemlendiğini doğrula. Rutin trafiğin mevcut akışından geldiğini kontrol et.
- Raporun koşu kimliğine bağlandığını ve kanıtlarına geri dönülebildiğini doğrula. Etki gözlenmeyen koşuyu ve telemetri veya rutin trafik yetersizliği durumunu ayrı ayrı kontrol et.
- Lab erişimi varsa mevcut kaos senaryolarını kullanarak kontrollü tek ve çoklu kaynak koşularını çalıştır. LLM raporunu gerçek ölçümlerle karşılaştır. Erişim yoksa yapılabilen doğrulamaları tamamla ve canlı ortamda doğrulanması gereken noktaları belirt.
- Değişen dosyaları, mevcut ekrandan senaryoyu başlatma ve rapora erişme adımlarını, doğrulama sonuçlarını teslim et.

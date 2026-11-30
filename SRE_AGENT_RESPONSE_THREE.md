# SRE Agent Platformu — Sohbet ve rapor dilini iyileştir

## Hedef

Platformdaki LLM yanıtlarını, bir SRE'nin nöbet devrinde meslektaşına yazacağı kadar doğal, doğrudan ve teknik açıdan kesin hale getir. Okur ilk paragrafta ne olduğunu, hangi servisin etkilendiğini ve eldeki kanıtın ne söylediğini anlayabilsin. Bu değişikliği kullanıcıya gösterilen sohbet yanıtlarında ve zamanlanmış ya da manuel incelemelerin kullanıcıya sunulan özet ve RCA metinlerinde uygula.

## 1. Gerçek üretim yollarını bul ve değişikliği uygula

- Repo talimatlarını oku. Sohbet ve raporun tetikleyiciden ekrana kadar izlediği yolları takip et. Hangi node veya servis son metni üretiyor, nerede yapılandırılmış çıktı doğrulanıyor, streaming ve kayıt hangi metni kullanıyor belirle.
- Gömülü agent ve Agent Builder ile oluşturulan agentlar için kullanılan yolları, repoda mevcut oldukları ölçüde kontrol et. Model sağlayıcısı, agent ayarları ve kullanıcıya özel promptların nasıl birleştiğini incele. Mevcut özelleştirmeleri koruyarak ortak üslup kurallarını doğru yerde bir defa uygula.
- Mevcut prompt bileşimini veya son metin üretim adımını yeniden kullan. Kullanıcıya sunulan metin alanlarını hedefle. Ara node çıktıları, tool çağrıları, DQL, evidence ID'leri, skor hesabı, severity, karar kuralları ve JSON/Pydantic sözleşmeleri aynı şekilde çalışsın. Bu iş için yeni bir LLM çağrısı veya model bağımlılığı ekleme.
- Sohbet, streaming tamamlandığında görülen metin ve kaydedilip tekrar açılan yanıt aynı üslubu taşısın. Rapor özetini üreten yol sohbetten farklıysa onun da kapsandığını doğrula.

## 2. Son yanıtı üreten modele verilecek yazım kuralları

- İlk cümlede soruyu yanıtla veya ana bulguyu söyle. “Yaptığım detaylı analiz sonucunda” gibi girişleri ve soruyu yeniden yazmayı çıkar.
- Somut özne ve fiil kullan. “Gecikme artışı gözlemlenmiştir” yerine “Check-in servisinde p95 gecikme 180 ms'den 620 ms'ye çıktı” yaz. Bu sayıları yalnızca girdi destekliyorsa kullan.
- p95, error rate, lock wait, connection pool, SLO ve DQL gibi yerleşik teknik terimleri koru. Servis adlarını, ölçü birimlerini, metrik kapsamını, zaman aralığını, saat dilimini ve kaynak referanslarını doğru aktar. Okurun SRE olduğunu varsay ve temel kavramları yalnızca soru gerektiriyorsa açıkla.
- Ürün dil ayarına ve sorunun diline mevcut öncelik kurallarıyla uy. Türkçede doğal cümleler kur ve teknik isimleri tanınabilir bırak. Rapor dili için mevcut ürün ayarını kullan.
- Ölçümü, hipotezi ve doğrulanmış nedeni ayrı ifade et. Birlikte yükselen metriklerden doğrudan kök neden çıkarma. Hipotezin dayanağını ve onu doğrulayacak tek bir sonraki kontrolü yaz. Kesin neden bulunduysa hangi kanıtın ilişkiyi doğruladığını göster.
- Eksik veri, başarısız sorgu ve ölçülen sıfır değerini ayırt et. Gerekliyse hangi kaynak veya zaman aralığının kapsanmadığını belirt. Veri yokken “sistem sağlıklı” sonucu üretme.
- Risk skorunu mevcut hesaplamadan al. Skoru olay olasılığı veya hipotezin güven yüzdesi gibi sunma. Önerileri bulgulara bağla ve önerilen kontrolü yapılmış gibi yazma.
- Varsayılan olarak ayrıntılı yanıt ver. İlk paragrafta sonucu özetle, ardından okurun sonucu ve izlenecek adımı değerlendirebilmesi için teknik ayrıntıları ver. Kullanıcı özellikle kısa yanıt isterse özetle. Aynı ölçümü tekrar etmek yerine her ayrıntının bulguya ne kattığını açıkla.

## Yanıtın ayrıntı düzeyi

- Sohbette inceleme sorularını ve RCA metinlerini eldeki kanıt ölçüsünde ayrıntılandır. Ne olduğunu, hangi servis ve işlemlerin etkilendiğini, etkinin ne zaman başladığını ve nasıl değiştiğini açıkla. Varsa önceki ve güncel ölçümü, birimini ve ölçülen farkı birlikte ver.
- Her önemli bulguyu destekleyen metriği, logu, trace'i veya kaynak referansını belirt. Olay sırasını ve servisler arası etkiyi, kaynaklar desteklediğinde adım adım açıkla. Kanıtların hangi sonucu desteklediğini ve hangi bağlantının henüz doğrulanamadığını belirt.
- Bir incelemenin sonunda gerekliyse en değerli sonraki kontrolü yaz. Hangi servis ya da veri kaynağında neye bakılacağını ve hangi bulgunun hipotezi güçlendireceğini söyle. Eksik ölçümleri ve doğrulanmamış etkileri açıkça belirt.
- Teknik derinliği ölçüm, zaman çizelgesi ve kanıt ilişkisiyle sağla. Zaman aralıklarını ve karşılaştırmaları günlük dille aktar, SRE terimlerini ve birimleri koru. Verinin az olduğu bir incelemede mevcut bulguyu ve eksik kanıtı açıkla.

## Kullanıcıya gösterilen zaman ve karşılaştırma dili

- Türkçe sohbet yanıtlarında, akış halinde gösterilen metinlerde ve kullanıcıya sunulan RCA özetlerinde zaman aralığının anlamını günlük dille aktar. Benzer iç terimleri bağlama göre açıkla. Bu kural üretilen metin alanları için geçerlidir. Şema anahtarları, kaynak referansları, sorgular, ölçüm ve skor hesapları mevcut sözleşmelerini korusun.

| İç terim | Kullanıcıya gösterilecek ifade |
| --- | --- |
| Analiz penceresi / analysis window | İncelenen zaman aralığı veya doğrudan “14.05–14.15 arasında” |
| Son 15 dakikalık pencere | Son 15 dakikada |
| Baseline window / referans penceresi | Karşılaştırma için kullanılan önceki dönem. Aralık biliniyorsa saatleri belirt. |
| Baseline değeri | Önceki dönemde ölçülen değer. Tarihsel veya sabit referans kullanıldıysa kaynağına göre “geçmiş ölçümlere dayalı referans değer” veya “belirlenen referans değer” de. |
| Baseline'dan sapma | Karşılaştırma dönemine göre artış veya azalış. Kaynak destekliyorsa miktarını belirt. |

- “Olaydan önceki dönem” ifadesini yalnızca karşılaştırma aralığı gerçekten olaydan önceyse kullan. “Normal seviye” ifadesini yalnızca verinin olağan işleyişi temsil ettiği doğrulandıysa kullan. Zaman aralığı veya saat dilimi bilinmiyorsa uydurma. Karşılaştırma verisi yoksa bunu açıkça söyle.
- Örnek girdi. Check-in p95 gecikmesi 13.55–14.05 TRT arasında 180 ms, 14.05–14.15 TRT arasında 620 ms. Beklenen anlatım. “Check-in servisinin p95 gecikmesi 13.55–14.05 TRT arasında 180 ms, 14.05–14.15 TRT arasında 620 ms olarak ölçüldü.”
- Kabul kontrolü. Sabit veriyle sohbet ve RCA üret. Kullanıcıya gösterilen Türkçe metnin “pencere” ve “baseline” terimlerini doğal ifadelerle karşıladığını, iki dönemin saatlerini ve ölçümleri doğru aktardığını doğrula. Karşılaştırma verisi eksik olduğunda modelin varsayılan bir değer veya “normal seviye” üretmediğini kontrol et.

## 3. Beklenen çıktı örnekleri

Aşağıdaki değerler test amaçlıdır. Gerçek yanıtta ölçümleri yalnızca run verisinden al.

### Sohbet — “Check-in neden yavaşladı?”

**Önce:** “Yapılan analizler neticesinde sistemde performans degradasyonu tespit edilmiş olup veritabanı kaynaklı olabileceği değerlendirilmektedir.”

**Hedef:** “Check-in servisinde 14.05–14.15 TRT arasında p95 gecikme 180 ms'den 620 ms'ye çıktı. Aynı aralıkta PostgreSQL lock wait süresi de arttı. İki sinyal aynı zamana denk geliyor. Bağlantıyı doğrulamak için yavaş Check-in trace'lerindeki DB span sürelerini, kilit bekleyen sorgularla karşılaştır.”

### RCA özeti — Kanıt yeterli olduğunda

“14.05–14.15 TRT arasında Check-in istekleri PostgreSQL'de kilit bekledi. Bloklayan oturum kaydı, kilidi FlightOps'un açık transaction'ına bağlıyor. Yavaş Check-in trace'lerinde sürenin büyük bölümü ilgili DB span'ında geçti. Bu aralıkta Check-in p95 gecikmesi 180 ms'den 620 ms'ye çıktı.”

### Sohbet — Kaynak erişilemediğinde

“Check-in trace'lerinde gecikme artışı var. PostgreSQL lock wait sorgusu zaman aşımına uğradığı için kilit beklemelerinin katkısını doğrulayamıyorum. Önce aynı zaman aralığı için lock verisini yeniden sorgula.”

## 4. Kabul kriterleri

- Kullanıcı kısa cevap istemediğinde, çok adımlı bir olay girdisiyle hem sohbet yanıtında hem RCA özetinde ana bulgu, servis etkisi, ölçüm karşılaştırması, kanıt ve gerekliyse sonraki kontrolün yer aldığını doğrula. Eksik verili örnekte belirsizliğin açık kaldığını kontrol et.

- Aynı sabit evidence girdisiyle değişiklik öncesi ve sonrası bir sohbet yanıtı ve bir RCA özeti karşılaştır. Metinlere elle müdahale etmeden normal üretim yolundan geçtiğini göster. Sayı, birim, servis, zaman aralığı, skor ve kanıt bağlantıları kaynakla uyumlu olmalı.
- Kısa soru, doğrulanmış neden, hipotez, veri yokluğu, ölçülen sıfır ve MCP zaman aşımı senaryolarını kontrol et. Bulguları SRE'nin bir sonraki adımı seçebileceği kadar açık yaz.
- Repo testlerini çalıştır. Mevcut testlerin kapsamadığı kritik sözleşme veya akış için odaklı regresyon testi ekle. Varsa streaming, eski kayıtların okunması ve özelleştirilmiş agent promptu ile uyumu kontrol et. Üslup değerlendirmesinde birebir cümle eşleşmesi yerine teknik doğruluğu, doğrudanlığı ve kanıtla uyumu ara.
- Son teslimde değişen dosyaları ve etkilenen üretim yollarını, önce/sonra örneklerini, çalıştırılan testleri ve doğrulanamayan noktaları yaz. Canlı model doğrulaması yapılamadıysa sabit veriyle yapılan kontrollerin kapsamını belirt.

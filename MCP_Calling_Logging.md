SREAirlab platformuna ana menüden erişilen “MCP Çağrıları” sayfası ekle. Sayfanın amacı Agent’ın MCP sunucularına hangi istekleri gönderdiğini, hangi yanıtı aldığını ve bu çağrının hangi Agent çalışmasına ait olduğunu incelemek.

Önce mevcut MCP istemcisini, Agent run modelini, yetkilendirmeyi ve frontend bileşenlerini incele. Çağrıları gerçek MCP istemcisi üzerinden kaydet ve mevcut altyapıyı yeniden kullan. Kapsam Agent’ın MCP tool çağrıları (`tools/call`) ile sınırlı olsun.

## Çağrı listesi

- Her mantıksal tool çağrısı için bir satır göster. Aynı çağrının retry denemelerini detayda grupla.
- Sütunlar: başlangıç zamanı, connector/sunucu, tool, Agent adımı, durum, süre ve varsa kayıt sayısı.
- Tarih aralığı, connector, tool, durum ve `run_id` ile filtrele. En yeni çağrılar üstte olsun ve sunucu tarafında sayfalama kullan.
- Agent run detayına bu sayfayı ilgili `run_id` filtresiyle açan bir bağlantı ekle.

## Çağrı detayı

Kullanıcı satıra tıkladığında şu bilgileri göster:

- İstek: MCP metodu, tool adı ve gerçekten gönderilen parametrelerden oluşturulan güvenli önizleme. Örneğin sorgu başlangıcı, sorgu bitişi, limit ve varsa sorgu anahtarı.
- Dynatrace sorgusu: Varsa sorgu anahtarı, güvenli DQL şablon önizlemesi ve baseline veya incident gibi sorgu penceresi.
- Yanıt özeti: durum, süre, varsa HTTP durum kodu, kayıt sayısı, güvenli hata özeti ve kanıt kaydına bağlantı.
- Denemeler: her retry için sıra numarası, süre ve sonuç.
- İlişkili çalışma: `mcp_call_id`, `run_id`, Agent adımı ve run detayına bağlantı.

Başarılı çağrı, başarılı boş sonuç, timeout, yetki hatası ve MCP tool hatasını ayırt et. HTTP 200 içinde dönen MCP tool hatasını başarısız olarak göster. Kayıt sayısı uygulanamıyorsa alanı boş göster.

## Saklama ve erişim

Güvenli istek önizlemesini connector veya tool bazlı alan listesiyle oluştur. Token, header, ham DQL, ham MCP yanıtı ve Dynatrace log içeriğini çağrı kayıtlarına yazma. Liste ve detay API’lerinde kullanıcının yalnızca erişim yetkisi olan çağrıları görebildiğini doğrula.

Mevcut kalıcı çağrı veya run event altyapısını kullan. Gerekirse platform veritabanına MCP çağrı kayıtlarını ekle. Çağrı kaydının yazılamaması Agent’ın sonucunu değiştirmesin.

Başarı, boş sonuç, timeout, retry, HTTP 200 içindeki tool hatası ve yetkisiz erişim durumlarını doğrula. Sonunda değişen dosyaları ve doğrulama sonuçlarını paylaş.
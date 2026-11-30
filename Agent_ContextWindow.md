SRE platformuma, Platform menüsü altında “Context Windows” adlı bir sayfa ekle. Backend ve frontend değişikliklerini uygula. Sayfa, her LLM çağrısında context window kullanımını, ayrılan çıktı bütçesini ve girdi dağılımını gerçek çalışma verileriyle göstersin.

Önce repoyu incele. Mevcut LLM istemcisini, LangGraph node’larını, callback/middleware mekanizmasını, run ve trace kayıtlarını, API ve frontend yapısını bul. Context Inspector, Agent Logging ve LLM Monitoring mevcutsa bunların veri kaynaklarını, tasarım bileşenlerini ve detay bağlantılarını yeniden kullan. Mevcut agent’ın promptlarını, tool seçimlerini ve çalışma akışını koru. Bu özellik gözlem amaçlıdır.

## Ölçüm ve kayıt

Ölçümü node bazında tek kayıt olarak değil, her gerçek LLM çağrısı bazında yap. Bir node aynı run içinde birden çok çağrı yapabilir. Retry girişimlerini ayrı çağrılar olarak kaydet ve aralarındaki ilişkiyi göster.

Mevcut ortak LLM çağrı katmanına veya uygun callback’e bağlan. Manuel inceleme, periyodik tarama ve varsa diğer model çağrıları aynı mekanizmadan geçsin. Şu alanları mümkün olduğunda kaydet:

- run_id, call_id, node adı, çağrı sırası, sağlayıcı, model, zaman ve durum.
- Modelin context window kapasitesi ve bu bilginin kaynağı.
- Çağrı öncesi tahmini girdi token sayısı, varsa yapılandırılmış çıktı sınırı ve platformun ayırdığı çıktı bütçesi.
- Çağrı sonrasında sağlayıcının bildirdiği girdi ve çıktı token sayıları.
- Varsa cached input token sayısı ve sağlayıcı tarafından ayrı bildirilen reasoning token sayısı. Sağlayıcının tanımına göre bunları üst toplamın alt kalemi olarak göster ve çifte sayma.
- Girdi dağılımı: sistem talimatları, kullanıcı mesajı, geçmiş, özet, node’dan aktarılan state, RAG, MCP/tool sonuçları, tool tanımları ve structured output şeması. Yalnızca modele gerçekten gönderilen içeriği say. Bileşen bazında kesin ölçüm yoksa “Tahmini” olarak etiketle. Dağıtamadığın farkı “Diğer / sağlayıcı ek yükü” olarak göster.
- Mevcut context hazırlama akışı bu bilgiyi üretiyorsa hangi içeriklerin dahil edildiğini, özetlendiğini veya çıkarıldığını ve gerekçesini kaydet. Bu bilgi yoksa “Ölçülmedi” göster.

Çağrı öncesi bütçeyi ve çağrı sonrası kullanımı ayrı göster. Sağlayıcı giriş ve çıkışı toplam context sınırına dahil ediyorsa, planlanan doluluk için tahmini girdi + ayrılan çıktı bütçesini, gerçekleşen doluluk için bildirilen girdi + çıktı kullanımını esas al. Sağlayıcı farklı bir hesap kullanıyorsa ona uy. Model kapasitesi veya gerekli token verisi bilinmiyorsa yüzde hesaplama. Eksik değerleri sıfırla doldurma. Streaming çağrıda final usage varsa onu kullan. Hata alan çağrıyı da listede göster ve context limit hatasını genel hatalardan ayır.

## Sayfa

Üst alanda seçilen zaman aralığındaki toplam çağrı sayısını, en yüksek ölçülen doluluğu ve context limit hatası sayısını göster.

Çağrı tablosunda zaman, run, node, çağrı sırası, model, girdi token sayısı, çıktı token sayısı, context doluluğu ve durum yer alsın. Zaman, run ID, node, model ve duruma göre filtrele. En yüksek doluluğa göre sıralama ve mevcut backend yaklaşımına uygun sayfalama ekle.

Satıra tıklanınca detay paneli aç. Bu panelde:
- Planlanan bütçeyi ve gerçekleşen kullanımı ayrı göster.
- Girdi bileşenlerinin dağılımını çubuk grafikle göster.
- Her değerin sağlayıcı ölçümü mü, yerel tahmin mi, yoksa bilinmiyor mu olduğunu belirt.
- Varsa dahil edilen, özetlenen ve çıkarılan içeriklerin referanslarını göster.
- Mevcut Context Inspector veya Agent Logging sayfasına run_id ve call_id ile bağlantı ver. Mevcut kayıtlar çağrı düzeyinde eşleşmiyorsa yalnızca run bağlantısını kullan.

Panelde token sayıları, kaynak türleri ve güvenli referanslar yeterli. Ham prompt, cevap, MCP payload’ı veya log içeriğini bu özellik için yeniden saklama. Mevcut yetkilendirmeyi ve veri erişim sınırlarını uygula. Telemetri kaydındaki bir hata agent çalışmasını kesmesin.

## Kabul kriterleri

1. Aynı run içinde analyze node’u iki kere LLM’e giderse iki ayrı satır görünür.
2. Dynatrace MCP çıktısı özetlenerek modele gönderildiyse girdi dağılımında ham çıktının değil, gönderilen özetin token sayısı yer alır.
3. Model kapasitesi bilinmiyorsa panel doluluğu “Bilinmiyor” gösterir.
4. Eski run’lar ve usage bilgisi eksik çağrılar sayfada hata oluşturmaz.
5. Retry, streaming ve context limit hataları panelde kendi durumlarıyla görünür.
6. Gerçek bir kayıt veya mevcut test düzeneği üzerinden backend → API → UI akışını doğrula. Kullanıcıya örnek veriyi gerçek telemetri gibi gösterme.

Projeye uygun migration gerekiyorsa ekle. İlgili kontrolleri çalıştır. Sonunda değişen dosyaları, ölçümün hangi katmanda yapıldığını ve hangi alanların sağlayıcı ölçümü ya da tahmin olduğunu kısaca raporla.
SRE Agent Platformuma, “Platform” menüsü altında “Agent Middleware”
adında bir yönetim ve izleme sayfası ekle.

Önce repository’yi incele, ardından mevcut mimariye uygun şekilde
özelliği uçtan uca uygula. Yalnızca tasarım veya mock ekran üretme.

1. MEVCUT MİMARİYİ İNCELE

Şunları belirle:
- Agent giriş noktaları ve çalışma modları.
- LangChain create_agent ve/veya özel LangGraph StateGraph kullanımı.
- LLM çağrılarının ve MCP tool çağrılarının gerçekleştiği noktalar.
- Mevcut logging, tracing, guardrails, settings ve persistence yapıları.
- Frontend, backend, authentication ve authorization yaklaşımı.

Gerçekte erişmediğin dosyalar veya mevcut olmayan entegrasyonlar
hakkında varsayımda bulunma.

Mevcut çalışan agentin davranışını koru. Yeni özelliği mevcut
yapılara entegre et; aynı işlevi yapan paralel sistemler oluşturma.

2. TEMEL AYRIMLAR

Middleware tanımı:
Kodda kayıtlı, belirli hook noktalarında çalışan kontrol bileşeni.

Middleware yapılandırması:
Etkinlik durumu, kapsam, sıra ve doğrulanmış parametreler.

Middleware execution event:
Bir middleware’in belirli bir agent çalışmasında yürütülmesi.

Bu üç kavramı veri modelinde ve arayüzde ayrı ele al.

LangChain middleware hook’larının özel LangGraph node’larını veya
doğrudan MCP istemci çağrılarını otomatik yakaladığını varsayma.
Gerçek çağrı yollarına uygun adapter/wrapper kullan.

3. SAYFA YAPISI

A) Genel Bakış

Şunları göster:
- Kayıtlı ve etkin middleware sayısı.
- Middleware execution sayısı.
- Engellenen işlem sayısı.
- Middleware hata sayısı.
- Politika kararı için bekleyen işlem sayısı, destekleniyorsa.
- Middleware’in eklediği gecikme.
- Zaman içindeki çalışma ve engelleme trendi.

Middleware’in kendi işlem süresi ile sardığı LLM/tool çağrısının
toplam süresini ayrı göster. Ölçülemeyen değerleri uydurma.

B) Middleware Kataloğu

Tablo alanları:
- Ad ve açıklama.
- Tür: logging, authorization, validation, retry, limit,
  redaction, context veya custom.
- Desteklenen hook’lar.
- Etkinlik durumu.
- Kapsam.
- Çalışma sırası veya önceliği.
- Yapılandırma sürümü.
- Son güncelleme.
- Son çalışma sonucu.

Filtreler:
Ad, tür, hook, durum ve kapsam.

İşlemler:
Detay görüntüleme, yapılandırma düzenleme, izin veriliyorsa
etkinleştirme/devre dışı bırakma, sıralama ve dry-run.

Arayüzden rastgele Python/JavaScript kodu çalıştırma.
Yönetim ekranı yalnızca kodda kayıtlı ve onaylı middleware
bileşenlerini yapılandırabilsin.

C) Middleware Detayı

Göster:
- Amaç ve açıklama.
- Çalıştığı hook’lar.
- Uygulandığı agent/model/connector/tool kapsamı.
- Parametre şeması ve mevcut değerler.
- Maskelenmiş yapılandırma JSON’u.
- Yapılandırma sürüm geçmişi.
- Son execution kayıtları.
- Performans ve hata istatistikleri.

Parametre formunu mümkünse backend’in sağladığı doğrulama
şemasından üret.

D) Execution Explorer

Her execution için:
- execution_id
- run_id
- thread_id, varsa
- trace_id/span_id, varsa
- parent_execution_id, varsa
- middleware adı ve sürümü
- hook
- hedef model/tool/connector
- tool_call_id, varsa
- attempt_no, varsa
- başlangıç/bitiş zamanı
- middleware overhead ve wrapped call süresi
- sonuç: success/error
- karar: allow/block/modify/short_circuit/not_applicable
- kısa gerekçe ve hata kodu

Kullanıcı bir kaydı açınca:
- Maskelenmiş önceki ve sonraki veri görünümü.
- JSON diff.
- Değiştirilen alanlar.
- Uygulanan politika.
- Devam ettirildi mi, engellendi mi, cache’den mi döndü?
- İlgili run/trace/tool çağrısına bağlantı.

Alanlar kaydedilmiyorsa “yakalanmadı” veya “desteklenmiyor”
göster; örnek veriyle doldurma.

E) Run Timeline

Seçilen agent çalışması için gerçek yürütme sırasını göster:
- Agent başlangıcı.
- Model öncesi hook’lar.
- Model wrapper’ları.
- Model yanıtı sonrası hook’lar.
- Tool wrapper’ları.
- Tekrarlanan model/tool döngüleri.
- Agent tamamlanması, hata veya kesinti.

Paralel tool çağrılarını ve iç içe wrapper’ları doğru göster.
Yalnızca zaman damgasına dayanarak sahte bir sıralama oluşturma;
parent/child ilişkisi ve gerekli sıra bilgilerini kaydet.

4. RUNTIME ENTEGRASYONU

Mevcut mimarinin desteklediği noktalara entegre ol:
- before_agent
- before_model
- after_model
- after_agent
- wrap_model_call
- wrap_tool_call
- Gerekliyse özel graph node wrapper’ları.
- Doğrudan MCP çağrıları için uygun istemci wrapper’ı.

Desteklenmeyen hook’ları arayüzde açıkça belirt.

Özel graph node wrapper’larını LangChain’in yerleşik hook’ları
gibi etiketleme.

Middleware sıralamasını kullanılan framework’ün gerçek
semantiğine göre uygula. Before/after sırası ve wrapper nesting
davranışını açıklayıcı bir görünümle göster.

Sync/async çağrıları ve paralel çalışmaları destekle.
Run’a özgü değişkenleri paylaşılan mutable instance alanlarında
tutarak çalışmalar arasında veri karışmasına neden olma.

after_agent hook’unu hata/kesinti durumlarında kesin çalışan
finally mekanizması olarak kullanma.

Streaming varsa token/chunk akışını bozmadan entegre ol;
yalnızca izleme amacıyla bütün yanıtı buffer’a alma.

5. BAŞLANGIÇ MIDDLEWARE’LERİ

Mevcut uygulamada karşılığı olanları yeniden kullan:
- Model/tool çağrısı metadata loglama.
- Model/tool süre ölçümü.
- Tool allowlist ve yetki kontrolü.
- Tool parametre doğrulama.
- Hassas veri maskeleme.
- Model/tool çağrı limiti.
- Destekleniyorsa geçici hatalarda retry.

Platformda mevcut guardrail sistemi varsa kuralları çoğaltma.
Guardrail politika tanımlarını yeniden kullan ve ilgili
guardrail kaydına bağlantı ver.

Retry yalnızca uygun hata türlerinde ve açık kapsamda çalışsın.
Yan etkili tool’larda körlemesine retry yapma.
Mevcut provider/istemci retry mekanizmalarıyla deneme sayısını
istemeden katlama.

6. YAPILANDIRMA YÖNETİMİ

Yapılandırma değişikliklerini backend’de doğrula.
Her değişiklik için kim, ne zaman, neyi değiştirdi audit kaydı tut.

Çalışan bir run başladığı yapılandırma snapshot’ıyla devam etsin.
Normal yapılandırma değişiklikleri yeni run’lara uygulansın.
Her event kullanılan gerçek sürümü referanslasın.

Eşzamanlı düzenlemelerde kayıp güncellemeyi önle.
Sıralama çakışmalarını ve geçersiz parametreleri reddet.

Zorunlu güvenlik middleware’lerini sıradan kullanıcılar
devre dışı bırakamamalı. Mevcut RBAC yaklaşımını kullan.
Yetkiyi yalnızca frontend’de kontrol etme.

7. VERİ VE GİZLİLİK

Mevcut veritabanı ve migration yaklaşımını kullan.

Token, API key, Authorization header, şifre ve hassas müşteri
verilerini event veya diff içine açık olarak yazma.
Maskelemeyi persistence ve istemciye gönderimden önce uygula.

Varsayılan olarak metadata kaydet.
Payload yakalamayı kontrollü ve yapılandırılabilir yap.
Boyut sınırı, retention ve pagination ekle.
Kesilen payload’ları arayüzde belirt.

Telemetry kayıt hatalarının agent işini etkileme politikasını,
yetkilendirme/doğrulama hatalarının politikasından ayrı tanımla.
Güvenlik kontrolü hata verdiğinde çağrıyı sessizce izinli sayma.

8. DRY-RUN

Kayıtlı middleware’i sentetik girdilerle test edebil:
- Hangi hook çalışacak?
- Hangi karar üretilecek?
- Hangi alanlar değişecek?
- Parametre doğrulama hatası var mı?

Dry-run gerçek LLM/MCP çağrısı veya yan etkili işlem yapmasın.
Gerçek dış çağrı gerektiren middleware’leri simüle edildi ya da
dry-run desteklenmiyor şeklinde açıkça göster.

9. ARAYÜZ

Mevcut tasarım sistemini kullan.
Sade, okunabilir ve operasyonel incelemeye uygun bir arayüz yap.

Özet kartları, filtrelenebilir tablolar, detay paneli,
timeline ve JSON/diff görünümü kullan.

Loading, empty, error, yetkisiz erişim ve bağlantı kopması
durumlarını ele al. Renkleri tek başına anlam taşıyıcı yapma.

LLM Monitoring, MCP Logging ve Agent State ekranları varsa
aynı kayıtları çoğaltmak yerine ortak kimliklerle bağlantı kur.

10. DOĞRULAMA VE TESLİMAT

Özellikle şu davranışları anlamlı testlerle doğrula:
- Engellenen tool’un gerçekten çalıştırılmaması.
- Sıralama ve wrapper nesting.
- Hassas verinin kayıtlara sızmaması.
- Paralel run’larda verilerin karışmaması.
- Konfigürasyon sürümünün run boyunca korunması.
- Sync/async ve mevcut streaming davranışının korunması.
- Telemetry hatası ile güvenlik kontrolü hatasının ayrı ele alınması.
- Mevcut agent akışının çalışmaya devam etmesi.

İş bitiminde:
- Değişen dosyaları özetle.
- Gerçekte bağlanan hook ve çağrı yollarını belirt.
- Yapılandırmanın ne zaman etkili olduğunu açıkla.
- Çalıştırılan kontrolleri ve sonuçlarını yaz.
- Desteklenmeyen veya eksik kalan noktaları açıkça belirt.

Önce kısa uygulama planı çıkar, ardından uygulamayı tamamla.
Rutin teknik kararları repository’nin mevcut yaklaşımına göre ver.Bu 
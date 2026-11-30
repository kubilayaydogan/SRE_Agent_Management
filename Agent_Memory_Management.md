# Agent Memory Management & Observability — Implementation Specification

## 1. Objective

Mevcut SRE Agent Platformuna, Platform menüsü altında **Agent Memory** adında yeni bir yönetim ve izleme sayfası ekle.

Bu modül basit bir CRUD ekranı olmamalıdır. Production-grade AI Agent Memory Management, Memory Observability ve Memory Governance yeteneklerini kapsayan merkezi bir yönetim modülü olmalıdır.

Kullanıcılar agent'ların hangi bilgileri hatırladığını, bu bilgilerin nerede saklandığını, nasıl oluşturulduğunu, ne zaman kullanıldığını, LLM context'ine nasıl dahil edildiğini ve agent davranışlarını nasıl etkilediğini uçtan uca inceleyebilmelidir.

Tüm UI başlıkları ve teknik terminoloji İngilizce olmalıdır.

## 2. Repository Analysis

Implementasyona başlamadan önce mevcut repository'yi detaylıca analiz et.

Özellikle aşağıdaki bileşenleri incele:

- LangGraph StateGraph ve agent orchestration
- AgentState ve state schema tanımları
- Checkpointer implementasyonları
- Thread ID, Run ID ve Checkpoint ID yönetimi
- Mevcut memory ve persistence mekanizmaları
- LLM gateway
- MCP gateway
- LangSmith tracing entegrasyonu
- Agent execution lifecycle
- Scheduled ve interactive agent execution
- Database schema ve migration mekanizmaları
- Backend API mimarisi
- Frontend component yapısı
- Authentication ve authorization
- Agent Builder altyapısı, mevcutsa
- Guardrails ve platform logging mekanizmaları

Mevcut memory mekanizmalarını tespit et. Hangi özelliklerin mevcut, eksik veya geliştirilmesi gerektiğini belirle.

Mevcut olmayan özellikleri varmış gibi gösterme.

Implementasyondan önce mevcut mimariyi, önerilen değişiklikleri, etkilenecek dosyaları ve geriye dönük uyumluluk risklerini içeren bir implementation plan oluştur.

## 3. Critical Architecture Constraints

Mevcut çalışan embedded SRE Agent'ın davranışını bozma.

- Mevcut graph execution flow'unu koru.
- Mevcut risk scoring algoritmasını değiştirme.
- Mevcut MCP tool calling mekanizmasını bozma.
- Mevcut LLM promptlarını gereksiz yere değiştirme.
- Mevcut state schema ile geriye dönük uyumluluğu koru.
- Scheduled ve interactive execution mekanizmalarını koru.
- Mevcut checkpoint kayıtlarını silme veya bozma.
- Memory entegrasyonlarını mümkün olduğunca adapter, middleware, observer veya service abstraction üzerinden gerçekleştir.
- Yeni memory özelliklerini feature flag ile kontrol edilebilir yap.
- Memory observability ile memory retrieval özelliklerini birbirinden bağımsız etkinleştirilebilir yap.
- Memory sistemi devre dışı olduğunda mevcut agent önceki davranışıyla çalışmaya devam edebilmelidir.
- Memory backend erişilemez olduğunda kontrollü degradation mekanizması uygula. Checkpoint ve durable execution hatalarını sessizce yutma.
- İzlenen sistemin veritabanını agent memory storage olarak kullanma.

## 4. Memory Architecture

Aşağıdaki kavramları birbirinden açıkça ayır:

### Lifetime-Based Memory

- Short-Term Memory
- Long-Term Memory

### Functional Memory

- Working Memory
- Semantic Memory
- Episodic Memory
- Procedural Memory

### Persistence Mechanisms

- Agent State
- Checkpointer
- Memory Store
- Vector Index

Memory türleri ile fiziksel depolama mekanizmalarını birbirine karıştırma.

Working Memory ve Short-Term Memory örtüşebilir. Checkpointing ayrı bir memory türü değil, state persistence mekanizmasıdır.

Mevcut mimariye uygun bir Memory Manager abstraction tasarla.

Önerilen sorumluluklar:

- Memory Reader
- Memory Writer
- Memory Retriever
- Memory Validator
- Memory Policy Manager
- Memory Context Builder
- Memory Event Publisher
- Memory Retention Manager
- Memory Consolidation Service

Mevcut kodda eşdeğer bileşenler bulunuyorsa tekrar oluşturmak yerine yeniden kullan.

## 5. Navigation and Page Structure

Platform menüsü altında Agent Memory sayfasını oluştur.

Sayfa aşağıdaki sekmeleri içermelidir:

1. Overview
2. Working Memory
3. Short-Term Memory
4. Long-Term Memory
5. Checkpoints
6. Memory Retrieval
7. Memory Activity
8. Memory Governance
9. Settings

Sayfanın üst kısmında agent seçici, environment seçici, zaman aralığı filtresi ve refresh kontrolü bulunmalıdır.

Mevcut embedded SRE Agent ile kullanıcı tarafından oluşturulan agent'ların memory kayıtları ayrı ayrı görüntülenebilmelidir.

## 6. Overview Dashboard

Aşağıdaki metrikleri gerçek backend verilerinden hesapla:

- Total Memory Records
- Active Threads
- Total Checkpoints
- Semantic Memory Count
- Episodic Memory Count
- Procedural Memory Count
- Memory Read Count
- Memory Write Count
- Retrieval Count
- Retrieval Success Rate
- Empty Retrieval Rate
- Memory Read Latency
- Memory Write Latency
- Retrieval P50/P95/P99 Latency
- Context Injection Token Count
- Storage Usage
- Expired Memory Count
- Rejected Memory Count
- Memory Backend Health

Grafikler:

- Memory Growth Over Time
- Memory Reads vs Writes
- Memory Distribution
- Retrieval Latency Trend
- Context Token Consumption
- Memory Validation Results
- Memory Usage by Agent
- Memory Usage by Namespace

Metriklerin tanımlarını açıkça belirt. Birbirleriyle örtüşen memory sınıflarını hatalı biçimde toplayarak toplam kayıt sayısı üretme.

## 7. Working Memory Explorer

Agent'ın mevcut execution sırasında kullandığı state bilgilerini göster.

Aşağıdaki alanları destekle:

- Run ID
- Thread ID
- Agent ID
- Current Node
- Execution Status
- Current State
- Current Iteration
- Analysis Time Window
- Collected Evidence
- Risk Score
- Root Cause Candidates
- Pending Tasks
- Completed Tasks
- Tool Results

Her node için:

- State Before Execution
- State After Execution
- State Update
- Added Fields
- Modified Fields
- Removed Fields
- Execution Duration
- Timestamp

JSON Tree View, Raw JSON View ve JSON Diff View oluştur.

Nested JSON alanları expand/collapse edilebilmelidir.

Mevcut Agent Logging veya State Explorer ekranı varsa aynı altyapıyı kullan. Gereksiz veri kopyalama yapma ve ilgili execution detaylarına deep link sağla.

Aktif execution state'inin görüntülenmesi read-only olmalıdır.

## 8. Short-Term Memory Explorer

Thread bazlı konuşma ve görev hafızasını görüntüle.

Thread listesinde:

- Thread ID
- Agent ID
- User ID
- Created At
- Last Activity
- Message Count
- Checkpoint Count
- Estimated Token Count
- Execution Type
- Thread Status

Thread detayında:

- Human Messages
- AI Messages
- System Messages, yetki ve redaction kurallarına uygun olarak
- Tool Messages
- Tool Calls
- Tool Call Results
- Conversation Summary
- Current Context
- Context Window Usage

Kullanıcı mesajları kronolojik olarak inceleyebilmeli, message ID üzerinden arayabilmeli ve ilgili LangSmith trace kaydına ulaşabilmelidir.

Memory trimming veya summarization kullanılıyorsa hangi mesajların çıkarıldığını, özetlendiğini veya context'e dahil edildiğini göster.

Thread silme ve reset işlemleri yetkilendirme, confirmation ve audit logging gerektirmelidir.

Aktif execution üzerinde kontrolsüz reset veya silme yapılmasına izin verme.

## 9. Long-Term Memory Management

Long-Term Memory sekmesinde üç ayrı memory kategorisi oluştur.

### 9.1 Semantic Memory

Agent'ın sistemler hakkında bildiği gerçekleri sakla ve yönet.

Örnekler:

- Service topology
- Application dependencies
- Database dependencies
- Service ownership
- Infrastructure information
- SLO definitions
- Known configuration values
- User preferences
- Environment metadata

Her kayıtta source, verification status, version, updated_at ve gerektiğinde expiration bilgileri bulunmalıdır.

### 9.2 Episodic Memory

Agent'ın geçmiş deneyimlerini ve incident analizlerini yönet.

Örnekler:

- Previous incidents
- Historical RCA reports
- Incident symptoms
- Affected services
- Historical risk scores
- Verified root causes
- Resolution actions
- Successful investigations
- Failed investigations
- Evidence references
- Incident outcomes

Geçmiş incident kayıtlarını yeni incident analizlerinde retrieval amacıyla kullanılabilir hale getir.

Ancak doğrulanmamış RCA sonuçlarını kesin bilgi olarak saklama.

Historical memory, güncel telemetry kanıtlarının yerine geçmemelidir.

### 9.3 Procedural Memory

Agent'ın görevleri nasıl gerçekleştireceğine ilişkin bilgileri yönet.

Örnekler:

- Runbooks
- Investigation procedures
- Troubleshooting workflows
- Analysis strategies
- Approved operational instructions
- Escalation procedures

Procedural memory kayıtları versioning ve approval lifecycle desteklemelidir.

Agent'ın kendi güvenlik politikalarını veya kritik sistem talimatlarını kontrolsüz biçimde değiştirmesine izin verme.

## 10. Memory Record Schema

Mevcut veri modeline uygun olacak şekilde aşağıdaki alanları destekleyen typed memory record schema oluştur.

- memory_id
- tenant_id
- agent_id
- namespace
- memory_type
- title
- content
- structured_data
- source
- source_run_id
- source_thread_id
- source_trace_id
- evidence_references
- confidence_score
- verification_status
- approval_status
- created_at
- updated_at
- last_accessed_at
- access_count
- expires_at
- version
- tags
- embedding_model
- embedding_status
- metadata

Gereksiz veya mevcut mimariyle uyumsuz alanları zorla ekleme. Schema kararlarını dokümante et.

Confidence score değerinin doğruluk garantisi olmadığını açıkça belirt.

Memory kayıtları için:

- Create
- Read
- Update
- Delete
- Archive
- Restore
- Verify
- Approve
- Reject
- Search
- Filter
- Export
- Version History

işlemlerini destekle.

Her işlem ilgili memory türünün güvenlik politikalarına uygun olmalıdır.

## 11. Checkpoint Explorer

LangGraph checkpoint mekanizmasını gözlemlemek için özel bir ekran oluştur.

Aşağıdaki alanları göster:

- Thread ID
- Checkpoint ID
- Parent Checkpoint ID
- Checkpoint Namespace
- Execution Step
- Node Information
- Created At
- Checkpoint Metadata
- Channel Values
- Pending Writes
- Next Nodes
- State Snapshot
- Storage Backend

Checkpoint detayında:

- Raw JSON
- Structured JSON Tree
- Previous Checkpoint
- Next Checkpoint
- State Diff
- Checkpoint Timeline
- Parent/Child Relationships

görüntülenebilmelidir.

LangGraph'in desteklenen API'lerini kullan.

Checkpoint verilerini doğrudan ve kontrolsüz şekilde manipüle etme.

Replay, fork veya resume özellikleri mevcut mimari destekliyorsa ayrı yetkilendirme ve onay mekanizmasıyla sunulmalıdır.

Replay işleminin dış sistemlerde yan etki oluşturabileceğini dikkate al.

Varsayılan olarak checkpoint explorer read-only çalışmalıdır.

## 12. Memory Retrieval Observability

Bu bölüm agent'ın hafızadan hangi bilgileri, neden ve nasıl aldığını göstermelidir.

Her retrieval işlemi için:

- Retrieval ID
- Agent ID
- Run ID
- Thread ID
- Trace ID
- Node Name
- Retrieval Query
- Query Embedding Metadata
- Searched Namespace
- Memory Type
- Applied Metadata Filters
- Retrieval Strategy
- Requested Top K
- Returned Record Count
- Similarity Scores
- Reranking Scores, kullanılıyorsa
- Retrieval Duration
- Selected Records
- Excluded Records
- Exclusion Reason, mevcutsa
- Context Injection Status
- Injected Token Count
- Retrieval Error

alanlarını göster.

Retrieval pipeline görsel olarak takip edilebilmelidir:

Query → Namespace Filter → Metadata Filter → Search → Ranking → Validation → Context Injection

Kullanıcı her aşamayı açarak ilgili input ve output verilerini inceleyebilmelidir.

Similarity score ile confidence score değerlerini birbirinden ayır.

Gerçek sistem tarafından üretilmeyen ranking, similarity veya confidence değerleri oluşturma.

## 13. LLM Context Injection Inspector

Memory retrieval sonucunda hangi bilgilerin LLM'e gönderildiğini gösteren bir inspector oluştur.

Aşağıdaki alanları destekle:

- LLM Request ID
- Model Name
- Run ID
- Node Name
- Retrieved Memories
- Selected Memories
- Memory Record IDs
- Memory Context Before Formatting
- Formatted Memory Context
- Actual Injected Memory Content
- Token Count
- Context Budget
- Truncated Memory Records
- Excluded Memory Records
- Injection Timestamp

LLM'e gönderilen memory içeriğini JSON veya structured text olarak inceleme imkanı sun.

Memory'nin hangi mesaj veya prompt bölümüne dahil edildiğini göster.

Memory injection öncesi ve sonrası context karşılaştırması oluştur.

Gizli model reasoning veya chain-of-thought bilgilerine erişmeye çalışma. Yalnızca uygulama tarafından gerçekten gözlemlenebilen request, response, state, tool ve memory event verilerini kullan.

API key, credential, secret ve hassas bilgileri görüntülemeden önce maskele.

## 14. Memory Activity Timeline

Memory işlemlerini merkezi bir event timeline üzerinden izle.

Aşağıdaki event türlerini destekle:

- MEMORY_READ
- MEMORY_WRITE
- MEMORY_UPDATE
- MEMORY_DELETE
- MEMORY_ARCHIVE
- MEMORY_SEARCH
- MEMORY_RETRIEVED
- MEMORY_REJECTED
- MEMORY_VALIDATED
- MEMORY_APPROVED
- MEMORY_EXPIRED
- MEMORY_CONSOLIDATED
- MEMORY_CONTEXT_INJECTED
- MEMORY_CONTEXT_TRUNCATED
- MEMORY_CHECKPOINT_CREATED
- MEMORY_CHECKPOINT_LOADED
- MEMORY_CHECKPOINT_RESTORED
- MEMORY_BACKEND_ERROR
- MEMORY_POLICY_VIOLATION

Her event aşağıdaki metadata bilgilerini içermelidir:

- Event ID
- Event Type
- Timestamp
- Agent ID
- Tenant ID
- Run ID
- Thread ID
- Trace ID
- Node Name
- Memory ID
- Operation Status
- Duration
- Error Details
- Correlation ID

Event detaylarında redacted input/output JSON görüntüleme desteği sağla.

Event timeline mevcut logging ve tracing altyapısıyla entegre çalışmalıdır.

Gerçek zamanlı izleme için mevcut SSE veya WebSocket altyapısını yeniden kullan. Böyle bir altyapı yoksa uygun polling mekanizması geliştir.

## 15. Memory Retrieval Playground

Kullanıcının memory retrieval mekanizmasını test edebileceği bir playground oluştur.

Kullanıcı aşağıdaki parametreleri seçebilmelidir:

- Agent
- Namespace
- Memory Type
- Search Query
- Retrieval Strategy
- Top K
- Similarity Threshold
- Metadata Filters
- Time Range

Desteklenen retrieval stratejilerini göster:

- Exact Match
- Keyword Search
- Semantic Search
- Hybrid Search

Yalnızca gerçekten implement edilmiş stratejileri etkinleştir.

Sonuç ekranında memory kayıtlarını, gerçek similarity score değerlerini, retrieval latency ve context token tahminini göster.

Playground varsayılan olarak read-only çalışmalı ve production agent state'ini değiştirmemelidir.

## 16. Memory Governance and Security

Memory güvenliği için aşağıdaki kontrolleri uygula:

- Tenant Isolation
- Agent Isolation
- Namespace Authorization
- Role-Based Access Control
- Least Privilege
- Memory Write Policies
- Memory Read Policies
- PII Detection and Redaction
- Secret Detection
- Prompt Injection Detection
- Memory Poisoning Protection
- Evidence Validation
- Duplicate Detection
- Memory Retention
- TTL Management
- Audit Logging
- Approval Workflow
- Memory Versioning

MCP tool sonuçlarından, loglardan veya dış kaynaklardan gelen içerikleri güvenilmeyen veri olarak değerlendir.

Bu içeriklerin system prompt veya procedural policy yetkisi kazanmasını engelle.

Kullanıcılar yalnızca yetkili oldukları agent ve tenant memory kayıtlarına erişebilmelidir.

Namespace kullanımını tek başına güvenlik sınırı olarak kabul etme.

Memory export, delete, update, approval ve retention işlemleri audit log oluşturmalıdır.

## 17. Memory Settings

Aşağıdaki ayarları agent bazında yönetilebilir hale getir.

### General Settings

- Enable Memory
- Enable Memory Observability
- Enable Short-Term Memory
- Enable Long-Term Memory
- Enable Semantic Memory
- Enable Episodic Memory
- Enable Procedural Memory
- Enable Automatic Memory Extraction
- Enable Memory Retrieval
- Enable Context Injection

### Storage Settings

- Checkpoint Backend
- Memory Store Backend
- Vector Store Backend
- Storage Health
- Connection Status

### Retrieval Settings

- Retrieval Strategy
- Top K
- Similarity Threshold
- Maximum Retrieved Records
- Maximum Memory Context Tokens
- Reranking Configuration

### Lifecycle Settings

- Memory Retention Period
- Checkpoint Retention Period
- Memory Event Retention Period
- TTL
- Consolidation Policy
- Deduplication Policy
- Automatic Archiving

### Security Settings

- Require Memory Validation
- Require Evidence Verification
- Require Procedural Memory Approval
- Enable PII Redaction
- Enable Secret Redaction
- Enable Memory Poisoning Protection

Ayar değişiklikleri versioning ve audit logging desteklemelidir.

Aktif execution sırasında yapılan değişikliklerin etkisini açıkça tanımla. Gerekirse execution başlangıcında memory configuration snapshot oluştur.

## 18. Storage and Persistence

Mevcut platform veritabanı ve persistence mimarisini öncelikli olarak kullan.

LangGraph checkpointer ile long-term memory store mekanizmalarını ayrı sorumluluklar olarak tasarla.

Production ortamı için mevcut mimariye uygunsa:

- PostgresSaver veya AsyncPostgresSaver
- PostgresStore veya AsyncPostgresStore
- PostgreSQL
- pgvector

kullanımını değerlendir.

Development ortamında InMemorySaver ve InMemoryStore desteğini koruyabilirsin.

Memory kayıtları, memory event'leri, configuration, version history ve audit kayıtları için gerekli database migration'larını oluştur.

Checkpoint kayıtlarını gereksiz yere ikinci bir tabloda kopyalama.

Indexing, pagination, connection pooling, transaction management ve concurrency kontrolünü dikkate al.

Mevcut verileri koruyan geriye dönük uyumlu migration'lar oluştur.

## 19. LangSmith Integration

Mevcut LangSmith tracing entegrasyonunu genişlet.

Memory işlemlerini ayrı trace/span veya run olarak gözlemlenebilir hale getir:

- memory.read
- memory.write
- memory.search
- memory.retrieve
- memory.validate
- memory.context.inject
- memory.consolidate

Bu işlemleri ilgili agent run, node ve LLM request ile ilişkilendir.

Platform ekranından ilgili LangSmith trace detayına ulaşılabilmesini sağla.

LangSmith devre dışı olduğunda Memory Management modülü çalışmaya devam etmelidir.

Hassas memory içeriklerini harici tracing sistemine göndermeden önce mevcut data privacy politikalarını uygula.

## 20. SRE-Specific Memory Behavior

SRE Agent için memory mekanizmasını aşağıdaki senaryolara uygun tasarla.

### Incident Analysis

Agent güncel incident analizinde:

1. Güncel telemetry verilerini toplar.
2. İlgili geçmiş incident kayıtlarını arar.
3. Benzer semptomları ve root cause adaylarını değerlendirir.
4. İlgili servis topolojisini semantic memory'den alır.
5. Onaylanmış runbook'ları procedural memory'den alır.
6. Geçmiş bilgileri güncel kanıtlarla karşılaştırır.
7. Doğrulanmış sonuçları uygun memory write policy üzerinden saklar.

Bu akış feature flag ile etkinleştirilebilir olmalıdır.

Geçmiş memory kayıtları deterministik risk skorunu doğrudan değiştirmemelidir.

Memory içeriği güncel evidence yerine geçmemelidir.

Scheduled execution'larda her normal health check için gereksiz episodic memory oluşturma. Anlamlı incident, değişiklik veya doğrulanmış bulgu kriterleri belirle.

## 21. Agent Builder Compatibility

Mevcut embedded SRE Agent ile kullanıcı tarafından oluşturulan agent'ların memory mekanizmalarını izole et.

Her agent için:

- Independent Memory Configuration
- Independent Namespace
- Independent Memory Policies
- Independent Retention Settings
- Independent Memory Statistics
- Independent Retrieval Configuration

destekle.

Paylaşılan memory gerekiyorsa açıkça tanımlanmış Shared Memory Space ve access policy kullan.

Bir agent'ın başka bir agent'ın hafızasını varsayılan olarak okumasına veya değiştirmesine izin verme.

Agent Builder mevcut değilse gelecekteki entegrasyon için interface oluştur ancak kapsam dışı bir Agent Builder implementasyonuna başlama.

## 22. Frontend UI/UX Requirements

Mevcut platformun design system, typography, spacing, navigation ve component standartlarını koru.

Arayüz:

- Enterprise-grade
- Modern
- Minimal
- Professional
- Information-dense
- Responsive
- Accessible
- Dark/Light mode compatible

olmalıdır.

Gereksiz gradient, neon renk, aşırı animasyon, dekoratif kart ve AI-generated dashboard görünümünden kaçın.

Memory record detayları için side drawer veya detail panel kullan.

JSON görüntüleyicide:

- Syntax highlighting
- Expand/Collapse
- Search
- Copy JSON
- Export JSON
- JSON Diff
- Field Path
- Line Numbers

özelliklerini destekle.

Loading, empty, error, permission denied ve unavailable backend durumlarını tasarla.

Gerçek backend verisi bulunmayan alanlarda mock metrikleri production verisi gibi gösterme.

## 23. Backend API Requirements

Mevcut backend API standartlarına uygun endpoint'ler oluştur.

Aşağıdaki operasyonları destekle:

- Memory statistics
- Memory records
- Memory record details
- Memory CRUD
- Thread listing
- Thread details
- Checkpoint listing
- Checkpoint details
- Checkpoint comparison
- Memory retrieval history
- Memory activity events
- Context injection details
- Memory search playground
- Memory settings
- Memory governance
- Memory approval
- Storage health

Request ve response schema'larını typed olarak tanımla.

Mevcut Python backend Pydantic kullanıyorsa Pydantic schema'larını yeniden kullan veya uygun şekilde genişlet.

Pagination, filtering, sorting, validation, authorization ve structured error handling uygula.

## 24. Testing Requirements

Aşağıdaki testleri oluştur:

- Unit tests
- Integration tests
- Memory read/write tests
- Memory retrieval tests
- Checkpoint persistence tests
- Thread isolation tests
- Tenant isolation tests
- Agent isolation tests
- Memory poisoning tests
- Prompt injection tests
- Secret redaction tests
- Retention tests
- Authorization tests
- Memory backend failure tests
- Concurrent execution tests
- Existing agent regression tests
- Frontend component tests

Özellikle memory özellikleri kapalıyken mevcut embedded SRE Agent'ın önceki davranışıyla çalıştığını doğrula.

Mevcut risk scoring, MCP calls, scheduled execution ve interactive execution akışlarının bozulmadığını test et.

Testleri çalıştır ve gerçek sonuçlarını raporla.

## 25. Implementation Phases

Implementasyonu aşağıdaki aşamalara böl:

Phase 1 — Repository Analysis and Architecture

Phase 2 — Read-Only Memory Observability

Phase 3 — Checkpoint and Thread Explorer

Phase 4 — Long-Term Memory Store and Management

Phase 5 — Retrieval and Context Injection Observability

Phase 6 — Memory Governance and Security

Phase 7 — Agent Builder Integration

Phase 8 — Testing, Performance and Documentation

Öncelikle mevcut agent'ı değiştirmeden read-only observability özelliklerini tamamla.

Agent davranışını değiştirecek automatic memory retrieval, memory writing ve context injection özelliklerini ayrı aşamada feature flag arkasında geliştir.

Her aşama sonunda ilgili testleri çalıştır.

## 26. Documentation

Aşağıdaki dokümanları oluştur veya mevcut dokümantasyona entegre et:

- MEMORY_ARCHITECTURE.md
- MEMORY_IMPLEMENTATION.md
- MEMORY_API_REFERENCE.md
- MEMORY_SECURITY.md
- MEMORY_STORAGE_SCHEMA.md
- MEMORY_USER_GUIDE.md

Dokümanlarda Mermaid architecture diagram, sequence diagram, memory lifecycle, retrieval pipeline, database schema ve agent execution integration detayları bulunmalıdır.

## 27. Acceptance Criteria

Implementasyon tamamlandığında kullanıcı:

- Agent'ın mevcut working memory'sini inceleyebilmeli.
- Thread bazlı short-term memory kayıtlarını görebilmeli.
- Semantic, episodic ve procedural memory kayıtlarını yönetebilmeli.
- Checkpoint geçmişini inceleyebilmeli.
- Node bazlı state değişikliklerini karşılaştırabilmeli.
- Memory read/write işlemlerini izleyebilmeli.
- Agent'ın hangi memory kayıtlarını retrieve ettiğini görebilmeli.
- Hangi memory içeriğinin LLM context'ine dahil edildiğini görebilmeli.
- Memory retrieval performansını ölçebilmeli.
- Agent bazında memory configuration yönetebilmeli.
- Memory security ve governance kontrollerini uygulayabilmeli.
- Mevcut embedded agent'ı etkilemeden yeni memory özelliklerini etkinleştirebilmeli.

Tüm ekranlar gerçek backend verileriyle çalışmalıdır.

Implementasyon sonunda değiştirilen dosyaları, oluşturulan migration'ları, API endpoint'lerini, mimari kararları, test sonuçlarını, bilinen limitasyonları ve tamamlanamayan özellikleri raporla.

Sadece UI mockup oluşturma. Mevcut repository'ye uygun, çalışan, test edilebilir ve sürdürülebilir bir full-stack implementasyon gerçekleştir.
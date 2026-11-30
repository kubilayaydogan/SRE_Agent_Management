# Guardrails Management & Monitoring Center

## 1. Objective

Mevcut SRE Agent Platformuna enterprise seviyesinde, merkezi, genişletilebilir ve production-ready bir Guardrails Management & Monitoring Center geliştir.

Platform üzerinde çalışan AI Agent'ların güvenlik politikalarının yönetilmesini, guardrail execution süreçlerinin izlenmesini, güvenlik ihlallerinin analiz edilmesini ve politikaların test edilmesini sağlayan uçtan uca bir altyapı oluştur.

Bu geliştirme yalnızca frontend ekranından ibaret olmamalıdır. Backend, API, persistence, runtime integration, policy enforcement, observability ve audit logging katmanlarını kapsamalıdır.

## 2. Existing System Protection

Geliştirmeye başlamadan önce mevcut repository'yi detaylı şekilde analiz et.

Aşağıdaki bileşenleri belirle:

- Mevcut SRE Agent mimarisi
- LangGraph StateGraph ve node yapıları
- Agent execution lifecycle
- LLM invocation mekanizmaları
- MCP Gateway ve MCP tool execution
- State management
- Memory ve checkpointing
- Deterministic scoring engine
- Scheduled ve manual execution mekanizmaları
- Mevcut authentication ve authorization altyapısı
- Agent Logging
- MCP Logging
- LLM Monitoring
- LangSmith tracing
- Database ve migration altyapısı
- Frontend design system

Mevcut çalışan SRE Agent'ın işlevlerini, analiz doğruluğunu, risk skorlama mekanizmasını, graph execution flow'unu ve API contract'larını bozma.

Gereksiz refactoring yapma.

Guardrails altyapısını modüler, loosely coupled ve mevcut agent mimarisinden mümkün olduğunca bağımsız tasarla.

Mevcut agent'a güvenlik kontrollerini kontrollü entegrasyon noktaları üzerinden ekle.

Yeni altyapı gelecekte Agent Builder üzerinden oluşturulacak custom agent'ları da destekleyebilmelidir.

Öncelikle mevcut mimariyi incele ve implementation plan oluştur. Kritik veya geriye uyumsuz mimari değişiklikler gerekiyorsa uygulamadan önce açıkça belirt.

## 3. Navigation

Platform ana menüsü altında Guardrails isimli yeni bir sayfa oluştur.

Mevcut navigation yapısında Security & Governance kategorisi varsa bu kategoriyi kullan.

Sayfa aşağıdaki tablardan oluşmalıdır:

1. Overview
2. Policies
3. Evaluation Logs
4. Violations
5. Policy Tester
6. Human Approvals
7. Analytics
8. Settings

## 4. Overview Dashboard

Guardrails altyapısının genel sağlık durumunu gösteren dashboard oluştur.

Aşağıdaki KPI'ları göster:

- Total Policies
- Active Policies
- Mandatory Policies
- Total Evaluations
- Passed Evaluations
- Blocked Evaluations
- Redacted Requests
- Warning Events
- Policy Violations
- Violation Rate
- Pending Human Approvals
- Average Evaluation Latency
- P95 Evaluation Latency
- Guardrail Engine Health

Aşağıdaki grafik ve bileşenleri ekle:

- Guardrail evaluation trend
- Allowed vs blocked requests
- Violations by category
- Violations by agent
- Violations by graph node
- Violations by MCP server
- Most triggered policies
- Guardrail latency distribution
- Recent security events
- Protection coverage

Zaman aralığı filtreleri:

- Last 15 minutes
- Last 1 hour
- Last 24 hours
- Last 7 days
- Last 30 days
- Custom time range

Dashboard verileri gerçek backend kayıtlarından beslenmelidir. Mock data ile tamamlanmış bir özellik oluşturma.

## 5. Guardrail Categories

Aşağıdaki guardrail kategorilerini destekle.

### 5.1 Input Guardrails

- Input schema validation
- Maximum input length
- Invalid input detection
- Direct prompt injection detection
- Intent classification
- Unsupported request detection
- Input sanitization

### 5.2 Model and Context Guardrails

- Context size validation
- Maximum token budget
- Sensitive data detection
- Secret redaction
- PII masking
- System prompt protection
- Model input validation
- Model output validation

### 5.3 Tool Guardrails

- Tool allowlist
- Tool denylist
- Tool argument schema validation
- Tool authorization
- Role-based access control
- Tool risk classification
- Tool execution timeout
- Tool call budget
- Dangerous operation detection

### 5.4 MCP Guardrails

- MCP server allowlist
- MCP tool allowlist
- MCP connector authorization
- MCP tool argument validation
- MCP request validation
- MCP response validation
- Indirect prompt injection detection
- MCP response size limits
- Query time range limits
- Maximum record limits
- Rate limiting
- Tenant isolation
- Sensitive data masking
- Read-only policy enforcement

MCP tool metadata veya description alanlarının güvenilir güvenlik politikaları olarak kabul edilmesini engelle.

MCP sunucularından gelen tüm içerikleri untrusted external data olarak değerlendir.

### 5.5 Data Protection Guardrails

Aşağıdaki hassas veri türlerini tespit edebilecek genişletilebilir mekanizmalar oluştur:

- API keys
- Access tokens
- Bearer tokens
- Passwords
- Database credentials
- Connection strings
- Authorization headers
- Session identifiers
- Email addresses
- National identity numbers
- Credit card information
- Private keys
- Configurable sensitive data patterns

Hassas verilerin aşağıdaki sistemlere kontrolsüz şekilde aktarılmasını engelle:

- LLM providers
- LangSmith
- Application logs
- Agent Logging
- MCP Logging
- LLM Monitoring
- Checkpoints
- Long-term memory
- Guardrail evaluation logs

Redaction işlemini mümkün olduğunca verinin dış sisteme gönderilmesinden veya persist edilmesinden önce gerçekleştir.

### 5.6 Output Guardrails

- Structured output validation
- Pydantic schema validation
- Invalid JSON detection
- Required field validation
- Sensitive output detection
- Data leakage prevention
- Unsupported claim detection
- Hallucination risk detection

Streaming output kullanılıyorsa hassas veya doğrulanmamış verinin validation tamamlanmadan kullanıcıya aktarılmasını engelleyecek uygun buffering ve validation mekanizmasını tasarla.

### 5.7 Evidence Guardrails

SRE Agent'ın evidence-based analysis mekanizmasını koru.

Aşağıdaki kontrolleri destekle:

- Evidence existence validation
- Evidence ID validation
- Evidence provenance
- Evidence freshness
- Evidence time window validation
- Evidence relevance
- Unsupported root cause detection
- Missing evidence detection
- Contradictory evidence detection
- Metric consistency validation

Kanıt yetersiz olduğunda agent'ın kesin root cause üretmesini engelle.

Gerektiğinde ek kanıt toplama veya insufficient evidence sonucu üretme mekanizmasını kullan.

Deterministic scoring engine tarafından hesaplanan risk skorunun LLM tarafından değiştirilmesini engelle.

Mevcut risk skorlama algoritmasını değiştirme.

### 5.8 Memory Guardrails

- Memory read authorization
- Memory write authorization
- Memory schema validation
- Memory poisoning detection
- Memory provenance validation
- Sensitive memory detection
- Tenant isolation
- Unauthorized procedural memory modification
- Checkpoint data protection

Agent memory içerisindeki hiçbir bilginin platformun zorunlu güvenlik politikalarını override etmesine izin verme.

### 5.9 Execution Guardrails

- Maximum graph iterations
- Maximum recursion limit
- Maximum tool calls
- Maximum execution duration
- Maximum LLM calls
- Maximum token usage
- Maximum execution cost
- Maximum retry count
- Concurrent execution limits
- Agent loop detection
- Execution cancellation
- Kill switch

Paralel tool çağrılarında limitlerin race condition nedeniyle aşılmasını engelle.

### 5.10 Action Guardrails

- Risk classification
- Dangerous action detection
- Human-in-the-loop approval
- Production operation protection
- Unauthorized action prevention
- Approval timeout
- Approval scope validation

Mevcut SRE Agent read-only çalışıyorsa bu geliştirme kapsamında restart, delete veya production modification yetenekleri ekleme.

Action Guardrails altyapısını gelecekteki remediation agent'ları için genişletilebilir şekilde tasarla.

## 6. Policy Management

Policies tabında tüm guardrail politikalarının listelenmesini ve yetkili kullanıcılar tarafından yönetilmesini sağla.

Her policy aşağıdaki alanları desteklemelidir:

- Policy ID
- Policy name
- Description
- Category
- Policy type
- Severity
- Enforcement mode
- Status
- Mandatory status
- Scope
- Assigned agents
- Assigned MCP servers
- Assigned tools
- Execution stage
- Conditions
- Thresholds
- Action
- Priority
- Version
- Created by
- Updated by
- Created at
- Updated at
- Last triggered at

Policy enforcement modes:

- Monitor
- Enforce
- Disabled

Monitor modunda ihlali kaydet ancak yalnızca monitor moduna izin verilen politikalarda execution'ı engelleme.

Enforce modunda policy tarafından belirlenen aksiyonu uygula.

Disabled modunda opsiyonel policy çalıştırılmasın.

Mandatory policies normal kullanıcılar veya custom agent'lar tarafından disable edilememeli ve monitor moduna alınamamalıdır.

Policy actions:

- Allow
- Block
- Warn
- Redact
- Sanitize
- Retry
- Fallback
- Require Approval
- Quarantine
- Terminate

Policy oluşturma, düzenleme, clone, version history, activation ve rollback özelliklerini destekle.

Policy değişiklikleri versioned ve auditable olmalıdır.

## 7. Policy Scope and Inheritance

Aşağıdaki policy scope seviyelerini destekle:

- Global
- Tenant
- Environment
- Agent
- MCP Server
- Tool
- Graph Node

Global mandatory policies tüm agent'lar için zorunlu olmalıdır.

Daha alt seviyedeki policy'ler global güvenlik politikalarını zayıflatamamalıdır.

Policy conflict resolution deterministik olmalıdır.

Deny-overrides prensibini uygula.

Effective Policies görünümü oluştur.

Kullanıcı seçilen agent için hangi policy'lerin geçerli olduğunu, hangi seviyeden inherit edildiğini ve hangi policy'lerin mandatory olduğunu görebilmelidir.

Agent Builder üzerinden oluşturulacak custom agent'lar da aynı merkezi güvenlik politikalarına tabi olmalıdır.

## 8. Central Guardrail Engine

Merkezi bir Guardrail Engine tasarla.

Guardrail Engine aşağıdaki sorumlulukları yerine getirmelidir:

- Policy resolution
- Policy inheritance
- Policy evaluation
- Policy enforcement
- Context validation
- Decision aggregation
- Audit event generation
- Metrics generation
- Fail-safe handling

Guardrail Engine'i LLM sağlayıcısından ve agent orchestration framework'ünden mümkün olduğunca bağımsız tasarla.

Deterministic ve model-based guardrail implementasyonlarını destekle.

Ancak authentication, authorization, tenant isolation, tool permissions ve mandatory security kararları LLM'e bırakılmamalıdır.

LLM-based security classifier sonuçlarını tek başına güvenlik garantisi olarak kabul etme.

Guardrail evaluator'ların ortak bir interface veya protocol kullanmasını sağla.

Yeni guardrail implementasyonlarının mevcut engine kodunu kapsamlı şekilde değiştirmeden eklenebilmesini sağla.

## 9. Guardrail Evaluation Context

Her guardrail evaluation sırasında gerekli olan güvenilir execution context'i oluştur.

Context aşağıdaki alanları desteklemelidir:

- Evaluation ID
- Run ID
- Thread ID
- Agent ID
- Agent version
- User ID
- User role
- Tenant ID
- Environment
- Graph node
- Execution stage
- MCP server ID
- Tool name
- Tool arguments
- LLM provider
- Model name
- Timestamp
- Correlation ID
- Trace ID
- Parent span ID
- Policy version

User role, tenant ID ve authorization bilgileri LLM tarafından oluşturulmamalıdır.

Bu bilgiler doğrulanmış backend execution context'inden alınmalıdır.

## 10. Runtime Integration Points

Guardrail Engine'i mevcut agent runtime içerisinde aşağıdaki uygun noktalara entegre et:

- Before agent execution
- Before graph execution
- Before node execution
- After node execution
- Before LLM invocation
- After LLM invocation
- Before tool execution
- After tool execution
- Before MCP request
- After MCP response
- Before memory read
- Before memory write
- Before checkpoint persistence
- Before final output
- After agent execution

Her guardrail yalnızca ilgili olduğu execution stage'de çalışmalıdır.

Gereksiz veya duplicate evaluation yaparak agent latency'sini artırma.

Mevcut LangGraph graph yapısına uygun node wrapper, service wrapper, middleware veya interception mekanizmalarını değerlendir.

Güvenlik kontrollerinin alternatif execution path'leri üzerinden bypass edilememesini sağla.

Manual, scheduled ve gelecekteki custom agent execution'ları aynı zorunlu güvenlik kontrollerine tabi olmalıdır.

## 11. Evaluation Logs

Her guardrail evaluation için structured event oluştur.

Evaluation Logs tabında aşağıdaki kolonları göster:

- Timestamp
- Evaluation ID
- Agent
- Run ID
- Thread ID
- Graph Node
- Execution Stage
- Policy
- Category
- Decision
- Severity
- Evaluation Duration

Aşağıdaki decision türlerini destekle:

- Passed
- Blocked
- Warned
- Redacted
- Sanitized
- Approval Required
- Terminated
- Evaluation Error

Search, filtering, sorting, pagination ve date range selection ekle.

Bir evaluation kaydına tıklandığında detay drawer veya detay sayfası açılmalıdır.

Detay ekranında aşağıdaki bilgileri göster:

- Evaluation context
- Applied policy
- Policy version
- Evaluation reason
- Decision
- Matched conditions
- Triggered thresholds
- Applied action
- Execution duration
- Related agent run
- Related graph node
- Related MCP call
- Related LLM call
- Related LangSmith trace

## 12. Before / After JSON Inspection

Guardrail evaluation detay ekranına JSON inspection özelliği ekle.

Aşağıdaki görünümleri destekle:

- Input JSON
- Output JSON
- Before / After
- JSON Diff
- Evaluation Context
- Policy Configuration
- Decision Details

Guardrail tarafından değiştirilen, kaldırılan veya maskelenen alanları görsel olarak vurgula.

JSON tree view, expand/collapse, search ve safe copy özellikleri ekle.

Before görünümü hassas verilerin maskelenmemiş halini kullanıcıya sunmamalıdır.

Before / After snapshot'ları persistence öncesinde güvenli hale getirilmelidir.

Gerçek secret değerlerini sırf diff göstermek için database'e veya tracing sistemine kaydetme.

## 13. Violations

Guardrail ihlallerinin yönetildiği ayrı bir ekran oluştur.

Her violation aşağıdaki bilgileri içermelidir:

- Violation ID
- Severity
- Category
- Triggered policy
- Agent
- Run ID
- Graph node
- MCP server
- Tool
- Reason
- Action taken
- First seen
- Last seen
- Occurrence count
- Status
- Assigned operator

Violation lifecycle:

- Open
- Acknowledged
- Investigating
- Resolved
- False Positive

Benzer ihlallerin fingerprint veya correlation mekanizması ile gruplanmasını destekle.

İhlalin çözülmüş olarak işaretlenmesi ilgili security policy'nin otomatik olarak devre dışı bırakılmasına neden olmamalıdır.

## 14. Policy Tester / Guardrail Playground

Kullanıcıların güvenlik politikalarını gerçek agent execution başlatmadan test edebileceği bir playground oluştur.

Aşağıdaki test türlerini destekle:

- User input test
- Prompt injection test
- PII detection test
- Secret redaction test
- MCP request test
- MCP response test
- Tool authorization test
- Tool argument validation test
- Output schema test
- Evidence validation test
- Memory write test
- Execution budget test

Kullanıcı policy seçebilmeli ve text veya JSON input girebilmelidir.

Test sonucunda aşağıdaki bilgileri göster:

- Evaluation result
- Triggered policies
- Passed policies
- Failed policies
- Matched conditions
- Before / After JSON
- Redacted fields
- Decision reason
- Evaluation duration

Dry-run mekanizması kullan.

Test sırasında gerçek production tool çağrısı, MCP sorgusu, memory write veya yan etkili işlem gerçekleştirme.

Test sonuçlarını gerçek production evaluation metriklerinden ayrı tut.

## 15. Human Approvals

Riskli aksiyonların onaya sunulabileceği merkezi bir approval ekranı oluştur.

Aşağıdaki alanları destekle:

- Approval ID
- Agent
- Run ID
- Requested action
- Target resource
- Risk level
- Requested by
- Required approver role
- Request timestamp
- Expiration timestamp
- Approval status
- Approval reason

Approval lifecycle:

- Pending
- Approved
- Rejected
- Expired
- Cancelled
- Executed
- Failed

Mevcut mimari uygunsa LangGraph interrupt/resume ve checkpointer mekanizmalarıyla entegre edilebilecek bir yapı tasarla.

Approval işlemleri authenticated ve authorized backend endpoint'leri üzerinden yapılmalıdır.

Onayı ilgili action, resource, tenant ve immutable action parameters ile ilişkilendir.

Replay attack, expired approval ve duplicate execution risklerini engelle.

Onay sonrası execution öncesinde authorization ve policy kontrollerini tekrar gerçekleştir.

## 16. Analytics

Guardrail performansının ve güvenlik etkinliğinin analiz edilebileceği bir ekran oluştur.

Aşağıdaki metrikleri destekle:

- Evaluation count
- Pass rate
- Block rate
- Redaction rate
- Violation rate
- False positive rate
- False negative rate
- Attack detection rate
- Policy evaluation latency
- Policy evaluation errors
- Security coverage by agent
- Security coverage by execution stage

False positive ve false negative metriklerini yalnızca doğrulanmış test sonuçları veya etiketlenmiş olaylar üzerinden hesapla.

Her engellenen isteği saldırı olarak kabul etme.

Gerçek verisi bulunmayan metrikleri uydurma.

## 17. Settings

Guardrails altyapısı için merkezi configuration ekranı oluştur.

Aşağıdaki ayarları destekle:

- Default enforcement mode
- Default evaluation timeout
- Maximum evaluation retries
- Audit log retention
- Evaluation log retention
- Snapshot retention
- Sensitive data masking settings
- Security classifier configuration
- Notification configuration
- Default approval timeout
- Guardrail engine health
- Optional policy defaults

Fail-open ve fail-closed davranışlarını policy kategorisine göre tanımla.

Authentication, authorization, tenant isolation, mandatory policy enforcement ve kritik action kontrolleri fail-closed çalışmalıdır.

Zorunlu güvenlik kontrollerini global bir UI toggle üzerinden kapatılabilir hale getirme.

## 18. Persistence and Database

Mevcut database teknolojisini ve migration yaklaşımını kullan.

Aşağıdaki domain entity'lerini veya mevcut mimariye uygun karşılıklarını oluştur:

- GuardrailPolicy
- GuardrailPolicyVersion
- GuardrailPolicyAssignment
- GuardrailEvaluation
- GuardrailViolation
- GuardrailApproval
- GuardrailTestRun
- GuardrailConfiguration
- GuardrailAuditEvent

Tenant isolation, indexing, retention ve pagination gereksinimlerini dikkate al.

Yüksek hacimli evaluation kayıtlarının platform database'inde performans problemi oluşturmamasını sağla.

Gerekli alanlarda immutable veya tamper-evident audit mekanizmalarını değerlendir.

## 19. API Layer

Mevcut API conventions ile uyumlu endpoint'ler oluştur.

Aşağıdaki işlemleri destekle:

- List policies
- Get policy details
- Create policy
- Update policy
- Activate policy version
- Rollback policy
- Assign policy
- Get effective policies
- List evaluations
- Get evaluation details
- List violations
- Update violation status
- Run dry-run policy test
- List approvals
- Approve action
- Reject action
- Get analytics
- Get engine health
- Manage configuration

Tüm endpoint'lerde authentication, authorization, tenant isolation ve input validation uygula.

Frontend tarafından gönderilen authorization bilgilerine güvenme.

## 20. Observability and Existing Platform Integration

Guardrail event'lerini mevcut platform observability altyapısıyla ilişkilendir.

Aşağıdaki ekranlarla cross-navigation sağla:

- Agent Logging
- MCP Logging
- LLM Monitoring
- Agent Runs
- LangSmith Traces
- Guardrails

Run ID, Thread ID, Correlation ID ve Trace ID üzerinden ilgili kayıtlar arasında geçiş yapılabilmesini sağla.

LangSmith tracing kullanılıyorsa guardrail evaluation'ları uygun child run veya trace metadata olarak ilişkilendir.

Her guardrail için aşağıdaki observability bilgilerini üret:

- Evaluation duration
- Decision
- Policy name
- Policy version
- Execution stage
- Error status

Hassas verileri tracing ve observability sistemlerine gönderme.

Guardrail evaluation kayıtları, mevcut Agent Logging ve MCP Logging kayıtlarının gereksiz kopyaları olmamalıdır. Her ekran kendi sorumluluğunu korumalıdır.

## 21. Frontend and UX Requirements

Mevcut platformun design system'ini, component library'sini, typography, spacing, navigation ve tema yapısını kullan.

Modern, sade, enterprise seviyesinde bir arayüz oluştur.

Arayüz AI tarafından üretilmiş generic dashboard görünümünde olmamalıdır.

Aşağıdaki prensiplere uy:

- Consistent typography
- Compact data tables
- Clear visual hierarchy
- Minimal card usage
- Restrained color palette
- Accessible contrast
- Responsive layout
- Dark and light mode compatibility
- Clear loading states
- Empty states
- Error states
- Skeleton loading
- Accessible interactions
- Server-side pagination
- Advanced filtering
- JSON tree viewer
- Side-by-side JSON diff
- Detail drawers
- Contextual navigation

Gereksiz gradient, yoğun gölge, dekoratif animasyon ve aşırı büyük KPI kartları kullanma.

Severity renklerini yalnızca anlamlı güvenlik durumlarını göstermek için kullan.

## 22. Security Requirements

Defense-in-depth ve least privilege prensiplerini uygula.

Aşağıdaki risklere karşı gerekli kontrolleri tasarla:

- Direct prompt injection
- Indirect prompt injection
- Tool abuse
- MCP tool poisoning
- Memory poisoning
- Privilege escalation
- Cross-tenant data leakage
- Secret exposure
- Unauthorized policy modification
- Guardrail bypass
- Approval replay
- Resource exhaustion
- Audit log manipulation

Frontend kontrollerini güvenlik sınırı olarak kabul etme.

Tüm mandatory enforcement backend tarafında uygulanmalıdır.

Policy configuration içerisinden arbitrary Python, shell veya executable code çalıştırılmasına izin verme.

## 23. Testing Requirements

Aşağıdaki testleri oluştur:

- Unit tests
- Integration tests
- API authorization tests
- Policy inheritance tests
- Policy conflict tests
- Mandatory policy bypass tests
- Tenant isolation tests
- Prompt injection tests
- MCP response security tests
- PII redaction tests
- Secret leakage tests
- Evidence validation tests
- Memory poisoning tests
- Execution limit tests
- Concurrent execution tests
- Approval lifecycle tests
- Fail-closed tests
- Audit logging tests
- Existing SRE Agent regression tests

Mevcut scheduled ve manual agent execution senaryolarının çalışmaya devam ettiğini doğrula.

Guardrail policy'lerinin yalnızca UI üzerinde tanımlı olmadığını, runtime sırasında gerçekten enforce edildiğini test et.

## 24. Implementation Strategy

Geliştirmeyi aşağıdaki aşamalara böl:

Phase 1 — Repository analysis and architecture design

Phase 2 — Guardrail domain models and policy engine

Phase 3 — Database migrations and persistence

Phase 4 — Core deterministic guardrails

Phase 5 — Agent, LLM and MCP runtime integration

Phase 6 — Evaluation logging and observability

Phase 7 — Guardrails frontend

Phase 8 — Policy Tester and Human Approvals

Phase 9 — Security testing and regression testing

Phase 10 — Documentation

Her aşama sonrasında yapılan değişiklikleri, eklenen dosyaları, test sonuçlarını ve bilinen sınırlamaları raporla.

Mevcut platformda bulunmayan altyapıları varmış gibi kabul etme.

## 25. Documentation

Aşağıdaki dokümantasyonları oluştur:

- GUARDRAILS_ARCHITECTURE.md
- GUARDRAILS_POLICY_REFERENCE.md
- GUARDRAILS_RUNTIME_INTEGRATION.md
- GUARDRAILS_SECURITY_MODEL.md
- GUARDRAILS_API_REFERENCE.md
- GUARDRAILS_TESTING.md

Dokümantasyonlarda architecture diagrams, sequence diagrams, policy examples, execution flow, extension points ve operational troubleshooting bilgilerini göster.

## 26. Acceptance Criteria

Geliştirme aşağıdaki koşullar sağlandığında tamamlanmış kabul edilmelidir:

- Guardrails sayfası mevcut platforma entegre edilmiş olmalıdır.
- Policy'ler backend üzerinden yönetilebilmelidir.
- Guardrail Engine gerçek agent execution sırasında çalışmalıdır.
- Mandatory policy'ler bypass edilememelidir.
- Evaluation logları gerçek execution kayıtlarından oluşmalıdır.
- Before / After JSON güvenli şekilde görüntülenebilmelidir.
- Guardrail ihlalleri izlenebilmelidir.
- Policy Tester yan etkisiz çalışmalıdır.
- Agent Logging, MCP Logging ve LLM Monitoring ile correlation sağlanmalıdır.
- Mevcut SRE Agent'ın işlevleri korunmalıdır.
- Deterministic risk scoring değiştirilmemelidir.
- Gelecekte oluşturulacak custom agent'lar merkezi policy engine'i kullanabilmelidir.
- Security ve regression testleri başarıyla tamamlanmalıdır.

Sadece görsel bir dashboard oluşturup geliştirmeyi tamamlanmış kabul etme.

Uçtan uca çalışan, test edilebilir, sürdürülebilir ve güvenli bir Guardrails altyapısı oluştur.
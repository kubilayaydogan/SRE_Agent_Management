import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Loader2, PanelLeft, RotateCcw, Search, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { Markdown } from "@/components/Markdown";
import { Button, Select, Skeleton } from "@/components/ui/primitives";
import { ErrorState, Notice } from "@/components/ui/states";
import { Composer, type TimeChoice } from "@/features/chat/Composer";
import { ConversationSidebar } from "@/features/chat/ConversationSidebar";
import { FocusBar } from "@/features/chat/FocusBar";
import { InvestigationCard } from "@/features/chat/InvestigationCard";
import { RunFootprint } from "@/features/chat/RunFootprint";
import { SYSTEM_AGENT_ID, useAgents } from "@/features/agentbuilder/api";
import { errorToast, useConversation, useLlmModel, useMessages } from "@/hooks/queries";
import { sourceLabel } from "@/lib/runconfig";
import type { RunState } from "@/hooks/runReducer";
import { useAgentRun } from "@/hooks/useAgentRun";
import { api } from "@/services/api";
import { useAuth } from "@/services/auth";
import { cn, danismaId, fmtTime } from "@/lib/utils";
import type { Message, RunOut } from "@/types/api";

const EXAMPLES = [
  "PostgreSQL Lock Wait'leri uygulama latency'siyle aynı anda arttı mı?",
  "Reservation uygulaması neden yavaşladı?",
  "Son 30 dakikada PostgreSQL bağlantı sorunları var mı?",
  "Bu incident daha önce yaşandı mı?",
  "Son 24 saatin error rate'lerini analiz et.",
];

/** Takip soruları: sade metin bağlantıları (danışma "pill"leri değil). */
function Suggestions({ items, onPick, disabled, title = "Takip soruları" }: { items: string[]; onPick: (s: string) => void; disabled?: boolean; title?: string }) {
  if (!items.length) return null;
  return (
    <div className="mt-3 border-t border-line pt-2">
      <div className="mb-1 text-xs font-medium text-muted">{title}</div>
      <ul className="space-y-px">
        {items.map((s) => (
          <li key={s}>
            <button
              disabled={disabled}
              onClick={() => onPick(s)}
              className="inline-flex items-center gap-1.5 rounded-sm px-1 py-0.5 text-left text-[13px] text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-50"
            >
              <ArrowRight className="size-3 shrink-0 text-muted" />
              {s}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Investigation log düzeni: soru başlık satırı, yanıt altında kenarlıklı blok. Avatar / baloncuk yok. */
function Turn({ role, children, meta }: { role: "user" | "assistant"; children: React.ReactNode; meta?: React.ReactNode }) {
  if (role === "user")
    return (
      <div className="flex items-baseline gap-3 pt-2">
        <span className="w-14 shrink-0 text-xs font-medium text-muted">Soru</span>
        <div className="min-w-0 flex-1 text-[14px] font-medium whitespace-pre-wrap text-ink">{children}</div>
        {meta && <span className="shrink-0 text-2xs text-muted tabular-nums">{meta}</span>}
      </div>
    );
  return (
    <div className="flex gap-3">
      <span className="w-14 shrink-0 pt-2.5 text-xs font-medium text-muted">Yanıt</span>
      <div className="min-w-0 flex-1">
        <div className="rounded-lg border border-line bg-surface px-4 py-3">{children}</div>
        {meta && <div className="mt-1 text-2xs text-muted">{meta}</div>}
      </div>
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { llm: "Claude", deterministic: "deterministik (LLM yok)", memory: "kayıtlar", guardrail: "güvenlik policy'si" };

/** Yanıtın altındaki "bu yanıt nasıl üretildi" satırı: model + seçim kaynağı ve run kayıtlarına bağlantılar. */
function RunLinks({ md, canOpen }: { md: Message["metadata"]; canOpen: boolean }) {
  const inv = md.investigation;
  const m = inv ? (md.llm?.rca ?? md.llm?.chat) : md.llm?.chat;
  const usedLlm = (md.answer_source ?? "").startsWith("Claude");
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {m && usedLlm && m.model && (
        <span title="Neden bu model? Seçim kaynağı run başında kaydedilir.">
          model: <span className="font-mono">{m.model}</span> · kaynak: {sourceLabel(m)}
        </span>
      )}
      {inv?.investigation_id && (
        <Link className="text-accent-text hover:underline" to={`/activity/${inv.investigation_id}`}>
          Adımları aç
        </Link>
      )}
      {inv?.investigation_id && (
        <Link className="text-accent-text hover:underline" to={`/investigations/${inv.investigation_id}?tab=evidence`}>
          Evidence'ı aç
        </Link>
      )}
      {canOpen && inv?.investigation_id && (
        <Link className="text-accent-text hover:underline" to={`/investigations/${inv.investigation_id}?tab=tools`}>
          MCP çağrılarını aç
        </Link>
      )}
      {canOpen && md.run_id && (
        <Link className="text-accent-text hover:underline" to={`/agent-trace/${encodeURIComponent(md.run_id)}`} title="Bu sorunun node'ları, state değişiklikleri ve LLM çağrıları">
          Agent Trace
        </Link>
      )}
    </div>
  );
}

/** İlk kullanım: bir sorunun yanıta nasıl dönüştüğü. Her adım, run bittikten sonra açılabilen gerçek kayda karşılık gelir. */
function HowItWorks() {
  const steps: [string, string][] = [
    ["Soru", "Agent soruyu yorumlar: hangi servis, hangi zaman aralığı."],
    ["Veri toplama", "Dynatrace'ten MCP çağrılarıyla ölçüm okur. Her çağrı “MCP çağrıları”nda kayıtlıdır."],
    ["Evidence", "Okunan veriden ölçülen bulgular çıkarılır; her bulgunun bir evidence kimliği vardır."],
    ["Risk score", "Skor kuralla (deterministik) hesaplanır; dil modeli skoru değiştiremez."],
    ["Yorum", "Model bulguları açıklar. Yorum, ölçüm değildir: dayandığı evidence yanıtta belirtilir."],
  ];
  return (
    <details className="mt-3 border-t border-line pt-2">
      <summary className="cursor-pointer text-xs font-medium text-ink-2 hover:text-ink">Agent bir soruyu nasıl yanıtlar?</summary>
      <ol className="mt-2 space-y-1.5">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-2 text-xs">
            <span className="w-4 shrink-0 text-right text-muted tabular-nums">{i + 1}.</span>
            <span>
              <span className="font-medium text-ink">{t}.</span> <span className="text-ink-2">{d}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-2xs text-muted">
        Yanıt geldikten sonra altındaki “Adımları aç”, “Evidence'ı aç” ve “MCP çağrılarını aç” bağlantılarıyla bu run'ın kendi kayıtlarına gidebilirsiniz. Dynatrace verisi yoksa sonuç “veri yok” olarak
        gösterilir; örnek veri kullanılmaz.
      </p>
    </details>
  );
}

/**
 * Yanıtın üstündeki durum satırı: yanıt bir analiz değilse nedenini söyler. Sohbet yanıtı ile güvenlik engeli
 * aynı görünmesin diye ayrı tonlarda gösterilir; her biri kullanıcıya bir sonraki adımı verir.
 */
export function AnswerStatus({ md, onPick, busy, canOpen }: { md: Message["metadata"]; onPick: (s: string) => void; busy: boolean; canOpen: boolean }) {
  if (md.intent === "guardrail_blocked" || md.answer_source === "guardrail")
    return (
      <Notice tone="critical" className="mb-2">
        <span className="font-medium text-ink">Güvenlik policy'si bu isteği engelledi.</span> Soru modele ve Dynatrace'e gönderilmedi.
        {canOpen && md.run_id && (
          <>
            {" "}
            <Link className="text-accent-text hover:underline" to={`/guardrails?tab=logs&run_id=${encodeURIComponent(md.run_id)}`}>
              Hangi kural? Guardrails kaydını aç
            </Link>
          </>
        )}
      </Notice>
    );
  if (md.intent === "smalltalk") {
    const app = md.route?.focus_apps?.[0];
    const q = app ? `${app} için son 15 dakikayı analiz et` : "Son 15 dakikayı analiz et";
    return (
      <Notice tone="info" className="mb-2">
        <span className="font-medium text-ink">Genel soru olarak değerlendirildi; analiz yapılmadı.</span> Mesajda bir soru ya da istek bulunamadı. Bu bir engelleme değildir.
        <button type="button" disabled={busy} onClick={() => onPick(q)} className="ml-2 rounded border border-line bg-surface px-1.5 py-0.5 text-ink hover:bg-surface-2 disabled:opacity-50">
          {q}
        </button>
      </Notice>
    );
  }
  return null;
}

function SavedMessage({ m, onPick, busy, last, canOpen }: { m: Message; onPick: (s: string) => void; busy: boolean; last: boolean; canOpen: boolean }) {
  if (m.role === "user")
    return (
      <Turn
        role="user"
        meta={
          <>
            {fmtTime(m.created_at)}
            {m.metadata?.redacted && (
              <span className="ml-2" title="Mesajınızdaki gizli ya da kişisel değer kaydedilmeden önce maskelendi. Model, kayıtlar ve trace yalnız maskeli metni görür.">
                · gizli değer maskelendi
              </span>
            )}
          </>
        }
      >
        {m.content}
      </Turn>
    );
  const md = m.metadata ?? {};
  return (
    <Turn
      role="assistant"
      meta={
        <>
          {fmtTime(m.created_at)}
          {md.answer_source && ` · yanıt: ${SOURCE_LABEL[md.answer_source] ?? md.answer_source}`}
          {md.memory_counts && Object.values(md.memory_counts).some(Boolean) && ` · geçmiş kayıt: ${Object.entries(md.memory_counts).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")}`}
          <RunLinks md={md} canOpen={canOpen} />
        </>
      }
    >
      <AnswerStatus md={md} onPick={onPick} busy={busy} canOpen={canOpen} />
      <Markdown boldIds>{m.content || "_(boş yanıt)_"}</Markdown>
      {md.investigation && <InvestigationCard inv={md.investigation} />}
      {canOpen && md.run_id && (
        <RunFootprint runId={md.run_id} toolsTo={md.investigation?.investigation_id ? `/investigations/${md.investigation.investigation_id}?tab=tools` : undefined} />
      )}
      {last && <Suggestions items={md.suggestions ?? []} onPick={onPick} disabled={busy} />}
    </Turn>
  );
}

function LiveAnswer({ s }: { s: RunState }) {
  const lastThought = s.thinking[s.thinking.length - 1];
  const hasTools = s.tools.length > 0 || Object.keys(s.steps).length > 1;
  return (
    <Turn role="assistant">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted" aria-live="polite">
        {s.phase === "streaming" && <Loader2 className="size-3.5 animate-spin text-accent" />}
        <span>{lastThought?.message ?? "Başlatılıyor…"}</span>
        {s.connection === "reconnecting" && (
          <span className="inline-flex items-center gap-1 text-st-warning-ink">
            <WifiOff className="size-3.5" /> bağlantı koptu, yeniden bağlanılıyor (run sürüyor)
          </span>
        )}
        {s.cancelRequested && s.phase === "streaming" && <span className="text-st-warning-ink">iptal istendi…</span>}
      </div>
      {hasTools && (
        <details open={!s.text} className="mb-2 rounded-md border border-line bg-surface-2 px-3 py-2">
          <summary className="cursor-pointer text-xs text-ink-2">
            Agent adımları · {s.tools.filter((t) => t.state !== "running").length}/{s.tools.length} query
            {s.evidence.length > 0 && ` · ${s.evidence.length} evidence`}
          </summary>
          <div className="mt-2">
            <ActivityTimeline steps={s.steps} tools={s.tools} compact hideEmpty />
          </div>
        </details>
      )}
      {s.text ? <Markdown boldIds streaming={s.phase === "streaming"}>{s.text}</Markdown> : s.phase === "streaming" ? <Skeleton className="h-4 w-2/3" /> : null}
      {s.error && (
        <div role="alert" className="mt-2 flex items-start gap-2 rounded-md border border-l-2 border-st-critical/50 px-3 py-2 text-xs text-ink">
          <AlertTriangle className="mt-px size-4 shrink-0 text-st-critical" />
          <span>
            {s.error.code === "cancelled" ? "Run iptal edildi." : s.error.code === "timeout" ? "Timeout: analiz süre sınırını aştı." : s.error.message}
          </span>
        </div>
      )}
    </Turn>
  );
}

export default function InvestigatePage() {
  const { conversationId } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const conv = useConversation(conversationId);
  const msgs = useMessages(conversationId);
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [app, setApp] = useState("");
  const [showSide, setShowSide] = useState(false);
  // Agent seçimi: yeni danışmada seçilen agent (boş = platform varsayılanı); mevcut danışma kendi agent'ına bağlıdır
  const [pick, setPick] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const attachedFor = useRef<string | null>(null);
  const runFailed = useRef(false);
  // Ekrandaki bekleyen soru ve canlı yanıt hangi danışmaya ait (yeni danışmada null). Kullanıcı başka danışmaya
  // geçince bu durum taşınmaz; aksi halde yeni sorunun canlı yanıtı listedeki diğer danışmada da görünür.
  const owner = useRef<string | null>(conversationId ?? null);
  const gen = useRef(0);

  const run = useAgentRun((e) => {
    if (e.type === "error") runFailed.current = true;
    if (e.type === "done") {
      const g = gen.current;
      Promise.all([
        qc.invalidateQueries({ queryKey: ["messages"] }),
        qc.invalidateQueries({ queryKey: ["conversations"] }),
        qc.invalidateQueries({ queryKey: ["conversation"] }),
        qc.invalidateQueries({ queryKey: ["dashboard"] }),
        qc.invalidateQueries({ queryKey: ["wm"] }),
      ]).then(() => {
        if (g !== gen.current) return; // bu arada başka danışmaya geçildi
        setPendingUser(null);
        if (!runFailed.current) run.detach(); // hata/iptal mesajı ekranda kalsın
        runFailed.current = false;
      });
    }
  });
  const busy = run.state.phase === "streaming";

  // danışma değişti: önceki danışmanın bekleyen sorusu ve canlı yanıtı ekrandan kalkar (run backend'de sürer;
  // o danışmaya dönülünce active_run_id üzerinden yeniden bağlanılır)
  useEffect(() => {
    const id = conversationId ?? null;
    if (owner.current === id) return;
    owner.current = id;
    gen.current += 1;
    run.detach();
    setPendingUser(null);
    runFailed.current = false;
    attachedFor.current = null;
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  // sayfa yenilendiyse / başka sekmede başlatıldıysa süren run'a yeniden bağlan
  useEffect(() => {
    const id = conv.data?.id === conversationId ? conv.data?.active_run_id : null;
    if (id && attachedFor.current !== id) {
      attachedFor.current = id;
      void run.attach(id);
    }
  }, [conv.data?.id, conv.data?.active_run_id, conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (conv.data?.application_id) setApp(conv.data.application_id);
  }, [conv.data?.application_id]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs.data?.items.length, run.state.text.length, pendingUser, run.state.tools.length]);

  async function send(text: string, time: TimeChoice | null, baseline: TimeChoice | null = null) {
    const g = gen.current;
    setPendingUser(text);
    try {
      const r = await api.post<RunOut>("/agent/chat", {
        message: text,
        conversation_id: conversationId ?? null,
        agent_id: conversationId ? null : pick || null,
        application_id: app || null,
        time_range: time,
        baseline,
      });
      if (g !== gen.current) {
        // yanıt gelmeden başka danışmaya geçildi; run kendi danışmasında sürer, liste yenilensin
        qc.invalidateQueries({ queryKey: ["conversations"] });
        return;
      }
      attachedFor.current = r.run_id;
      if (!conversationId && r.conversation_id) {
        owner.current = r.conversation_id; // aynı soru yeni danışmanın sayfasında kalır
        nav(`/investigate/${r.conversation_id}`, { replace: true });
        qc.invalidateQueries({ queryKey: ["conversations"] });
      }
      void run.attach(r.run_id, r.stream_url);
    } catch (e) {
      if (g === gen.current) setPendingUser(null);
      errorToast(e, "Soru gönderilemedi");
    }
  }

  async function resume() {
    if (!conversationId) return;
    try {
      const r = await api.post<RunOut>(`/conversations/${conversationId}/resume`);
      attachedFor.current = r.run_id;
      void run.attach(r.run_id, r.stream_url);
    } catch (e) {
      errorToast(e, "Sürdürülemedi");
    }
  }

  function newConversation() {
    setShowSide(false);
    nav("/investigate");
  }

  const canRunAgents = can("sre");
  const agentList = useAgents({ mode: "chat", runnable: true }, canRunAgents);
  const choices = agentList.data?.items ?? [];
  const defaultAgent = agentList.data?.default_chat_agent_id ?? SYSTEM_AGENT_ID;
  const convAgent = conversationId ? (conv.data?.agent_id ?? (conv.data ? SYSTEM_AGENT_ID : null)) : null;
  const current = convAgent ?? (pick || defaultAgent);
  const currentAgent = choices.find((a) => a.id === current);
  const llmState = useLlmModel();
  const sysModel = current === SYSTEM_AGENT_ID ? llmState.data?.effective?.chat : undefined;

  function changeAgent(v: string) {
    if (conversationId && v !== convAgent) {
      setPick(v);
      nav("/investigate");
      toast.info("Agent değişti: yeni danışma başlatıldı", { description: "Önceki danışma kendi agent'ıyla kayıtlı kalır." });
      return;
    }
    setPick(v === defaultAgent ? "" : v);
  }

  const agentSlot = canRunAgents && choices.length > 1 && (
    <Select
      aria-label="agent seçimi"
      title="Soru-Cevap agent'ı. Değiştirmek yeni danışma başlatır."
      value={current}
      onChange={(e) => changeAgent(e.target.value)}
      disabled={busy}
      className="h-8 w-44 text-xs"
    >
      {!currentAgent && convAgent && <option value={convAgent}>kullanılamayan agent</option>}
      {choices.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
          {a.id === defaultAgent ? " (varsayılan)" : ""}
        </option>
      ))}
    </Select>
  );
  const agentNote =
    convAgent && !currentAgent && agentList.data ? (
      <p className="mt-1 text-2xs text-st-warning-ink">Bu danışmanın agent'ı artık çalıştırılamıyor (yayından kaldırılmış ya da arşivlenmiş); yeni danışma başlatın.</p>
    ) : currentAgent && currentAgent.kind === "custom" ? (
      <p className="mt-1 text-2xs text-muted">
        Agent: <b>{currentAgent.name}</b> {currentAgent.published_version_label} · {currentAgent.model?.model ?? ""}
      </p>
    ) : sysModel?.model ? (
      <p className="mt-1 text-2xs text-muted" title="Gömülü SRE Agent için öncelik: üst bardaki model seçimi > LLM profili > ortam değişkeni">
        Model: <span className="font-mono">{sysModel.model}</span> · kaynak: {sourceLabel(sysModel)}
      </p>
    ) : null;

  const items = msgs.data?.items ?? [];
  const lastAssistant = [...items].reverse().find((m) => m.role === "assistant");
  const canRun = can("sre");

  return (
    <div className="flex h-full">
      <aside className={cn("w-72 shrink-0 border-r border-line bg-surface max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-30", showSide ? "max-md:block" : "max-md:hidden")}>
        <ConversationSidebar onNew={newConversation} activeId={conversationId} />
      </aside>
      {showSide && <div className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setShowSide(false)} />}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 items-center gap-2 border-b border-line px-4">
          <button className="text-ink-2 md:hidden" onClick={() => setShowSide(true)} aria-label="danışmalar">
            <PanelLeft className="size-5" />
          </button>
          <h1 className="truncate text-[13px] font-semibold text-ink">{conv.data?.title ?? (conversationId ? "…" : "Yeni danışma")}</h1>
          {busy && (
            <span className="ml-2 inline-flex items-center gap-1 text-xs text-accent-text">
              <Loader2 className="size-3.5 animate-spin" /> çalışıyor
            </span>
          )}
          {conversationId && (
            <span className="shrink-0 font-mono text-2xs text-muted" title={`Danışma ID · ${conversationId}`}>
              {danismaId(conversationId)}
            </span>
          )}
          <FocusBar conversationId={conversationId} busy={busy} canEdit={canRun} />
        </div>
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-4xl space-y-4 px-4 py-5">
            {conversationId && (msgs.isLoading || conv.isLoading) && (
              <div className="space-y-4">
                <Skeleton className="ml-auto h-10 w-1/2" />
                <Skeleton className="h-32" />
              </div>
            )}
            {(conv.error || msgs.error) && <ErrorState error={conv.error ?? msgs.error} onRetry={() => (conv.refetch(), msgs.refetch())} />}
            {!conversationId && !pendingUser && (
              <div className="rounded-lg border border-line bg-surface p-4">
                <div className="flex items-start gap-3">
                  <Search className="mt-0.5 size-4 shrink-0 text-muted" />
                  <div>
                    <p className="text-[13px] font-medium text-ink">Yeni danışma</p>
                    <p className="mt-0.5 max-w-2xl text-xs text-muted">
                      Agent Dynatrace MCP üzerinden servis, PostgreSQL, log ve trace verilerini toplar; evidence'ı ilişkilendirir, deterministik risk score hesaplar ve
                      geçmiş incelemelerle karşılaştırır. Sonuç, inceleme kaydı olarak saklanır.
                    </p>
                  </div>
                </div>
                {canRun && <Suggestions title="Örnek sorular" items={EXAMPLES} onPick={(s) => send(s, null)} />}
                <HowItWorks />
              </div>
            )}
            {items.map((m) => (
              <SavedMessage key={m.id} m={m} onPick={(s) => send(s, null)} busy={busy || !canRun} last={m.id === lastAssistant?.id && !busy && !pendingUser} canOpen={canRun} />
            ))}
            {pendingUser && items[items.length - 1]?.content !== pendingUser && <Turn role="user">{pendingUser}</Turn>}
            {run.state.phase !== "idle" && <LiveAnswer s={run.state} />}
            {conv.data?.resumable && !busy && (
              <div className="flex items-center gap-3 rounded-md border border-l-2 border-st-warning/50 bg-surface px-3 py-2 text-[13px]">
                <AlertTriangle className="size-4 shrink-0 text-st-warning" />
                <span className="flex-1">Son soru yarıda kaldı (ör. servis yeniden başlatıldı). Kaldığı adımdan sürdürülebilir: {conv.data.pending_steps.join(", ")}</span>
                {canRun && (
                  <Button size="sm" variant="outline" onClick={resume}>
                    <RotateCcw /> Sürdür
                  </Button>
                )}
              </div>
            )}
            <div ref={bottom} />
          </div>
        </div>
        <Composer
          onSend={send}
          onCancel={run.cancel}
          busy={busy}
          disabled={!canRun}
          disabledReason="İzleyici rolü agent çalıştıramaz"
          app={app}
          onApp={setApp}
          agentSlot={agentSlot}
          footnote={agentNote}
        />
      </section>
    </div>
  );
}

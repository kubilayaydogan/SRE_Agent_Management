/** Workflow canvas (React Flow): sürüklenebilir / yakınlaştırılabilir; node'lar ve bağlantılar tanımın kendisidir.
 *  Konumlar ve viewport kaydedilir (layout), node'daki doğrulama hataları ve çözülmüş model node üzerinde görünür. */
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps,
  type Viewport,
  applyEdgeChanges,
  applyNodeChanges,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, AlertTriangle, Brain, Braces, CalendarClock, CircleHelp, Database, FileText, Flag, GitBranch, History, Link2Off, MessageCircle, MessageSquareText, Microscope, Play, Plug, Route, Sparkles, X, XCircle, ZoomIn } from "lucide-react";
import { useCallback, useMemo, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { useTheme } from "@/lib/theme";
import { cn, fmtDuration } from "@/lib/utils";
import { NODE_TR, SLOTS, SLOT_LABEL, type Definition, type Issue, type ResolvedModel, type SlotName, type WfEdge, type WfNode } from "./api";
import { connectionProblem, resolveConnection, slotProblem, structureHints, type Hint } from "./guide";

const SLOT_TYPES = new Set<string>(SLOTS.map((s) => `sre_${s}`));

export const NODE_ICON: Record<string, typeof Play> = {
  start: Play,
  llm: Sparkles,
  mcp_tool: Plug,
  condition: GitBranch,
  memory_retrieval: Brain,
  structured_output: Braces,
  result: Flag,
  sre_plan: CalendarClock,
  sre_collect: Database,
  sre_analyze: Activity,
  sre_extra_evidence: ZoomIn,
  sre_explain: MessageSquareText,
  sre_finalize: FileText,
  sre_route: Route,
  sre_investigate: Microscope,
  sre_recall: History,
  sre_respond: MessageCircle,
};

export interface NodeData extends Record<string, unknown> {
  node: WfNode;
  issues: Issue[];
  hints: Hint[];
  model: ResolvedModel | null;
  run?: { status: string; duration_ms?: number | null } | null;
  readOnly: boolean;
  /** Investigate: alan → bağlı alt adım node'unun adı. */
  slots?: Partial<Record<SlotName, string>>;
  /** Bu node bir Investigate'in alt adımıysa hangi alan. */
  subOf?: SlotName | null;
}

type FlowNode = Node<NodeData, "agent">;

function summary(n: WfNode): string {
  const c = n.config ?? {};
  switch (n.type) {
    case "llm":
    case "structured_output":
      return c.output_var ? `→ ${String(c.output_var)}` : "";
    case "mcp_tool":
      return [c.tool, c.output_var && `→ ${String(c.output_var)}`].filter(Boolean).join(" ");
    case "memory_retrieval":
      return c.output_var ? `→ ${String(c.output_var)}` : "";
    case "condition":
      return c.field ? `${String(c.field)} ${String(c.operator ?? "")} ${c.value != null ? String(c.value) : ""}`.trim() : "";
    case "result":
      return typeof c.template === "string" ? c.template.slice(0, 40) : "";
    case "sre_plan":
    case "sre_investigate":
      return [c.route_var ? `${String(c.route_var)} /` : "", c.start ? "mutlak pencere" : c.minutes ? `son ${String(c.minutes)} dk` : "varsayılan pencere", c.output_var && `→ ${String(c.output_var)}`].filter(Boolean).join(" ");
    case "sre_respond":
      return [c.analysis_var, c.memory_var && `+ ${String(c.memory_var)}`, c.output_var && `→ ${String(c.output_var)}`].filter(Boolean).join(" ");
    default:
      if (n.type.startsWith("sre_")) return [c.input_var && c.input_var !== c.output_var ? String(c.input_var) : "", c.output_var && `→ ${String(c.output_var)}`].filter(Boolean).join(" ");
      return "";
  }
}

function AgentNode({ data, selected }: NodeProps<FlowNode>) {
  const { node: n, issues, hints, model, run, slots, subOf } = data;
  const isInv = n.type === "sre_investigate";
  const Icon = NODE_ICON[n.type] ?? Sparkles;
  const errors = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warning");
  const isCond = n.type === "condition";
  return (
    <div
      data-testid={`node-${n.id}`}
      className={cn(
        "w-56 rounded-md border bg-surface text-left shadow-sm",
        subOf && "border-dashed",
        selected ? "border-accent ring-2 ring-accent/30" : "border-line-strong",
        errors.length ? "border-st-critical" : warns.length ? "border-st-warning" : "",
        n.type.startsWith("sre_") && "border-l-2 border-l-accent",
      )}
      title={issues.map((i) => `${i.severity === "error" ? "Hata" : "Uyarı"}: ${i.message}`).join("\n") || undefined}
    >
      {n.type !== "start" && !subOf && <Handle id="in" type="target" position={Position.Left} style={isInv ? { top: 34 } : undefined} title="Giriş: önceki adımın çıkışını buraya bırakın" className="!size-3 !bg-ink-2" />}
      {SLOT_TYPES.has(n.type) && (
        <Handle id="slot" type="target" position={Position.Left} style={{ top: 14 }} title="Alt adım girişi: Investigate node'undaki aynı adlı alandan buraya bağlayın" className="!size-3 !rounded-sm !bg-accent" />
      )}
      <div className="flex items-center gap-1.5 border-b border-line px-2 py-1.5">
        <Icon className="size-3.5 shrink-0 text-accent-text" aria-hidden />
        <span className="truncate text-xs font-semibold text-ink">{n.label || NODE_TR[n.type] || n.type}</span>
        <span className="ml-auto text-2xs text-muted">{NODE_TR[n.type] ?? n.type}</span>
      </div>
      <div className="space-y-0.5 px-2 py-1.5">
        <div className="font-mono text-2xs text-muted">{n.id}</div>
        {summary(n) && <div className="truncate font-mono text-2xs text-ink-2">{summary(n)}</div>}
        {subOf && <div className="text-2xs text-accent-text">Investigate alt adımı: {SLOT_LABEL[subOf]}</div>}
        {model && (
          <div className="truncate text-2xs" title={`Çözülmüş model (${model.source === "node" ? "node ayarı" : "agent varsayılanı"})`}>
            <span className="text-muted">model: </span>
            <span className="font-mono text-ink">{model.model ?? "seçilmedi"}</span>
            <span className="text-muted"> · {model.source === "node" ? "node" : "agent"}</span>
          </div>
        )}
        {run && (
          <div className={cn("text-2xs", run.status === "failed" ? "text-st-critical-ink" : run.status === "ok" ? "text-st-good-ink" : "text-st-warning-ink")}>
            {run.status === "ok" ? "✓ çalıştı" : run.status === "failed" ? "✗ hata" : "… çalışıyor"}
            {run.duration_ms != null && ` · ${fmtDuration(run.duration_ms)}`}
          </div>
        )}
        {errors.length > 0 && (
          <div className="flex items-start gap-1 text-2xs text-st-critical-ink">
            <XCircle className="mt-px size-3 shrink-0" aria-hidden />
            <span className="line-clamp-2">{errors[0].message}{errors.length > 1 && ` (+${errors.length - 1})`}</span>
          </div>
        )}
        {!errors.length &&
          hints.map((h) => (
            <div key={h.kind} className="flex items-start gap-1 text-2xs text-st-warning-ink">
              <Link2Off className="mt-px size-3 shrink-0" aria-hidden />
              <span>{h.message}</span>
            </div>
          ))}
        {!errors.length && warns.length > 0 && (
          <div className="flex items-start gap-1 text-2xs text-st-warning-ink">
            <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden />
            <span className="line-clamp-2">{warns[0].message}{warns.length > 1 && ` (+${warns.length - 1})`}</span>
          </div>
        )}
      </div>
      {isInv && (
        <div className="border-t border-line" role="group" aria-label="alt adım alanları">
          <div className="px-2 pt-1 text-[10px] uppercase tracking-wide text-muted">Alt adımlar</div>
          {SLOTS.map((s) => (
            <div
              key={s}
              data-testid={`slot-${s}`}
              className={cn("relative flex items-center gap-2 px-2 py-0.5 text-2xs", slots?.[s] && "bg-surface-2")}
              title={slots?.[s] ? `${SLOT_LABEL[s]}: ${slots[s]} node'unun ayarlarıyla çalışır` : `${SLOT_LABEL[s]}: boş (varsayılan ayarlarla çalışır). Sağdaki noktadan bir ${SLOT_LABEL[s]} node'una sürükleyin.`}
            >
              <span className="w-12 shrink-0 font-medium text-ink">{SLOT_LABEL[s]}</span>
              <span className={cn("min-w-0 flex-1 truncate", slots?.[s] ? "text-accent-text" : "text-muted")}>{slots?.[s] ?? "varsayılan"}</span>
              <Handle id={`slot:${s}`} type="source" position={Position.Right} className={cn("!size-3 !rounded-sm", slots?.[s] ? "!bg-accent" : "!bg-ink-2")} />
            </div>
          ))}
          <div className="h-1" />
        </div>
      )}
      {isCond ? (
        <>
          <Handle id="true" type="source" position={Position.Right} style={{ top: "35%" }} title="Koşul doğruysa bu yoldan devam eder" className="!size-3 !bg-st-good" />
          <Handle id="false" type="source" position={Position.Right} style={{ top: "70%" }} title="Koşul yanlışsa bu yoldan devam eder" className="!size-3 !bg-st-critical" />
          <span className="pointer-events-none absolute -right-9 top-[28%] text-2xs text-st-good-ink">true</span>
          <span className="pointer-events-none absolute -right-9 top-[63%] text-2xs text-st-critical-ink">false</span>
        </>
      ) : (
        n.type !== "result" && !subOf && <Handle id="out" type="source" position={Position.Right} style={isInv ? { top: 34 } : undefined} title="Çıkış: sürükleyip bir sonraki adımın girişine bırakın" className="!size-3 !bg-ink-2" />
      )}
    </div>
  );
}

const nodeTypes = { agent: AgentNode };

export interface CanvasProps {
  nodes: WfNode[];
  edges: WfEdge[];
  viewport: Viewport;
  issues: Issue[];
  models: Record<string, ResolvedModel>;
  runState?: Record<string, { status: string; duration_ms?: number | null }>;
  selected: string | null;
  readOnly: boolean;
  onChange: (nodes: WfNode[], edges: WfEdge[]) => void;
  onViewport: (v: Viewport) => void;
  onSelect: (id: string | null) => void;
  onDropNode: (type: string, pos: { x: number; y: number }) => void;
}

function toFlowEdge(e: WfEdge): Edge {
  if (e.slot)
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: `slot:${e.slot}`,
      targetHandle: "slot",
      style: { strokeDasharray: "4 3" },
      className: "stroke-accent",
    };
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.branch ?? "out",
    targetHandle: "in",
    label: e.branch ?? undefined,
    markerEnd: { type: MarkerType.ArrowClosed },
    className: e.branch === "false" ? "stroke-st-critical" : undefined,
  };
}

function Inner(p: CanvasProps) {
  const rf = useReactFlow();
  const { theme } = useTheme();
  const byNode = useMemo(() => {
    const m: Record<string, Issue[]> = {};
    for (const i of p.issues) if (i.node_id) (m[i.node_id] ??= []).push(i);
    return m;
  }, [p.issues]);

  const hints = useMemo(() => structureHints({ workflow: { nodes: p.nodes, edges: p.edges } } as Definition), [p.nodes, p.edges]);
  const [help, setHelp] = useState(() => localStorage.getItem("ab.canvasHelp") !== "0");
  const slotInfo = useMemo(() => {
    const label = (id: string) => {
      const n = p.nodes.find((x) => x.id === id);
      return n ? n.label || n.id : id;
    };
    const slots: Record<string, Partial<Record<SlotName, string>>> = {};
    const subOf: Record<string, SlotName> = {};
    for (const e of p.edges)
      if (e.slot) {
        (slots[e.source] ??= {})[e.slot] = label(e.target);
        subOf[e.target] = e.slot;
      }
    return { slots, subOf };
  }, [p.nodes, p.edges]);
  const flowNodes: FlowNode[] = useMemo(
    () =>
      p.nodes.map((n) => ({
        id: n.id,
        type: "agent",
        position: n.position ?? { x: 0, y: 0 },
        selected: p.selected === n.id,
        deletable: !p.readOnly && n.type !== "start",
        data: { node: n, issues: byNode[n.id] ?? [], hints: p.readOnly ? [] : (hints[n.id] ?? []), model: p.models[n.id] ?? null, run: p.runState?.[n.id] ?? null, readOnly: p.readOnly, slots: slotInfo.slots[n.id], subOf: slotInfo.subOf[n.id] ?? null },
      })),
    [p.nodes, p.selected, p.readOnly, byNode, p.models, p.runState, hints, slotInfo],
  );
  const flowEdges = useMemo(() => p.edges.map(toFlowEdge), [p.edges]);

  const onNodesChange = useCallback(
    (ch: NodeChange<FlowNode>[]) => {
      if (p.readOnly) {
        const sel = ch.find((c) => c.type === "select" && c.selected);
        if (sel && sel.type === "select") p.onSelect(sel.id);
        return;
      }
      const next = applyNodeChanges(ch, flowNodes);
      const removed = new Set(ch.filter((c) => c.type === "remove").map((c) => c.id));
      const nodes = next.map((fn) => ({ ...fn.data.node, position: { x: Math.round(fn.position.x), y: Math.round(fn.position.y) } }));
      const moved = ch.some((c) => c.type === "position" || c.type === "remove");
      if (moved) p.onChange(nodes, p.edges.filter((e) => !removed.has(e.source) && !removed.has(e.target)));
      const sel = ch.find((c) => c.type === "select");
      if (sel && sel.type === "select") p.onSelect(sel.selected ? sel.id : null);
    },
    [flowNodes, p],
  );

  const onEdgesChange = useCallback(
    (ch: EdgeChange[]) => {
      if (p.readOnly) return;
      if (!ch.some((c) => c.type === "remove")) return;
      const keep = new Set(applyEdgeChanges(ch, flowEdges).map((e) => e.id));
      p.onChange(p.nodes, p.edges.filter((e) => keep.has(e.id)));
    },
    [flowEdges, p],
  );

  const onConnect = useCallback(
    (raw: Connection) => {
      if (p.readOnly || !raw.source || !raw.target) return;
      // Bağlantı hangi uçtan başlatılırsa başlatılsın aynı yorumlanır (ör. Plan node'undan Investigate alanına ya da tersi)
      const r = resolveConnection(raw);
      if (r.kind === "error") {
        toast.warning("Bu bağlantı yapılamaz", { description: r.message });
        return;
      }
      // Investigate alt adım alanı: akış bağlantısı değildir; alana aynı türden tek node bağlanır
      if (r.kind === "slot") {
        const slot = r.slot as SlotName;
        const def = { workflow: { nodes: p.nodes, edges: p.edges } } as Definition;
        const problem = !SLOT_TYPES.has(p.nodes.find((n) => n.id === r.target)?.type ?? "")
          ? "Alt adım alanına yalnız Plan, Collect, Analyze, Extra Evidence, Explain ya da Finalize node'u bağlanır."
          : slotProblem(def, r.source, r.target, slot);
        if (problem) {
          toast.warning("Bu bağlantı yapılamaz", { description: problem });
          return;
        }
        const keep = p.edges.filter((e) => !(e.slot && ((e.source === r.source && e.slot === slot) || e.target === r.target)));
        p.onChange(p.nodes, [...keep, { id: `s_${r.source}_${slot}`.slice(0, 80), source: r.source, target: r.target, branch: null, slot }]);
        toast.success(`${SLOT_LABEL[slot]} alt adımı bağlandı`, { description: "Investigate bu adımı bağlı node'un ayarlarıyla çalıştırır." });
        return;
      }
      const c = { source: r.source, target: r.target };
      const branch = r.branch;
      // Neden bağlanamadığını açıkla (sessizce reddetme); aynı çıkıştaki eski bağlantı yeni hedefle değişir
      const rest0 = p.edges.filter((e) => !(e.source === c.source && !e.slot && (e.branch ?? null) === branch));
      const problem = connectionProblem({ workflow: { nodes: p.nodes, edges: rest0 } } as Definition, c.source, c.target, branch);
      if (problem) {
        toast.warning("Bu bağlantı yapılamaz", { description: problem });
        return;
      }
      const replaced = p.edges.find((e) => e.source === c.source && !e.slot && (e.branch ?? null) === branch);
      if (replaced && replaced.target !== c.target)
        toast.info("Bağlantı değiştirildi", { description: "Bir çıkıştan tek bağlantı çıkar; önceki bağlantı yenisiyle değişti." });
      const id = `e_${c.source}_${branch ? `${branch}_` : ""}${c.target}`.slice(0, 80);
      if (p.edges.some((e) => e.id === id)) return;
      // aynı çıkıştan ikinci bağlantı: eskisi yenisiyle değişir (her node tek çıkış; koşul dal başına tek)
      const rest = p.edges.filter((e) => !(e.source === c.source && !e.slot && (e.branch ?? null) === branch));
      p.onChange(p.nodes, [...rest, { id, source: c.source, target: c.target, branch }]);
    },
    [p],
  );

  function onDrop(e: DragEvent) {
    e.preventDefault();
    const type = e.dataTransfer.getData("application/x-agent-node");
    if (!type || p.readOnly) return;
    const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    p.onDropNode(type, { x: Math.round(pos.x), y: Math.round(pos.y) });
  }

  return (
    <div className="h-full w-full" onDragOver={(e) => (e.preventDefault(), (e.dataTransfer.dropEffect = "move"))} onDrop={onDrop} aria-label="workflow canvas">
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        colorMode={theme}
        defaultViewport={p.viewport}
        onMoveEnd={(_, v) => p.onViewport({ x: Math.round(v.x), y: Math.round(v.y), zoom: Math.round(v.zoom * 100) / 100 })}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={36}
        onPaneClick={() => p.onSelect(null)}
        nodesDraggable={!p.readOnly}
        nodesConnectable={!p.readOnly}
        edgesFocusable={!p.readOnly}
        deleteKeyCode={p.readOnly ? null : ["Backspace", "Delete"]}
        minZoom={0.2}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
        <Controls showInteractive={false} aria-label="canvas kontrolleri" />
        <MiniMap pannable zoomable className="!bg-surface" />
        <Panel position="top-left">
          {help && !p.readOnly ? (
            <div className="max-w-80 rounded-md border border-line-strong bg-surface p-2.5 text-2xs text-ink-2 shadow-sm" role="note" aria-label="canvas yardımı">
              <div className="mb-1 flex items-center gap-1 font-semibold text-ink">
                <CircleHelp className="size-3.5 text-accent-text" /> Nasıl kullanılır?
                <button className="ml-auto text-muted hover:text-ink" aria-label="yardımı gizle" onClick={() => (setHelp(false), localStorage.setItem("ab.canvasHelp", "0"))}>
                  <X className="size-3.5" />
                </button>
              </div>
              <ol className="list-decimal space-y-0.5 pl-4">
                <li>Soldaki paletten bir adımı sürükleyin ya da tıklayın.</li>
                <li>
                  Bir node'un <b>sağındaki</b> noktadan (çıkış) sürükleyip sonraki node'un <b>solundaki</b> noktaya (giriş) bırakın.
                </li>
                <li>Akış soldan sağa gider: Başlangıç → (veri topla) → (karar ver) → LLM → Sonuç.</li>
                <li>Bir node'a tıklayınca ne işe yaradığını ve sonrasına ne bağlanacağını sağ panelde görürsünüz.</li>
                <li>
                  <b>Investigate</b> node'undaki “Alt adımlar” satırlarının sağındaki noktalardan Plan, Collect, Analyze, Extra, Explain ve Finalize node'larına bağlayın; bağlı adım o node'un ayarlarıyla çalışır.
                </li>
                <li>Silmek için seçip Delete; turuncu yazı eksik bağlantıyı, kırmızı çerçeve hatayı gösterir.</li>
              </ol>
            </div>
          ) : (
            !p.readOnly && (
              <button className="rounded-md border border-line bg-surface px-2 py-1 text-2xs text-muted shadow-sm hover:text-ink" onClick={() => (setHelp(true), localStorage.setItem("ab.canvasHelp", "1"))}>
                <CircleHelp className="mr-1 inline size-3" />
                Yardım
              </button>
            )
          )}
        </Panel>
      </ReactFlow>
    </div>
  );
}

export function Canvas(p: CanvasProps) {
  return (
    <ReactFlowProvider>
      <Inner {...p} />
    </ReactFlowProvider>
  );
}

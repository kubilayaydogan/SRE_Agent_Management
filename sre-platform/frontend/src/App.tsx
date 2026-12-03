import { Loader2 } from "lucide-react";
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from "react-router";
import { EmptyState } from "@/components/ui/states";
import { AppLayout } from "@/layouts/AppLayout";
import LoginPage from "@/pages/LoginPage";
import { useAuth } from "@/services/auth";

const Dashboard = lazy(() => import("@/pages/DashboardPage"));
const Investigate = lazy(() => import("@/pages/InvestigatePage"));
const Activity = lazy(() => import("@/pages/ActivityPage"));
const History = lazy(() => import("@/pages/HistoryPage"));
const InvestigationDetail = lazy(() => import("@/pages/InvestigationDetailPage"));
const Incidents = lazy(() => import("@/pages/IncidentsPage"));
const IncidentDetail = lazy(() => import("@/pages/IncidentDetailPage"));
const Rcas = lazy(() => import("@/pages/RcaListPage"));
const Evidences = lazy(() => import("@/pages/EvidencesPage"));
const Evaluation = lazy(() => import("@/pages/EvaluationPage"));
const RcaDetail = lazy(() => import("@/pages/RcaDetailPage"));
const Knowledge = lazy(() => import("@/pages/KnowledgePage"));
const Approvals = lazy(() => import("@/pages/ApprovalsPage"));
const LlmObservability = lazy(() => import("@/pages/LlmObservabilityPage"));
const McpCalls = lazy(() => import("@/pages/McpCallsPage"));
const AgentTrace = lazy(() => import("@/pages/AgentTracePage"));
const AgentMemory = lazy(() => import("@/pages/AgentMemoryPage"));
const AgentMiddleware = lazy(() => import("@/pages/AgentMiddlewarePage"));
const Guardrails = lazy(() => import("@/pages/GuardrailsPage"));
const ContextWindows = lazy(() => import("@/pages/ContextWindowsPage"));
const AgentBuilder = lazy(() => import("@/pages/AgentBuilderPage"));
const Settings = lazy(() => import("@/pages/SettingsPage"));
const IdLookup = lazy(() => import("@/pages/IdLookupPage"));
const HowItWorks = lazy(() => import("@/pages/HowItWorksPage"));
const Account = lazy(() => import("@/pages/AccountPage"));

function Loading() {
  return (
    <div className="grid h-full place-items-center text-muted">
      <Loader2 className="size-6 animate-spin" aria-label="yükleniyor" />
    </div>
  );
}

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <>{children}</>;
}

const s = (el: ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>;

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    path: "/",
    element: (
      <Protected>
        <AppLayout />
      </Protected>
    ),
    children: [
      { index: true, element: s(<Dashboard />) },
      { path: "investigate/:conversationId?", element: s(<Investigate />) },
      { path: "activity/:investigationId?", element: s(<Activity />) },
      { path: "investigations", element: s(<History />) },
      { path: "investigations/:id", element: s(<InvestigationDetail />) },
      { path: "incidents", element: s(<Incidents />) },
      { path: "incidents/:id", element: s(<IncidentDetail />) },
      { path: "rca", element: s(<Rcas />) },
      { path: "evidence", element: s(<Evidences />) },
      { path: "evaluation", element: s(<Evaluation />) },
      { path: "find", element: s(<IdLookup />) },
      { path: "rca/:id", element: s(<RcaDetail />) },
      { path: "knowledge", element: s(<Knowledge />) },
      { path: "approvals", element: s(<Approvals />) },
      { path: "llm", element: s(<LlmObservability />) },
      { path: "mcp-calls", element: s(<McpCalls />) },
      { path: "agent-trace/:key?", element: s(<AgentTrace />) },
      { path: "agent-memory", element: s(<AgentMemory />) },
      { path: "agent-middleware", element: s(<AgentMiddleware />) },
      { path: "guardrails", element: s(<Guardrails />) },
      { path: "context-windows", element: s(<ContextWindows />) },
      { path: "agent-builder/:id?", element: s(<AgentBuilder />) },
      { path: "settings/:section?", element: s(<Settings />) },
      { path: "how-it-works", element: s(<HowItWorks />) },
      { path: "account", element: s(<Account />) },
      { path: "*", element: <EmptyState title="Sayfa bulunamadı" description="Adres hatalı olabilir." /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}

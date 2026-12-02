import { AlertTriangle } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/primitives";

/** Yeni sürüm yayınlandığında açık sekmenin eski paketi bulamaması: yeniden yükleme çözer. */
const STALE = /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically/i;

interface Props {
  children: ReactNode;
  /** Değişince hata durumu sıfırlanır (ör. adres): başka sayfaya geçmek hatayı kapatır. */
  resetKey?: string;
}

interface State {
  error: Error | null;
}

/**
 * Sayfa içeriğindeki beklenmeyen bir hata tüm uygulamayı boş bırakmaz: menü ve üst çubuk çalışmaya devam eder,
 * içerik alanında ne olduğu ve ne yapılabileceği yazar. Teknik ayrıntı istenirse açılır.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("sayfa hatası", error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = STALE.test(error.message ?? "");
    return (
      <div role="alert" className="mx-auto mt-16 max-w-xl rounded-md border border-line bg-surface px-5 py-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-st-warning-ink" aria-hidden />
          <div className="min-w-0 space-y-2">
            <h2 className="text-sm font-semibold text-ink">{stale ? "Yeni bir sürüm yayınlandı" : "Bu sayfa gösterilemedi"}</h2>
            <p className="text-sm text-ink-2">
              {stale
                ? "Açık olan sayfa eski sürüme ait. Sayfayı yeniden yükleyince güncel sürüm açılır."
                : "Sayfa içeriği hazırlanırken beklenmeyen bir hata oluştu. Verileriniz etkilenmedi; menüden başka bir sayfaya geçebilir ya da yeniden deneyebilirsiniz."}
            </p>
            <div className="flex flex-wrap gap-2">
              {!stale && (
                <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>
                  Yeniden dene
                </Button>
              )}
              <Button variant={stale ? "primary" : "outline"} size="sm" onClick={() => window.location.reload()}>
                Sayfayı yeniden yükle
              </Button>
            </div>
            {!stale && (
              <details className="text-xs text-muted">
                <summary className="cursor-pointer">Teknik ayrıntı</summary>
                <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-2xs">{error.message || String(error)}</pre>
              </details>
            )}
          </div>
        </div>
      </div>
    );
  }
}

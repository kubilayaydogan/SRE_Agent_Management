import { Link } from "react-router";
import { Notice } from "@/components/ui/states";
import { useGrPolicies } from "./api";

/**
 * Engellemeyen (kapalı ya da yalnız izleyen) güvenlik policy'lerini görünür kılar. Kapalı bir policy sessizce
 * kapalı kalmasın: hangi kuralların şu anda koruma sağlamadığı Guardrails ve Overview sayfasında yazılır.
 * Mandatory policy'ler her koşulda uygulandığı için listeye girmez.
 */
export function PolicyModeNotice({ linkToPolicies = false, className }: { linkToPolicies?: boolean; className?: string }) {
  const { data } = useGrPolicies({});
  const open = (data?.items ?? []).filter((p) => !p.mandatory && p.status === "active");
  const off = open.filter((p) => p.mode === "disabled");
  const mon = open.filter((p) => p.mode === "monitor");
  if (!off.length && !mon.length) return null;
  const names = (ps: typeof open) =>
    ps
      .slice(0, 4)
      .map((p) => p.name)
      .join(", ") + (ps.length > 4 ? ` ve ${ps.length - 4} policy daha` : "");
  return (
    <Notice tone="warning" className={className}>
      {off.length > 0 && (
        <p>
          <span className="font-medium text-ink">{off.length} güvenlik policy'si kapalı:</span> {names(off)}. Bu kurallar değerlendirilmiyor; ilgili istekler engellenmez ve kayıt üretmez.
        </p>
      )}
      {mon.length > 0 && (
        <p>
          <span className="font-medium text-ink">{mon.length} policy yalnız izliyor (monitor):</span> {names(mon)}. Karar kaydedilir ama uygulanmaz.
        </p>
      )}
      {linkToPolicies && (
        <Link to="/guardrails?tab=policies" className="text-accent-text hover:underline">
          Guardrails › Policy'ler
        </Link>
      )}
    </Notice>
  );
}

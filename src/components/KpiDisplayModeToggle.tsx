import type { ReactNode } from "react";
import { Eye, Presentation } from "lucide-react";
import { useKpiDisplayMode } from "@/lib/kpi-display-mode-store";

/**
 * Wrapper reutilizável para ocultar elementos financeiros (cards, colunas, gráficos, valores)
 * quando o módulo de KPIs está em "Modo Apresentação".
 */
export function FinancialOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { isApresentacao } = useKpiDisplayMode();
  return <>{isApresentacao ? fallback : children}</>;
}

/**
 * Seletor global de Modo de Exibição para o cabeçalho do módulo de KPIs.
 */
export function KpiDisplayModeToggle() {
  const { mode, setMode } = useKpiDisplayMode();

  return (
    <div
      className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-1 shadow-xs"
      role="group"
      aria-label="Modo de exibição dos KPIs"
    >
      <button
        type="button"
        aria-pressed={mode === "valores"}
        onClick={() => setMode("valores")}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
          mode === "valores"
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Eye className="h-3.5 w-3.5 shrink-0" />
        <span>Visualização: Valores</span>
      </button>
      <button
        type="button"
        aria-pressed={mode === "apresentacao"}
        onClick={() => setMode("apresentacao")}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
          mode === "apresentacao"
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Presentation className="h-3.5 w-3.5 shrink-0" />
        <span>Modo Apresentação</span>
      </button>
    </div>
  );
}

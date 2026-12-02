import { useSyncExternalStore } from "react";

export type KpiDisplayMode = "valores" | "apresentacao";

type Listener = () => void;

let displayModeState: KpiDisplayMode = "valores";
const listeners = new Set<Listener>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): KpiDisplayMode {
  return displayModeState;
}

export function getKpiDisplayMode(): KpiDisplayMode {
  return displayModeState;
}

export function setKpiDisplayMode(next: KpiDisplayMode): void {
  if (displayModeState === next) return;
  displayModeState = next;
  emit();
}

/**
 * Estado compartilhado do Modo de Exibição para todas as abas do módulo de KPIs.
 * - 'valores' (padrão): exibe todas as métricas, incluindo valores monetários (R$).
 * - 'apresentacao': oculta dados financeiros sensíveis, mantendo indicadores operacionais.
 */
export function useKpiDisplayMode() {
  const mode = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    mode,
    setMode: setKpiDisplayMode,
    isValores: mode === "valores",
    isApresentacao: mode === "apresentacao",
  };
}

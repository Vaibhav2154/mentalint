import type { ProblemDefinition, ProblemId } from "../types/problem";
import type { HealthResponse } from "../types/simulation";

export type ThemeMode = "light" | "dark";
export type ConnectionStatus =
  | "disconnected"
  | "connecting"
  | "observing"
  | "synthesizing"
  | "heuristic";

interface WorkspaceHeaderProps {
  problems: ProblemDefinition[];
  activeProblem: ProblemDefinition;
  onSelectProblem: (id: ProblemId) => void;
  health: HealthResponse | null;
  healthError: boolean;
  connectionStatus: ConnectionStatus;
  isSynthesizing: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onManualDebug: () => void;
}

export function WorkspaceHeader({
  problems,
  activeProblem,
  onSelectProblem,
  health,
  healthError,
  connectionStatus,
  isSynthesizing,
  theme,
  onToggleTheme,
  onManualDebug,
}: WorkspaceHeaderProps) {
  const statusPill = (() => {
    if (isSynthesizing || connectionStatus === "synthesizing") {
      return { cls: "chip chip-green", dot: "pulse-dot", label: "Synthesizing..." };
    }
    if (healthError) {
      return { cls: "chip chip-coral", dot: "pulse-dot coral", label: "API Offline" };
    }
    if (connectionStatus === "observing") {
      return { cls: "chip chip-green", dot: "pulse-dot", label: "Live Observing" };
    }
    if (health) {
      return { cls: "chip chip-green", dot: "pulse-dot", label: "Heuristic Ready" };
    }
    return { cls: "chip", dot: "pulse-dot amber", label: "Connecting..." };
  })();

  return (
    <header className="ws-header">
      <div className="ws-header-left">
        <div className="ws-brand">
          <div className="ws-brand-icon" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <path
                d="M3 13.5H7.5L10 6.5L14 17.5L16.5 10.5H21"
                stroke="var(--green)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="10" cy="6.5" r="2.2" fill="var(--text)" />
              <circle cx="14" cy="17.5" r="2.2" fill="var(--green)" />
            </svg>
          </div>
          <div>
            <div className="ws-brand-name">Mentalint</div>
            <div className="ws-brand-sub">Misconception Debugger</div>
          </div>
        </div>

        <label className="ws-select-wrap" aria-label="Select problem">
          <span className="ws-domain-dot" aria-hidden="true" />
          <select
            className="ws-select"
            value={activeProblem.id}
            onChange={(e) => onSelectProblem(e.target.value as ProblemId)}
          >
            {problems.map((p) => (
              <option key={p.id} value={p.id}>
                {p.domain} · {p.title}
              </option>
            ))}
          </select>
        </label>

        <span className="chip chip-green">
          {activeProblem.mode === "canvas" ? "Canvas" : "Code"}
        </span>
      </div>

      <div className="ws-header-right">
        <span
          className={statusPill.cls}
          title={
            health
              ? `Store: ${health.telemetry_store} | Synth: ${health.synth_model}`
              : "Checking backend /api/health"
          }
        >
          <span className={statusPill.dot} aria-hidden="true" />
          {statusPill.label}
        </span>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleTheme}
          title={theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
          aria-label={theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
        >
          {theme === "light" ? (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onManualDebug}
          disabled={isSynthesizing}
        >
          {isSynthesizing ? (
            <>
              <span className="spinner-inline" aria-hidden="true" />
              Synthesizing...
            </>
          ) : (
            <>✦ Debug Misconception Now</>
          )}
        </button>
      </div>
    </header>
  );
}

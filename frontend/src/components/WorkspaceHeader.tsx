import type { LiveConnectionStatus, MicMode } from "../hooks/useGeminiLive";
import type { ProblemDefinition, WorkspaceMode } from "../types/problem";
import type { HealthResponse } from "../types/simulation";

export type ThemeMode = "light" | "dark";

interface WorkspaceHeaderProps {
  activeProblem: ProblemDefinition;
  totalProblems: number;
  workspaceMode: WorkspaceMode;
  onToggleWorkspaceMode: (mode: WorkspaceMode) => void;
  onOpenProblemBrowser: () => void;
  health: HealthResponse | null;
  healthError: boolean;
  liveStatus: LiveConnectionStatus;
  micMode: MicMode;
  useMicOnStart: boolean;
  speakerMuted: boolean;
  isSynthesizing: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onStartLive: () => void;
  onStopLive: () => void;
  onToggleMic: () => void;
  onToggleSpeakerMute: () => void;
  onManualDebug: () => void;
}

export function WorkspaceHeader({
  activeProblem,
  totalProblems,
  workspaceMode,
  onToggleWorkspaceMode,
  onOpenProblemBrowser,
  health,
  healthError,
  liveStatus,
  micMode,
  useMicOnStart,
  speakerMuted,
  isSynthesizing,
  theme,
  onToggleTheme,
  onStartLive,
  onStopLive,
  onToggleMic,
  onToggleSpeakerMute,
  onManualDebug,
}: WorkspaceHeaderProps) {
  const isLiveActive = liveStatus === "observing" || liveStatus === "connecting";

  const statusPill = (() => {
    if (isSynthesizing) {
      return { cls: "chip chip-green", dot: "pulse-dot", label: "Synthesizing..." };
    }
    if (healthError) {
      return { cls: "chip chip-coral", dot: "pulse-dot coral", label: "API Offline" };
    }
    if (liveStatus === "connecting") {
      return { cls: "chip chip-amber", dot: "pulse-dot amber", label: "Connecting Live..." };
    }
    if (liveStatus === "observing") {
      if (micMode === "active") {
        return { cls: "chip chip-green", dot: "pulse-dot", label: "Live · Voice + Vision" };
      }
      return { cls: "chip chip-teal", dot: "pulse-dot", label: "Live · Vision Only" };
    }
    if (health) {
      return { cls: "chip chip-green", dot: "pulse-dot", label: "Heuristic Ready" };
    }
    return { cls: "chip", dot: "pulse-dot amber", label: "Connecting..." };
  })();

  const micButtonMeta = (() => {
    if (!isLiveActive) {
      return useMicOnStart
        ? {
            cls: "btn btn-mic-on",
            label: "Mic: On",
            title: "Microphone will be requested when starting Live Session. Click to run without mic.",
            active: true,
          }
        : {
            cls: "btn",
            label: "No Mic",
            title: "Live Session will run Vision-Only without requesting mic access. Click to enable mic.",
            active: false,
          };
    }
    if (micMode === "requesting") {
      return {
        cls: "btn",
        label: "Mic...",
        title: "Waiting for browser microphone permission",
        active: false,
      };
    }
    if (micMode === "active") {
      return {
        cls: "btn btn-mic-on",
        label: "Mic Live",
        title: "Microphone streaming 16kHz PCM audio. Click to mute.",
        active: true,
      };
    }
    if (micMode === "muted") {
      return {
        cls: "btn",
        label: "Mic Muted",
        title: "Microphone muted. Click to unmute.",
        active: false,
      };
    }
    return {
      cls: "btn",
      label: micMode === "denied" ? "Mic Denied" : "Enable Mic",
      title: "Running Vision-Only without microphone. Click to grant mic access.",
      active: false,
    };
  })();

  const problemLabel =
    activeProblem.leetcode_number != null
      ? `#${activeProblem.leetcode_number} · ${activeProblem.title}`
      : `${activeProblem.domain} · ${activeProblem.title}`;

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

        <button
          type="button"
          className="ws-picker-trigger"
          onClick={onOpenProblemBrowser}
          title={`Browse all ${totalProblems} problems & DSA Sheet (⌘K / Ctrl+K)`}
        >
          <span className="ws-domain-dot" aria-hidden="true" />
          <span className="ws-picker-text">{problemLabel}</span>
          {activeProblem.pattern && (
            <span className="ws-picker-pattern">{activeProblem.pattern}</span>
          )}
          <kbd className="ws-kbd">⌘K</kbd>
        </button>

        <div className="ws-mode-switch" role="group" aria-label="Workspace mode">
          <button
            type="button"
            className={workspaceMode === "canvas" ? "ws-mode-btn active" : "ws-mode-btn"}
            onClick={() => onToggleWorkspaceMode("canvas")}
            title="Sketch diagrams or dry-run algorithms on canvas"
          >
            Canvas
          </button>
          <button
            type="button"
            className={workspaceMode === "code" ? "ws-mode-btn active" : "ws-mode-btn"}
            onClick={() => onToggleWorkspaceMode("code")}
            title="Write and debug code"
          >
            Code
          </button>
        </div>
      </div>

      <div className="ws-header-right">
        <span
          className={statusPill.cls}
          title={
            health
              ? `Store: ${health.telemetry_store} | Live: ${health.live_model} | Synth: ${health.synth_model}`
              : "Checking backend /api/health"
          }
        >
          <span className={statusPill.dot} aria-hidden="true" />
          {statusPill.label}
        </span>

        <button
          type="button"
          className={micButtonMeta.cls}
          onClick={onToggleMic}
          title={micButtonMeta.title}
          aria-pressed={micButtonMeta.active}
        >
          {micButtonMeta.active ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="2" y1="2" x2="22" y2="22" />
              <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
              <path d="M5 10v2a7 7 0 0 0 12 5" />
              <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
            </svg>
          )}
          <span>{micButtonMeta.label}</span>
        </button>

        {isLiveActive ? (
          <>
            <button
              type="button"
              className="btn btn-icon"
              onClick={onToggleSpeakerMute}
              title={speakerMuted ? "Unmute Coach Voice" : "Mute Coach Voice"}
              aria-label={speakerMuted ? "Unmute Coach Voice" : "Mute Coach Voice"}
            >
              {speakerMuted ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--green)" strokeWidth="2">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
            </button>
            <button type="button" className="btn btn-danger-ghost" onClick={onStopLive}>
              ■ Stop Live
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn"
            onClick={onStartLive}
            disabled={healthError}
            title={
              useMicOnStart
                ? "Start Gemini Live session with microphone + workspace snapshots"
                : "Start Gemini Live session in Vision-Only mode (no microphone requested)"
            }
          >
            ▶ Start Live
          </button>
        )}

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
            <>✦ Debug Now</>
          )}
        </button>
      </div>
    </header>
  );
}

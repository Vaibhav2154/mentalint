import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import { CodeWorkspace } from "./components/CodeWorkspace";
import { FrictionTimeline } from "./components/FrictionTimeline";
import { ProblemBrowserModal } from "./components/ProblemBrowserModal";
import { ReasoningDrawer } from "./components/ReasoningDrawer";
import { SimSandbox } from "./components/SimSandbox";
import {
  TelemetryCanvas,
  type WorkspaceSnapshotHandle,
} from "./components/TelemetryCanvas";
import {
  WorkspaceHeader,
  type ThemeMode,
} from "./components/WorkspaceHeader";
import { PROBLEMS } from "./data/problems";
import { useGeminiLive, type LiveToolResult } from "./hooks/useGeminiLive";
import { useTelemetryBuffer } from "./hooks/useTelemetryBuffer";
import { fetchHealth, fetchProblems, generateSimulation } from "./services/api";
import { TriggerCooldownManager } from "./services/frictionDetector";
import type {
  CodeLanguage,
  ProblemDefinition,
  WorkspaceMode,
} from "./types/problem";
import type {
  HealthResponse,
  SimulationGenerateResponse,
  TriggerSource,
} from "./types/simulation";
import type { TelemetryEvent, TelemetryEventType, TelemetryPayload } from "./types/telemetry";

type RightTab = "simulation" | "reasoning";

const THEME_STORAGE_KEY = "mentalint-theme";
const PROGRESS_STORAGE_KEY = "mentalint-problem-progress";

function loadInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Ignore storage access errors
  }
  return "light";
}

function loadInitialProgress(): Record<string, "practiced" | "mastered"> {
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as Record<string, "practiced" | "mastered">;
    }
  } catch {
    // Ignore parse/storage errors
  }
  return {};
}

function defaultLanguageForProblem(problem: ProblemDefinition): CodeLanguage {
  if (problem.id === "cs-c-pointer-swap") return "c";
  if (problem.starter_code_by_lang) {
    if (problem.starter_code_by_lang.python) return "python";
    if (problem.starter_code_by_lang.c) return "c";
    if (problem.starter_code_by_lang.cpp) return "cpp";
    if (problem.starter_code_by_lang.javascript) return "javascript";
  }
  return "python";
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [catalog, setCatalog] = useState<ProblemDefinition[]>(PROBLEMS);
  const [activeProblem, setActiveProblem] = useState<ProblemDefinition>(PROBLEMS[0]);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(PROBLEMS[0].mode);
  const [codeLanguage, setCodeLanguage] = useState<CodeLanguage>(() =>
    defaultLanguageForProblem(PROBLEMS[0])
  );
  const [isBrowserOpen, setIsBrowserOpen] = useState<boolean>(false);
  const [solvedMap, setSolvedMap] = useState<Record<string, "practiced" | "mastered">>(
    loadInitialProgress
  );

  const [showDemoHint, setShowDemoHint] = useState<boolean>(false);
  const [rightTab, setRightTab] = useState<RightTab>("simulation");

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<boolean>(false);

  const [simulation, setSimulation] = useState<SimulationGenerateResponse | null>(null);
  const [lastTriggerSource, setLastTriggerSource] = useState<TriggerSource | null>(null);
  const [lastLiveToolArgs, setLastLiveToolArgs] = useState<Record<string, unknown> | null>(null);
  const [lastTranscriptForSim, setLastTranscriptForSim] = useState<string>("");
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [synthError, setSynthError] = useState<string | null>(null);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState<number>(0);

  const workspaceRef = useRef<WorkspaceSnapshotHandle | null>(null);
  const cooldownRef = useRef<TriggerCooldownManager>(new TriggerCooldownManager());
  const isSynthesizingRef = useRef<boolean>(false);
  const activeProblemRef = useRef<ProblemDefinition>(activeProblem);
  const codeLanguageRef = useRef<CodeLanguage>(codeLanguage);
  const recoveredSimCountRef = useRef<number>(0);
  const triggerSynthesisRef = useRef<
    | ((
        source: TriggerSource,
        options?: {
          recentOverride?: TelemetryEvent[];
          liveToolArgs?: Record<string, unknown>;
          transcriptExcerpt?: string;
        }
      ) => Promise<SimulationGenerateResponse | null>)
    | null
  >(null);
  const pushLiveSnapshotRef = useRef<(b64: string) => void>(() => {});

  useEffect(() => {
    activeProblemRef.current = activeProblem;
  }, [activeProblem]);

  useEffect(() => {
    codeLanguageRef.current = codeLanguage;
  }, [codeLanguage]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(solvedMap));
    } catch {
      // Ignore storage access errors
    }
  }, [solvedMap]);

  // Global Cmd+K / Ctrl+K shortcut to open DSA Sheet Problem Browser
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsBrowserOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Load backend health + full 150+ problem catalog on mount
  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((res) => {
        if (!active) return;
        setHealth(res);
        setHealthError(false);
      })
      .catch(() => {
        if (!active) return;
        setHealthError(true);
      });

    fetchProblems({ limit: 500 })
      .then((res) => {
        if (!active || res.items.length === 0) return;
        setCatalog(res.items);
        const refreshed = res.items.find((p) => p.id === activeProblemRef.current.id);
        if (refreshed) {
          setActiveProblem(refreshed);
        }
      })
      .catch(() => {
        // Offline fallback: keep bundled core PROBLEMS
      });

    return () => {
      active = false;
    };
  }, []);

  // Live cooldown countdown ticker
  useEffect(() => {
    const id = window.setInterval(() => {
      const remMs = cooldownRef.current.getRemainingMs();
      setCooldownRemainingSec(remMs > 0 ? Math.ceil(remMs / 1000) : 0);
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  const handleHeuristicThreshold = useCallback((_score: number, latestEvents: TelemetryEvent[]) => {
    if (isSynthesizingRef.current) return;
    if (!cooldownRef.current.canAutoTrigger()) return;
    void triggerSynthesisRef.current?.("heuristic", { recentOverride: latestEvents });
  }, []);

  const telemetry = useTelemetryBuffer(handleHeuristicThreshold);

  const handleWorkspaceEvent = useCallback(
    (
      eventType: TelemetryEventType,
      payload: TelemetryPayload,
      options?: { immediateFlush?: boolean }
    ) => {
      telemetry.recordEvent(eventType, payload, options);
      if (eventType === "stroke_erase" || eventType === "code_delete") {
        const snapAfter = (payload as Record<string, unknown>).snapshot_after_b64;
        if (typeof snapAfter === "string" && snapAfter.length > 0) {
          pushLiveSnapshotRef.current(snapAfter);
        }
      }
    },
    [telemetry]
  );

  const handleLiveToolCall = useCallback(
    async (args: Record<string, unknown>, transcript: string): Promise<LiveToolResult> => {
      if (isSynthesizingRef.current || !cooldownRef.current.canAutoTrigger()) {
        return { status: "already_synthesizing" };
      }

      const result = await triggerSynthesisRef.current?.("live_tool_call", {
        liveToolArgs: args,
        transcriptExcerpt: transcript,
      });

      if (!result) {
        return {
          status: "error",
          message: "Simulation synthesis failed; invite the student to retry.",
        };
      }

      return {
        status: "rendered",
        diagnosed_misconception: result.diagnosed_misconception,
        coaching_focus:
          "Ask the student in 1-2 brief Socratic sentences to adjust the interactive controls on the right pane and compare the live readouts to their assumption.",
      };
    },
    []
  );

  const captureCurrentSnapshot = useCallback(
    () => workspaceRef.current?.captureSnapshotB64() ?? null,
    []
  );

  const live = useGeminiLive({
    problem: activeProblem,
    sessionId: telemetry.sessionId,
    captureSnapshotB64: captureCurrentSnapshot,
    onEmitEvent: telemetry.recordEvent,
    onLiveToolCall: handleLiveToolCall,
  });

  useEffect(() => {
    pushLiveSnapshotRef.current = live.pushImmediateSnapshot;
  }, [live.pushImmediateSnapshot]);

  const triggerSynthesis = useCallback(
    async (
      source: TriggerSource,
      options?: {
        recentOverride?: TelemetryEvent[];
        liveToolArgs?: Record<string, unknown>;
        transcriptExcerpt?: string;
      }
    ): Promise<SimulationGenerateResponse | null> => {
      if (isSynthesizingRef.current) return null;
      isSynthesizingRef.current = true;
      setIsSynthesizing(true);
      setSynthError(null);
      setLastTriggerSource(source);
      setLastLiveToolArgs(options?.liveToolArgs ?? null);
      const effectiveTranscript = options?.transcriptExcerpt ?? live.transcriptExcerpt;
      setLastTranscriptForSim(effectiveTranscript);
      setRightTab("simulation");
      cooldownRef.current.recordTrigger();
      setCooldownRemainingSec(Math.ceil(cooldownRef.current.getRemainingMs() / 1000));

      const currentProblem = activeProblemRef.current;

      try {
        await telemetry.flushNow();

        const recentEvents = options?.recentOverride ?? telemetry.getRecentEvents(30);
        const liveSnap = workspaceRef.current?.captureSnapshotB64() ?? undefined;
        const snapshotBefore = telemetry.latestSnapshotBefore ?? liveSnap;
        const snapshotAfter = telemetry.latestSnapshotAfter ?? liveSnap;

        const resp = await generateSimulation({
          session_id: telemetry.sessionId,
          problem_id: currentProblem.id,
          trigger_source: source,
          language: codeLanguageRef.current,
          problem_context: {
            title: currentProblem.title,
            prompt: currentProblem.prompt,
            pattern: currentProblem.pattern ?? undefined,
            difficulty: currentProblem.difficulty ?? undefined,
            target_misconception: currentProblem.target_misconception,
          },
          live_tool_args: options?.liveToolArgs,
          transcript_excerpt: effectiveTranscript || undefined,
          snapshot_before_b64: snapshotBefore,
          snapshot_after_b64: snapshotAfter,
          recent_events: recentEvents.slice(-25),
        });

        setSimulation(resp);
        setSolvedMap((prev) =>
          prev[currentProblem.id] ? prev : { ...prev, [currentProblem.id]: "practiced" }
        );
        telemetry.recordEvent(
          "sim_triggered",
          {
            simulation_id: resp.simulation_id,
            trigger_source: source,
            friction_score: telemetry.frictionScore,
          },
          { immediateFlush: true }
        );
        return resp;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to synthesize counter-example simulation.";
        setSynthError(message);
        return null;
      } finally {
        isSynthesizingRef.current = false;
        setIsSynthesizing(false);
      }
    },
    [live.transcriptExcerpt, telemetry]
  );

  useEffect(() => {
    triggerSynthesisRef.current = triggerSynthesis;
  }, [triggerSynthesis]);

  const handleIframeRuntimeError = useCallback((_simId: string, errMsg: string) => {
    if (recoveredSimCountRef.current >= 1 || isSynthesizingRef.current) return;
    recoveredSimCountRef.current += 1;
    setSynthError(`Recovered from simulation runtime error (${errMsg}) — regenerating safely...`);
    void triggerSynthesisRef.current?.("manual");
  }, []);

  const handleSelectProblem = (nextProblem: ProblemDefinition) => {
    if (nextProblem.id === activeProblem.id) return;
    live.stopSession();
    live.clearTranscripts();
    setActiveProblem(nextProblem);
    setWorkspaceMode(nextProblem.mode);
    setCodeLanguage(defaultLanguageForProblem(nextProblem));
    setShowDemoHint(false);
    setSimulation(null);
    setLastTriggerSource(null);
    setLastLiveToolArgs(null);
    setLastTranscriptForSim("");
    setSynthError(null);
    setRightTab("simulation");
    cooldownRef.current.reset();
    recoveredSimCountRef.current = 0;
    setCooldownRemainingSec(0);
    telemetry.resetSession();
  };

  const handleToggleSolved = (id: string) => {
    setSolvedMap((prev) => {
      if (prev[id]) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: "practiced" };
    });
  };

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  return (
    <div className="app-shell">
      <WorkspaceHeader
        activeProblem={activeProblem}
        totalProblems={catalog.length}
        workspaceMode={workspaceMode}
        onToggleWorkspaceMode={setWorkspaceMode}
        onOpenProblemBrowser={() => setIsBrowserOpen(true)}
        health={health}
        healthError={healthError}
        liveStatus={live.status}
        micMode={live.micMode}
        useMicOnStart={live.useMicOnStart}
        speakerMuted={live.speakerMuted}
        isSynthesizing={isSynthesizing}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onStartLive={() => void live.startSession()}
        onStopLive={live.stopSession}
        onToggleMic={() => void live.toggleMic()}
        onToggleSpeakerMute={live.toggleSpeakerMute}
        onManualDebug={() => {
          recoveredSimCountRef.current = 0;
          void triggerSynthesis("manual");
        }}
      />

      {live.liveNotice && (
        <div className="live-notice-bar" role="status">
          <span>{live.liveNotice}</span>
          <button
            type="button"
            className="live-notice-dismiss"
            onClick={live.dismissNotice}
            aria-label="Dismiss notice"
          >
            ✕
          </button>
        </div>
      )}

      <main className="ws-main">
        {/* Left Pane: Process Capture Workspace + Friction Timeline */}
        <section className="ws-pane" aria-label="Process Capture Workspace">
          <div className="prompt-bar">
            <div className="prompt-bar-top">
              <div>
                <div className="prompt-label">
                  {activeProblem.domain}
                  {activeProblem.pattern ? ` · ${activeProblem.pattern}` : ""}
                  {activeProblem.leetcode_number != null ? ` · #${activeProblem.leetcode_number}` : ""}
                  {activeProblem.difficulty ? ` · ${activeProblem.difficulty}` : ""}
                </div>
                <p className="prompt-text">{activeProblem.prompt}</p>
              </div>
              <div className="prompt-actions">
                {activeProblem.external_url && (
                  <a
                    href={activeProblem.external_url}
                    target="_blank"
                    rel="noreferrer"
                    className="chip hint-toggle-btn"
                    title="Open problem statement on LeetCode"
                  >
                    LeetCode ↗
                  </a>
                )}
                <button
                  type="button"
                  className="chip hint-toggle-btn"
                  onClick={() => setShowDemoHint((v) => !v)}
                  aria-expanded={showDemoHint}
                >
                  💡 {showDemoHint ? "Hide Hint" : "Hint"}
                </button>
              </div>
            </div>
            {showDemoHint && <div className="hint-banner">{activeProblem.demo_hint}</div>}
          </div>

          {workspaceMode === "canvas" ? (
            <TelemetryCanvas
              ref={workspaceRef}
              problem={activeProblem}
              theme={theme}
              onEmitEvent={handleWorkspaceEvent}
            />
          ) : (
            <CodeWorkspace
              ref={workspaceRef}
              problem={activeProblem}
              language={codeLanguage}
              onChangeLanguage={setCodeLanguage}
              theme={theme}
              onEmitEvent={handleWorkspaceEvent}
            />
          )}

          <FrictionTimeline
            events={telemetry.events}
            sessionStartMs={telemetry.sessionStartMs}
            frictionScore={telemetry.frictionScore}
            frictionReasons={telemetry.frictionReasons}
            cooldownRemainingSec={cooldownRemainingSec}
          />
        </section>

        {/* Right Pane: Counter-Example Simulation + Reasoning Drawer */}
        <section className="ws-pane" aria-label="Counter-Example and Reasoning Inspector">
          <div className="tab-bar" role="tablist">
            <div className="tabs">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "simulation"}
                className={rightTab === "simulation" ? "tab-btn active" : "tab-btn"}
                onClick={() => setRightTab("simulation")}
              >
                ⚗️ Counter-Example Simulation
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "reasoning"}
                className={rightTab === "reasoning" ? "tab-btn active" : "tab-btn"}
                onClick={() => setRightTab("reasoning")}
              >
                🔍 Inspect Code &amp; Reasoning
              </button>
            </div>

            <div className="tab-badges">
              {lastTriggerSource && <span className="chip chip-teal">{lastTriggerSource}</span>}
              {simulation &&
                (simulation.fallback_used ? (
                  <span className="chip chip-amber">Fallback</span>
                ) : (
                  <span className="chip chip-green">✓ CSP Validated</span>
                ))}
            </div>
          </div>

          <div className="right-body">
            {rightTab === "simulation" ? (
              <SimSandbox
                problem={activeProblem}
                simulation={simulation}
                isSynthesizing={isSynthesizing}
                errorMessage={synthError}
                tutorCaption={live.tutorCaption}
                isTutorSpeaking={live.isTutorSpeaking}
                isLiveConnected={live.status === "observing"}
                onRequestDebug={() => {
                  recoveredSimCountRef.current = 0;
                  void triggerSynthesis("manual");
                }}
                onRuntimeError={handleIframeRuntimeError}
              />
            ) : (
              <ReasoningDrawer
                simulation={simulation}
                triggerSource={lastTriggerSource}
                liveToolArgs={lastLiveToolArgs}
                transcriptExcerpt={lastTranscriptForSim || live.transcriptExcerpt}
                snapshotBeforeB64={telemetry.latestSnapshotBefore}
                snapshotAfterB64={telemetry.latestSnapshotAfter}
              />
            )}
          </div>
        </section>
      </main>

      <ProblemBrowserModal
        isOpen={isBrowserOpen}
        onClose={() => setIsBrowserOpen(false)}
        problems={catalog}
        activeProblemId={activeProblem.id}
        solvedMap={solvedMap}
        onToggleSolved={handleToggleSolved}
        onSelectProblem={handleSelectProblem}
      />
    </div>
  );
}

export default App;

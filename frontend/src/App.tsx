import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import { CodeWorkspace } from "./components/CodeWorkspace";
import { FrictionTimeline } from "./components/FrictionTimeline";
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
import { PROBLEMS, getProblemById } from "./data/problems";
import { useTelemetryBuffer } from "./hooks/useTelemetryBuffer";
import { fetchHealth, generateSimulation } from "./services/api";
import { TriggerCooldownManager } from "./services/frictionDetector";
import type { ProblemId } from "./types/problem";
import type {
  HealthResponse,
  SimulationGenerateResponse,
  TriggerSource,
} from "./types/simulation";
import type { TelemetryEvent } from "./types/telemetry";

type RightTab = "simulation" | "reasoning";

const THEME_STORAGE_KEY = "mentalint-theme";

function loadInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Ignore storage access errors
  }
  return "light";
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [problemId, setProblemId] = useState<ProblemId>("physics-freefall");
  const [showDemoHint, setShowDemoHint] = useState<boolean>(false);
  const [rightTab, setRightTab] = useState<RightTab>("simulation");

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<boolean>(false);

  const [simulation, setSimulation] = useState<SimulationGenerateResponse | null>(null);
  const [lastTriggerSource, setLastTriggerSource] = useState<TriggerSource | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [synthError, setSynthError] = useState<string | null>(null);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState<number>(0);

  const workspaceRef = useRef<WorkspaceSnapshotHandle | null>(null);
  const cooldownRef = useRef<TriggerCooldownManager>(new TriggerCooldownManager());
  const isSynthesizingRef = useRef<boolean>(false);
  const activeProblemIdRef = useRef<ProblemId>(problemId);
  const triggerSynthesisRef = useRef<
    ((source: TriggerSource, recentOverride?: TelemetryEvent[]) => Promise<void>) | null
  >(null);

  const activeProblem = getProblemById(problemId);

  useEffect(() => {
    activeProblemIdRef.current = problemId;
  }, [problemId]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  // Check backend /api/health on mount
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
    void triggerSynthesisRef.current?.("heuristic", latestEvents);
  }, []);

  const telemetry = useTelemetryBuffer(handleHeuristicThreshold);

  const triggerSynthesis = useCallback(
    async (source: TriggerSource, recentOverride?: TelemetryEvent[]) => {
      if (isSynthesizingRef.current) return;
      isSynthesizingRef.current = true;
      setIsSynthesizing(true);
      setSynthError(null);
      setLastTriggerSource(source);
      setRightTab("simulation");
      cooldownRef.current.recordTrigger();
      setCooldownRemainingSec(Math.ceil(cooldownRef.current.getRemainingMs() / 1000));

      try {
        await telemetry.flushNow();

        const recentEvents = recentOverride ?? telemetry.getRecentEvents(30);
        const liveSnap = workspaceRef.current?.captureSnapshotB64() ?? undefined;
        const snapshotBefore = telemetry.latestSnapshotBefore ?? liveSnap;
        const snapshotAfter = telemetry.latestSnapshotAfter ?? liveSnap;

        const resp = await generateSimulation({
          session_id: telemetry.sessionId,
          problem_id: activeProblemIdRef.current,
          trigger_source: source,
          snapshot_before_b64: snapshotBefore,
          snapshot_after_b64: snapshotAfter,
          recent_events: recentEvents.slice(-25),
        });

        setSimulation(resp);
        telemetry.recordEvent(
          "sim_triggered",
          {
            simulation_id: resp.simulation_id,
            trigger_source: source,
            friction_score: telemetry.frictionScore,
          },
          { immediateFlush: true }
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to synthesize counter-example simulation.";
        setSynthError(message);
      } finally {
        isSynthesizingRef.current = false;
        setIsSynthesizing(false);
      }
    },
    [telemetry]
  );

  useEffect(() => {
    triggerSynthesisRef.current = triggerSynthesis;
  }, [triggerSynthesis]);

  const handleSelectProblem = (nextId: ProblemId) => {
    if (nextId === problemId) return;
    setProblemId(nextId);
    setShowDemoHint(false);
    setSimulation(null);
    setLastTriggerSource(null);
    setSynthError(null);
    setRightTab("simulation");
    cooldownRef.current.reset();
    setCooldownRemainingSec(0);
    telemetry.resetSession();
  };

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  return (
    <div className="app-shell">
      <WorkspaceHeader
        problems={PROBLEMS}
        activeProblem={activeProblem}
        onSelectProblem={handleSelectProblem}
        health={health}
        healthError={healthError}
        connectionStatus={isSynthesizing ? "synthesizing" : "heuristic"}
        isSynthesizing={isSynthesizing}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onManualDebug={() => void triggerSynthesis("manual")}
      />

      <main className="ws-main">
        {/* Left Pane: Process Capture Workspace + Friction Timeline */}
        <section className="ws-pane" aria-label="Process Capture Workspace">
          <div className="prompt-bar">
            <div className="prompt-bar-top">
              <div>
                <div className="prompt-label">
                  {activeProblem.domain} · {activeProblem.title}
                </div>
                <p className="prompt-text">{activeProblem.prompt}</p>
              </div>
              <button
                type="button"
                className="chip hint-toggle-btn"
                onClick={() => setShowDemoHint((v) => !v)}
                aria-expanded={showDemoHint}
              >
                💡 {showDemoHint ? "Hide Hint" : "Demo Hint"}
              </button>
            </div>
            {showDemoHint && <div className="hint-banner">{activeProblem.demo_hint}</div>}
          </div>

          {activeProblem.mode === "canvas" ? (
            <TelemetryCanvas
              ref={workspaceRef}
              problem={activeProblem}
              theme={theme}
              onEmitEvent={telemetry.recordEvent}
            />
          ) : (
            <CodeWorkspace
              ref={workspaceRef}
              problem={activeProblem}
              theme={theme}
              onEmitEvent={telemetry.recordEvent}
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
                onRequestDebug={() => void triggerSynthesis("manual")}
              />
            ) : (
              <ReasoningDrawer
                simulation={simulation}
                triggerSource={lastTriggerSource}
                snapshotBeforeB64={telemetry.latestSnapshotBefore}
                snapshotAfterB64={telemetry.latestSnapshotAfter}
              />
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;

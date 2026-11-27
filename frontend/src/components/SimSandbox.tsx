import { useEffect, useRef, useState } from "react";
import type { ProblemDefinition } from "../types/problem";
import type { SimulationGenerateResponse } from "../types/simulation";

interface SimSandboxProps {
  problem: ProblemDefinition;
  simulation: SimulationGenerateResponse | null;
  isSynthesizing: boolean;
  errorMessage: string | null;
  tutorCaption: string | null;
  isTutorSpeaking: boolean;
  isLiveConnected: boolean;
  onRequestDebug: () => void;
  onRuntimeError: (simId: string, errorMessage: string) => void;
}

const LOADING_STAGES = [
  "Analyzing rolling cognitive friction telemetry...",
  "Diagnosing erased intuition & mental model...",
  "Synthesizing self-contained interactive counter-example...",
  "Validating CSP isolation & zero external dependencies...",
];

function SynthesisLoader() {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, []);

  const stageIdx = Math.min(LOADING_STAGES.length - 1, Math.floor(elapsedSec / 4));

  return (
    <div className="sim-state-wrap">
      <div className="sim-loader-card">
        <div className="sim-loader-ring" aria-hidden="true" />
        <h3>Synthesizing Counter-Example Simulation</h3>
        <p className="sim-loader-stage">{LOADING_STAGES[stageIdx]}</p>
        <div className="sim-stage-dots" aria-hidden="true">
          {LOADING_STAGES.map((_, idx) => (
            <span key={idx} className={idx <= stageIdx ? "stage-dot active" : "stage-dot"} />
          ))}
        </div>
        <span className="sim-loader-meta">
          Gemini 4 Hydrogen (thinking: HIGH) · {elapsedSec}s elapsed
        </span>
      </div>
    </div>
  );
}

export function SimSandbox({
  problem,
  simulation,
  isSynthesizing,
  errorMessage,
  tutorCaption,
  isTutorSpeaking,
  isLiveConnected,
  onRequestDebug,
  onRuntimeError,
}: SimSandboxProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const reportedErrorSimIdsRef = useRef<Set<string>>(new Set());
  const onRuntimeErrorRef = useRef(onRuntimeError);
  const [runtimeErrorState, setRuntimeErrorState] = useState<{
    simId: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    onRuntimeErrorRef.current = onRuntimeError;
  }, [onRuntimeError]);

  const currentSimId = simulation?.simulation_id ?? null;

  // Listen for MENTALINT_SIM_ERROR postMessage from the sandboxed iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const data = event.data as { type?: string; message?: string } | null;
      if (data && data.type === "MENTALINT_SIM_ERROR" && currentSimId) {
        const errMsg = data.message || "Uncaught runtime exception inside simulation iframe.";
        setRuntimeErrorState({ simId: currentSimId, message: errMsg });
        if (!reportedErrorSimIdsRef.current.has(currentSimId)) {
          reportedErrorSimIdsRef.current.add(currentSimId);
          onRuntimeErrorRef.current(currentSimId, errMsg);
        }
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [currentSimId]);

  if (isSynthesizing) {
    return <SynthesisLoader />;
  }

  if (!simulation) {
    return (
      <div className="sim-state-wrap">
        <div className="sim-empty-card">
          <div className="sim-empty-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--green)" strokeWidth="2">
              <path d="M9 3h6M10 3v6.5L5.2 18.4A2 2 0 0 0 7 21h10a2 2 0 0 0 1.8-2.6L14 9.5V3" />
              <path d="M8.5 14h7" />
            </svg>
          </div>
          <h3>Counter-Example Sandbox Ready</h3>
          <p>
            Work through <strong>{problem.title}</strong> on the left. Mentalint observes hesitation pauses (&gt;3s) and erasures—optionally paired with Gemini Live voice or vision-only—and generates a tailored interactive experiment here.
          </p>
          {errorMessage && (
            <div className="sim-error-inline" role="alert">
              {errorMessage}
            </div>
          )}
          <div className="sim-empty-hint">
            <span className="sim-hint-label">Try it now</span>
            <span>{problem.demo_hint}</span>
          </div>
          <button type="button" className="btn btn-primary" onClick={onRequestDebug}>
            ✦ Synthesize Counter-Example Now
          </button>
        </div>
      </div>
    );
  }

  const iframeRuntimeError =
    runtimeErrorState?.simId === simulation.simulation_id ? runtimeErrorState.message : null;

  return (
    <div className="sim-live-wrap">
      {iframeRuntimeError && (
        <div className="sim-recovery-banner" role="alert">
          <div>
            <strong>Simulation runtime error detected:</strong> {iframeRuntimeError}
          </div>
          <button type="button" className="btn" onClick={onRequestDebug}>
            ↺ Regenerate
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="sim-recovery-banner" role="alert">
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="sim-iframe-frame">
        <iframe
          ref={iframeRef}
          key={simulation.simulation_id}
          className="sim-iframe"
          sandbox="allow-scripts"
          srcDoc={simulation.simulation_html}
          title={`Counter-Example Simulation — ${problem.title}`}
        />
      </div>

      <div className="sim-coach-strip">
        <div
          className={isTutorSpeaking ? "sim-coach-wave speaking" : "sim-coach-wave"}
          aria-hidden="true"
        >
          <span style={{ height: "8px" }} />
          <span style={{ height: "16px" }} />
          <span style={{ height: "11px" }} />
          <span style={{ height: "19px" }} />
          <span style={{ height: "9px" }} />
        </div>
        <div className="sim-coach-copy">
          <div className="sim-coach-label">
            {isLiveConnected
              ? isTutorSpeaking
                ? "Gemini Live Socratic Coach · Speaking"
                : "Gemini Live Socratic Coach · Aoede"
              : "Interactive Exploration Focus"}
          </div>
          <div className="sim-coach-text">
            {tutorCaption ? `“${tutorCaption}”` : simulation.diagnosed_misconception}
          </div>
        </div>
      </div>
    </div>
  );
}

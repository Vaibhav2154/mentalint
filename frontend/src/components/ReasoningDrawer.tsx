import { useState } from "react";
import type { SimulationGenerateResponse, TriggerSource } from "../types/simulation";

interface ReasoningDrawerProps {
  simulation: SimulationGenerateResponse | null;
  triggerSource: TriggerSource | null;
  liveToolArgs: Record<string, unknown> | null;
  transcriptExcerpt: string;
  snapshotBeforeB64: string | null;
  snapshotAfterB64: string | null;
}

function toDataUrl(b64: string): string {
  return b64.startsWith("data:") ? b64 : `data:image/jpeg;base64,${b64}`;
}

export function ReasoningDrawer({
  simulation,
  triggerSource,
  liveToolArgs,
  transcriptExcerpt,
  snapshotBeforeB64,
  snapshotAfterB64,
}: ReasoningDrawerProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyHtml = async () => {
    if (!simulation) return;
    try {
      await navigator.clipboard.writeText(simulation.simulation_html);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_800);
    } catch {
      setCopied(false);
    }
  };

  if (!simulation) {
    return (
      <div className="sim-state-wrap">
        <div className="sim-empty-card">
          <h3>No Diagnostic Trace Yet</h3>
          <p>
            Once a misconception simulation is synthesized (via Gemini Live tool call, local cognitive friction heuristic, or the manual debug button), this inspector displays the diagnosed mental model, erased intuition, voice transcript excerpt, before/after snapshot diff, numbered reasoning trace, and self-contained HTML/JS source.
          </p>
        </div>
      </div>
    );
  }

  const htmlKb = (new Blob([simulation.simulation_html]).size / 1024).toFixed(1);
  const studentQuote =
    liveToolArgs && typeof liveToolArgs.student_quote === "string"
      ? liveToolArgs.student_quote.trim()
      : "";
  const effectiveTranscript = transcriptExcerpt.trim() || studentQuote;

  return (
    <div className="rd-wrap">
      <div className="rd-meta-strip">
        <span>
          ID: <strong>{simulation.simulation_id}</strong> · Latency:{" "}
          <strong>{(simulation.generation_ms / 1000).toFixed(1)}s</strong>
        </span>
        <span className="rd-meta-right">
          {triggerSource && <span className="chip chip-teal">{triggerSource}</span>}
          {simulation.fallback_used ? (
            <span className="chip chip-amber">Fallback Used</span>
          ) : (
            <span className="chip chip-green">✓ CSP Validated</span>
          )}
        </span>
      </div>

      <div className="rd-diag-stack">
        <article className="rd-card coral">
          <div className="rd-card-label">Diagnosed Misconception</div>
          <p className="rd-card-text">{simulation.diagnosed_misconception}</p>
        </article>

        <article className="rd-card green">
          <div className="rd-card-label">Erased Valid Intuition</div>
          <p className="rd-card-text">{simulation.erased_valid_intuition}</p>
        </article>

        <article className="rd-card amber">
          <div className="rd-card-label">Cognitive Friction Signal</div>
          <p className="rd-card-text">{simulation.cognitive_friction_signal}</p>
        </article>

        {effectiveTranscript && (
          <article className="rd-card teal">
            <div className="rd-card-label">Captured Student Voice Excerpt</div>
            <p className="rd-card-text">“{effectiveTranscript}”</p>
          </article>
        )}
      </div>

      {(snapshotBeforeB64 || snapshotAfterB64) && (
        <section className="rd-section">
          <div className="rd-section-hdr">
            <span>Before vs. After Erasure Snapshot Diff</span>
            <span className="rd-mono-note">≤768px JPEG · pre-erase buffer</span>
          </div>
          <div className="rd-diff-grid">
            <div className="rd-snap-card">
              <div className="rd-snap-hdr before">Before Erasure</div>
              {snapshotBeforeB64 ? (
                <img
                  src={toDataUrl(snapshotBeforeB64)}
                  alt="Workspace snapshot before erasure"
                  className="rd-snap-img"
                />
              ) : (
                <div className="rd-snap-empty">No pre-erasure snapshot captured</div>
              )}
            </div>
            <div className="rd-snap-card">
              <div className="rd-snap-hdr after">After Erasure</div>
              {snapshotAfterB64 ? (
                <img
                  src={toDataUrl(snapshotAfterB64)}
                  alt="Workspace snapshot after erasure"
                  className="rd-snap-img"
                />
              ) : (
                <div className="rd-snap-empty">No post-erasure snapshot captured</div>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="rd-section">
        <div className="rd-section-hdr">
          <span>Diagnostic Reasoning Trace</span>
          <span className="rd-mono-note">thinking_level: HIGH</span>
        </div>
        <ol className="rd-trace-list">
          {simulation.reasoning_trace.map((step, idx) => (
            <li key={idx} className="rd-trace-item">
              <span className="rd-step-num">{idx + 1}</span>
              <span>{step.replace(/^\d+\.\s*/, "")}</span>
            </li>
          ))}
        </ol>
      </section>

      {simulation.validation_warnings.length > 0 && (
        <section className="rd-warnings" role="status">
          <strong>Validation Notes:</strong>
          <ul>
            {simulation.validation_warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="rd-code-card">
        <div className="rd-code-hdr">
          <span>
            <strong>Synthesized HTML/JS Source</strong>{" "}
            <span className="rd-mono-note">{htmlKb} KB · 0 External Requests</span>
          </span>
          <button type="button" className="chip chip-green rd-copy-btn" onClick={handleCopyHtml}>
            {copied ? "✓ Copied!" : "⧉ Copy HTML"}
          </button>
        </div>
        <pre className="rd-code-pre">
          <code>{simulation.simulation_html}</code>
        </pre>
      </section>
    </div>
  );
}

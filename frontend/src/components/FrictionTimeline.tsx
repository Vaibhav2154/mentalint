import { useState } from "react";
import { FRICTION_TRIGGER_THRESHOLD } from "../services/frictionDetector";
import type {
  CodeDeletePayload,
  CodeEditPayload,
  HesitationPausePayload,
  SimTriggeredPayload,
  StrokeAddPayload,
  StrokeErasePayload,
  StrokeUndoPayload,
  TelemetryEvent,
  TranscriptChunkPayload,
} from "../types/telemetry";

interface FrictionTimelineProps {
  events: TelemetryEvent[];
  sessionStartMs: number;
  frictionScore: number;
  frictionReasons: string[];
  cooldownRemainingSec: number;
}

function formatRelativeTime(timestampMs: number, startMs: number): string {
  const diffMs = Math.max(0, timestampMs - startMs);
  const totalSec = diffMs / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(1).padStart(4, "0");
  return `${String(mins).padStart(2, "0")}:${secs}`;
}

function describeEvent(evt: TelemetryEvent): {
  rowClass: string;
  tagClass: string;
  summary: string;
} {
  const payload = evt.payload as Record<string, unknown>;
  switch (evt.event_type) {
    case "stroke_add": {
      const p = payload as unknown as StrokeAddPayload;
      return {
        rowClass: "ft-row",
        tagClass: "evt-tag evt-neutral",
        summary: `Added ${p.tool} ${p.target_id} (${p.point_count} pts)`,
      };
    }
    case "hesitation_pause": {
      const p = payload as unknown as HesitationPausePayload;
      const ms = Math.round(p.preceding_pause_ms ?? 0);
      return {
        rowClass: "ft-row amber",
        tagClass: "evt-tag evt-amber",
        summary: `Idle ${ms.toLocaleString()} ms in ${p.active_mode} workspace (+40 friction pts)`,
      };
    }
    case "stroke_erase": {
      const p = payload as unknown as StrokeErasePayload;
      const ageSec = ((p.duration_since_creation_ms ?? 0) / 1000).toFixed(1);
      const hasSnaps = Boolean(p.snapshot_before_b64 && p.snapshot_after_b64);
      return {
        rowClass: "ft-row coral",
        tagClass: "evt-tag evt-coral",
        summary: `Erased ${p.target_id} (age ${ageSec}s)${hasSnaps ? " · before/after JPEG saved" : ""}`,
      };
    }
    case "stroke_undo": {
      const p = payload as unknown as StrokeUndoPayload;
      const ageSec = ((p.duration_since_creation_ms ?? 0) / 1000).toFixed(1);
      return {
        rowClass: "ft-row coral",
        tagClass: "evt-tag evt-coral",
        summary: `Undid ${p.target_id} (age ${ageSec}s)`,
      };
    }
    case "code_edit": {
      const p = payload as unknown as CodeEditPayload;
      const sign = (p.delta_chars ?? 0) >= 0 ? "+" : "";
      return {
        rowClass: "ft-row",
        tagClass: "evt-tag evt-neutral",
        summary: `Edited line ${p.line_number} (${sign}${p.delta_chars} chars)`,
      };
    }
    case "code_delete": {
      const p = payload as unknown as CodeDeletePayload;
      const snippet = (p.deleted_snippet ?? "").replace(/\s+/g, " ").trim().slice(0, 36);
      return {
        rowClass: "ft-row coral",
        tagClass: "evt-tag evt-coral",
        summary: `Deleted "${snippet || "code"}" on line ${p.line_number} after ${((p.preceding_pause_ms ?? 0) / 1000).toFixed(1)}s`,
      };
    }
    case "sim_triggered": {
      const p = payload as unknown as SimTriggeredPayload;
      return {
        rowClass: "ft-row green",
        tagClass: "evt-tag evt-green",
        summary: `Triggered synthesis (${p.trigger_source}) · ${p.simulation_id}`,
      };
    }
    case "transcript_chunk": {
      const p = payload as unknown as TranscriptChunkPayload;
      return {
        rowClass: "ft-row",
        tagClass: "evt-tag evt-neutral",
        summary: `${p.speaker}: "${(p.text ?? "").slice(0, 60)}"`,
      };
    }
  }
}

export function FrictionTimeline({
  events,
  sessionStartMs,
  frictionScore,
  frictionReasons,
  cooldownRemainingSec,
}: FrictionTimelineProps) {
  const [expanded, setExpanded] = useState(false);
  const ordered = [...events].reverse();
  const isTriggered = frictionScore >= FRICTION_TRIGGER_THRESHOLD;
  const latestSummary = ordered.length > 0 ? describeEvent(ordered[0]).summary : null;

  return (
    <section
      className={expanded ? "ft-panel ft-expanded" : "ft-panel ft-collapsed"}
      aria-label="Cognitive Friction Timeline"
    >
      <button
        type="button"
        className="ft-head ft-toggle"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        title="Expand or collapse cognitive friction telemetry log"
      >
        <div className="ft-title">
          <span className="ft-dot" aria-hidden="true" />
          <span>Telemetry</span>
          <span className="ft-inline-meta">
            {events.length} {events.length === 1 ? "event" : "events"}
          </span>
          {!expanded && latestSummary && (
            <span className="ft-latest-preview">· {latestSummary}</span>
          )}
        </div>

        <div className="ft-meter-wrap" title={frictionReasons.join(" | ") || "Rolling 15s friction score"}>
          <span className="ft-meter-label">{frictionScore}/100</span>
          <div className="ft-meter-bar" role="progressbar" aria-valuenow={frictionScore} aria-valuemin={0} aria-valuemax={100}>
            <div className="ft-meter-fill" style={{ width: `${frictionScore}%` }} />
            <div className="ft-meter-thresh" title={`Auto-trigger threshold (${FRICTION_TRIGGER_THRESHOLD})`} />
          </div>
          {isTriggered && <span className="chip chip-coral ft-badge">Triggered</span>}
          {!isTriggered && cooldownRemainingSec > 0 && (
            <span className="chip chip-amber ft-badge">{cooldownRemainingSec}s</span>
          )}
          <span className="ft-chevron" aria-hidden="true">
            {expanded ? "▾" : "▴"}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="ft-list">
          {ordered.length === 0 ? (
            <div className="ft-empty">
              No events yet — pauses (&gt;3s) and erasures appear here automatically.
            </div>
          ) : (
            ordered.map((evt) => {
              const { rowClass, tagClass, summary } = describeEvent(evt);
              return (
                <div key={evt.event_id} className={rowClass}>
                  <div className="ft-row-left">
                    <span className={tagClass}>{evt.event_type}</span>
                    <span className="ft-summary">{summary}</span>
                  </div>
                  <span className="ft-time">{formatRelativeTime(evt.timestamp_ms, sessionStartMs)}</span>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}

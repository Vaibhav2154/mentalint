import type { WorkspaceMode } from "./problem";

export type TelemetryEventType =
  | "stroke_add"
  | "stroke_erase"
  | "stroke_undo"
  | "hesitation_pause"
  | "code_edit"
  | "code_delete"
  | "transcript_chunk"
  | "sim_triggered";

export interface StrokeAddPayload {
  target_id: string;
  tool: "pen" | "arrow";
  point_count: number;
  label?: string;
}

export interface StrokeErasePayload {
  target_id: string;
  duration_since_creation_ms: number;
  preceding_pause_ms: number;
  snapshot_before_b64?: string;
  snapshot_after_b64?: string;
}

export interface StrokeUndoPayload {
  target_id: string;
  duration_since_creation_ms: number;
  preceding_pause_ms: number;
  snapshot_before_b64?: string;
  snapshot_after_b64?: string;
}

export interface HesitationPausePayload {
  preceding_pause_ms: number;
  active_mode: WorkspaceMode;
  stroke_count?: number;
  line_count?: number;
}

export interface CodeEditPayload {
  line_number: number;
  delta_chars: number;
  code_snapshot: string;
  preceding_pause_ms?: number;
}

export interface CodeDeletePayload {
  deleted_snippet: string;
  line_number: number;
  preceding_pause_ms: number;
  code_before?: string;
  code_after?: string;
  snapshot_before_b64?: string;
  snapshot_after_b64?: string;
}

export interface TranscriptChunkPayload {
  speaker: "student" | "tutor";
  text: string;
  is_final?: boolean;
}

export interface SimTriggeredPayload {
  simulation_id: string;
  trigger_source: "live_tool_call" | "heuristic" | "manual";
  friction_score?: number;
}

export type TelemetryPayload =
  | StrokeAddPayload
  | StrokeErasePayload
  | StrokeUndoPayload
  | HesitationPausePayload
  | CodeEditPayload
  | CodeDeletePayload
  | TranscriptChunkPayload
  | SimTriggeredPayload
  | Record<string, unknown>;

export interface TelemetryEvent {
  event_id: string;
  session_id: string;
  timestamp_ms: number;
  event_type: TelemetryEventType;
  payload: TelemetryPayload;
}

export interface TelemetryBatchRequest {
  session_id: string;
  events: TelemetryEvent[];
}

export interface TelemetryBatchResponse {
  session_id: string;
  accepted_count: number;
}

export interface TelemetryWindowResponse {
  session_id: string;
  window_sec: number;
  events: TelemetryEvent[];
}

import type { CodeLanguage, ProblemId } from "./problem";
import type { TelemetryEvent } from "./telemetry";

export type TriggerSource = "live_tool_call" | "heuristic" | "manual";

export interface HealthResponse {
  status: "ok";
  telemetry_store: "memory" | "firestore";
  gemini_api_key_configured: boolean;
  live_model: string;
  synth_model: string;
}

export interface SessionTokenRequest {
  problem_id: ProblemId;
  session_id?: string;
}

export interface SessionTokenResponse {
  session_id: string;
  ephemeral_token: string;
  expires_at_ms: number;
  live_model: string;
  ws_url: string;
}

export interface ProblemContextOverride {
  title?: string;
  prompt?: string;
  pattern?: string;
  difficulty?: string;
  target_misconception?: string;
}

export interface SimulationGenerateRequest {
  session_id: string;
  problem_id: ProblemId;
  trigger_source: TriggerSource;
  language?: CodeLanguage;
  problem_context?: ProblemContextOverride;
  live_tool_args?: Record<string, unknown>;
  transcript_excerpt?: string;
  snapshot_before_b64?: string;
  snapshot_after_b64?: string;
  recent_events?: TelemetryEvent[];
}

export interface SimulationGenerateResponse {
  simulation_id: string;
  session_id: string;
  diagnosed_misconception: string;
  erased_valid_intuition: string;
  cognitive_friction_signal: string;
  reasoning_trace: string[];
  simulation_html: string;
  generation_ms: number;
  validation_warnings: string[];
  fallback_used: boolean;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  error: ApiErrorDetail;
}

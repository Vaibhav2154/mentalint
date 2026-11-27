import type {
  ProblemDefinition,
  ProblemFacetsResponse,
  ProblemListResponse,
} from "../types/problem";
import type {
  ApiErrorEnvelope,
  HealthResponse,
  SessionTokenRequest,
  SessionTokenResponse,
  SimulationGenerateRequest,
  SimulationGenerateResponse,
} from "../types/simulation";
import type {
  TelemetryBatchRequest,
  TelemetryBatchResponse,
  TelemetryWindowResponse,
} from "../types/telemetry";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") ?? "";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let code = `HTTP_${res.status}`;
    let message = `Request failed with status ${res.status}`;
    let details: Record<string, unknown> = {};
    try {
      const parsed = (await res.json()) as Partial<ApiErrorEnvelope>;
      if (parsed.error) {
        code = parsed.error.code || code;
        message = parsed.error.message || message;
        details = parsed.error.details ?? {};
      }
    } catch {
      // Non-JSON error body; keep defaults.
    }
    throw new ApiClientError(res.status, code, message, details);
  }

  return (await res.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health", { method: "GET" });
}

export function mintSessionToken(body: SessionTokenRequest): Promise<SessionTokenResponse> {
  return requestJson<SessionTokenResponse>("/api/session/token", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function logTelemetryBatch(body: TelemetryBatchRequest): Promise<TelemetryBatchResponse> {
  return requestJson<TelemetryBatchResponse>("/api/telemetry/log", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function fetchTelemetryWindow(
  sessionId: string,
  windowSec = 30
): Promise<TelemetryWindowResponse> {
  const params = new URLSearchParams({ window_sec: String(windowSec) });
  return requestJson<TelemetryWindowResponse>(
    `/api/telemetry/${encodeURIComponent(sessionId)}?${params.toString()}`,
    { method: "GET" }
  );
}

export function generateSimulation(
  body: SimulationGenerateRequest
): Promise<SimulationGenerateResponse> {
  return requestJson<SimulationGenerateResponse>("/api/simulation/generate", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface ProblemQueryParams {
  domain?: string;
  pattern?: string;
  difficulty?: string;
  sheet?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export function fetchProblems(params: ProblemQueryParams = {}): Promise<ProblemListResponse> {
  const qs = new URLSearchParams();
  if (params.domain) qs.set("domain", params.domain);
  if (params.pattern) qs.set("pattern", params.pattern);
  if (params.difficulty) qs.set("difficulty", params.difficulty);
  if (params.sheet) qs.set("sheet", params.sheet);
  if (params.q) qs.set("q", params.q);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  const query = qs.toString();
  return requestJson<ProblemListResponse>(`/api/problems${query ? `?${query}` : ""}`, {
    method: "GET",
  });
}

export function fetchProblemFacets(domain?: string): Promise<ProblemFacetsResponse> {
  const qs = domain ? `?domain=${encodeURIComponent(domain)}` : "";
  return requestJson<ProblemFacetsResponse>(`/api/problems/facets${qs}`, { method: "GET" });
}

export function fetchProblemDetail(problemId: string): Promise<ProblemDefinition> {
  return requestJson<ProblemDefinition>(`/api/problems/${encodeURIComponent(problemId)}`, {
    method: "GET",
  });
}

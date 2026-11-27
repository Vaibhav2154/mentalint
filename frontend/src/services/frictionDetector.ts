import type {
  CodeDeletePayload,
  HesitationPausePayload,
  StrokeErasePayload,
  StrokeUndoPayload,
  TelemetryEvent,
} from "../types/telemetry";

export const FRICTION_WINDOW_MS = 15_000;
export const FRICTION_TRIGGER_THRESHOLD = 75;
export const TRIGGER_COOLDOWN_MS = 20_000;

export interface FrictionEvaluation {
  score: number;
  shouldTrigger: boolean;
  reasons: string[];
}

function asRecord(payload: TelemetryEvent["payload"]): Record<string, unknown> {
  return payload as Record<string, unknown>;
}

/**
 * Evaluates cognitive friction over a rolling 15-second window using the rules
 * specified in docs/04-prompts-and-ai-design.md §4.
 */
export function evaluateFrictionScore(
  events: TelemetryEvent[],
  nowMs: number = Date.now()
): FrictionEvaluation {
  const cutoff = nowMs - FRICTION_WINDOW_MS;
  const recent = events
    .filter((e) => e.timestamp_ms >= cutoff && e.timestamp_ms <= nowMs + 1_000)
    .sort((a, b) => a.timestamp_ms - b.timestamp_ms);

  let score = 0;
  const reasons: string[] = [];

  // 1. Hesitation pause scoring (+40 for >=3s, +10 bonus for >=5s)
  const pauses = recent.filter((e) => e.event_type === "hesitation_pause");
  let maxPauseMs = 0;
  for (const evt of pauses) {
    const p = asRecord(evt.payload) as Partial<HesitationPausePayload>;
    const dur = typeof p.preceding_pause_ms === "number" ? p.preceding_pause_ms : 0;
    if (dur > maxPauseMs) maxPauseMs = dur;
  }
  if (maxPauseMs >= 3_000) {
    score += 40;
    reasons.push(`Hesitation pause (${(maxPauseMs / 1000).toFixed(1)}s): +40`);
    if (maxPauseMs >= 5_000) {
      score += 10;
      reasons.push("Deep hesitation (>=5s): +10");
    }
  }

  // 2. Deliberate stroke_erase or code_delete of older work within 6s of a pause (+45)
  const erasures = recent.filter(
    (e) => e.event_type === "stroke_erase" || e.event_type === "code_delete"
  );
  let awardedEraseAfterPause = false;
  for (const evt of erasures) {
    const p = asRecord(evt.payload);
    const precedingPause =
      typeof (p as Partial<StrokeErasePayload>).preceding_pause_ms === "number"
        ? (p as Partial<StrokeErasePayload>).preceding_pause_ms!
        : 0;
    const itemAge =
      evt.event_type === "stroke_erase"
        ? Number((p as Partial<StrokeErasePayload>).duration_since_creation_ms ?? 0)
        : Number(
            (p as Partial<CodeDeletePayload> & { duration_since_creation_ms?: number })
              .duration_since_creation_ms ?? 2_000
          );

    const hasNearbyPause =
      precedingPause >= 3_000 ||
      pauses.some(
        (pauseEvt) =>
          evt.timestamp_ms >= pauseEvt.timestamp_ms &&
          evt.timestamp_ms - pauseEvt.timestamp_ms <= 6_000
      );

    if (itemAge >= 1_500 && hasNearbyPause && !awardedEraseAfterPause) {
      score += 45;
      awardedEraseAfterPause = true;
      reasons.push(`${evt.event_type} after pause: +45`);
    }
  }

  // 3. stroke_undo burst (>=2 undos within 4000ms -> +25)
  const undos = recent.filter((e) => e.event_type === "stroke_undo");
  let undoBurstDetected = false;
  for (let i = 0; i < undos.length; i += 1) {
    const startTs = undos[i].timestamp_ms;
    const inBurst = undos.filter(
      (u) => u.timestamp_ms >= startTs && u.timestamp_ms - startTs <= 4_000
    );
    if (inBurst.length >= 2) {
      undoBurstDetected = true;
      break;
    }
  }
  if (undoBurstDetected) {
    score += 25;
    reasons.push("Rapid undo burst (>=2 in 4s): +25");
  } else if (undos.length === 1) {
    // Also count single undo of old stroke right after a pause
    const u = undos[0];
    const p = asRecord(u.payload) as Partial<StrokeUndoPayload>;
    const age = Number(p.duration_since_creation_ms ?? 0);
    const pause = Number(p.preceding_pause_ms ?? 0);
    if (age >= 1_500 && pause >= 3_000 && !awardedEraseAfterPause) {
      score += 35;
      reasons.push("Undo of prior work after pause: +35");
    }
  }

  // 4. Repeat erasure on same workspace within 10s (+15)
  const recentErasures10s = erasures.filter((e) => nowMs - e.timestamp_ms <= 10_000);
  if (recentErasures10s.length >= 2) {
    score += 15;
    reasons.push("Repeat erasure within 10s: +15");
  }

  const clamped = Math.min(100, score);
  return {
    score: clamped,
    shouldTrigger: clamped >= FRICTION_TRIGGER_THRESHOLD,
    reasons,
  };
}

/**
 * Shared cooldown manager preventing duplicate triggers between Gemini Live,
 * local heuristic scoring, and manual clicks.
 */
export class TriggerCooldownManager {
  private lastTriggerMs = 0;
  private readonly cooldownMs: number;

  constructor(cooldownMs: number = TRIGGER_COOLDOWN_MS) {
    this.cooldownMs = cooldownMs;
  }

  canAutoTrigger(nowMs: number = Date.now()): boolean {
    return nowMs - this.lastTriggerMs >= this.cooldownMs;
  }

  getRemainingMs(nowMs: number = Date.now()): number {
    const elapsed = nowMs - this.lastTriggerMs;
    return Math.max(0, this.cooldownMs - elapsed);
  }

  recordTrigger(nowMs: number = Date.now()): void {
    this.lastTriggerMs = nowMs;
  }

  reset(): void {
    this.lastTriggerMs = 0;
  }
}

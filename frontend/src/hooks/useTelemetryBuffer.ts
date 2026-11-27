import { useCallback, useEffect, useRef, useState } from "react";
import { logTelemetryBatch } from "../services/api";
import { evaluateFrictionScore } from "../services/frictionDetector";
import type { TelemetryEvent, TelemetryEventType, TelemetryPayload } from "../types/telemetry";

const FLUSH_DEBOUNCE_MS = 1_500;
const MAX_LOCAL_EVENTS = 120;

export interface TelemetryBufferState {
  sessionId: string;
  sessionStartMs: number;
  events: TelemetryEvent[];
  frictionScore: number;
  frictionReasons: string[];
  latestSnapshotBefore: string | null;
  latestSnapshotAfter: string | null;
  recordEvent: (
    eventType: TelemetryEventType,
    payload: TelemetryPayload,
    options?: { immediateFlush?: boolean }
  ) => TelemetryEvent;
  flushNow: () => Promise<void>;
  resetSession: () => string;
  getRecentEvents: (windowSec?: number) => TelemetryEvent[];
}

function createSessionId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 8)
      : Math.random().toString(16).slice(2, 10);
  return `sess_${rand}`;
}

function createEventId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 8)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `evt_${rand}`;
}

export function useTelemetryBuffer(
  onHeuristicThresholdCrossed?: (score: number, events: TelemetryEvent[]) => void
): TelemetryBufferState {
  const [sessionId, setSessionId] = useState<string>(() => createSessionId());
  const [sessionStartMs, setSessionStartMs] = useState<number>(() => Date.now());
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const [frictionScore, setFrictionScore] = useState<number>(0);
  const [frictionReasons, setFrictionReasons] = useState<string[]>([]);
  const [latestSnapshotBefore, setLatestSnapshotBefore] = useState<string | null>(null);
  const [latestSnapshotAfter, setLatestSnapshotAfter] = useState<string | null>(null);

  const sessionIdRef = useRef(sessionId);
  const eventsRef = useRef<TelemetryEvent[]>([]);
  const pendingQueueRef = useRef<TelemetryEvent[]>([]);
  const flushTimerRef = useRef<number | null>(null);
  const thresholdCallbackRef = useRef(onHeuristicThresholdCrossed);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    thresholdCallbackRef.current = onHeuristicThresholdCrossed;
  }, [onHeuristicThresholdCrossed]);

  const flushNow = useCallback(async () => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const batch = pendingQueueRef.current.splice(0, 50);
    if (batch.length === 0) return;
    try {
      await logTelemetryBatch({
        session_id: sessionIdRef.current,
        events: batch,
      });
    } catch {
      // Non-fatal in UI: backend might be restarting locally; events remain in local timeline.
    }
  }, []);

  const scheduleFlush = useCallback(() => {
    if (flushTimerRef.current !== null) return;
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      void flushNow();
    }, FLUSH_DEBOUNCE_MS);
  }, [flushNow]);

  // Periodically decay the displayed rolling 15s friction score even when idle
  useEffect(() => {
    const id = window.setInterval(() => {
      if (eventsRef.current.length === 0) return;
      const evalResult = evaluateFrictionScore(eventsRef.current, Date.now());
      setFrictionScore(evalResult.score);
      setFrictionReasons(evalResult.reasons);
    }, 1_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
      }
    };
  }, []);

  const recordEvent = useCallback(
    (
      eventType: TelemetryEventType,
      payload: TelemetryPayload,
      options?: { immediateFlush?: boolean }
    ): TelemetryEvent => {
      const now = Date.now();
      const evt: TelemetryEvent = {
        event_id: createEventId(),
        session_id: sessionIdRef.current,
        timestamp_ms: now,
        event_type: eventType,
        payload,
      };

      const record = payload as Record<string, unknown>;
      if (typeof record.snapshot_before_b64 === "string" && record.snapshot_before_b64.length > 0) {
        setLatestSnapshotBefore(record.snapshot_before_b64);
      }
      if (typeof record.snapshot_after_b64 === "string" && record.snapshot_after_b64.length > 0) {
        setLatestSnapshotAfter(record.snapshot_after_b64);
      }

      const nextEvents = [...eventsRef.current, evt].slice(-MAX_LOCAL_EVENTS);
      eventsRef.current = nextEvents;
      setEvents(nextEvents);

      pendingQueueRef.current.push(evt);
      const isUrgent =
        options?.immediateFlush ||
        eventType === "stroke_erase" ||
        eventType === "code_delete" ||
        eventType === "sim_triggered";
      if (isUrgent) {
        void flushNow();
      } else {
        scheduleFlush();
      }

      const evaluation = evaluateFrictionScore(nextEvents, now);
      setFrictionScore(evaluation.score);
      setFrictionReasons(evaluation.reasons);

      if (evaluation.shouldTrigger && eventType !== "sim_triggered") {
        thresholdCallbackRef.current?.(evaluation.score, nextEvents);
      }

      return evt;
    },
    [flushNow, scheduleFlush]
  );

  const resetSession = useCallback((): string => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const nextId = createSessionId();
    sessionIdRef.current = nextId;
    eventsRef.current = [];
    pendingQueueRef.current = [];
    setSessionId(nextId);
    setSessionStartMs(Date.now());
    setEvents([]);
    setFrictionScore(0);
    setFrictionReasons([]);
    setLatestSnapshotBefore(null);
    setLatestSnapshotAfter(null);
    return nextId;
  }, []);

  const getRecentEvents = useCallback((windowSec = 30): TelemetryEvent[] => {
    const cutoff = Date.now() - windowSec * 1_000;
    return eventsRef.current.filter((e) => e.timestamp_ms >= cutoff);
  }, []);

  return {
    sessionId,
    sessionStartMs,
    events,
    frictionScore,
    frictionReasons,
    latestSnapshotBefore,
    latestSnapshotAfter,
    recordEvent,
    flushNow,
    resetSession,
    getRecentEvents,
  };
}

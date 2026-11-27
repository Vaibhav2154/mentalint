import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { ProblemDefinition } from "../types/problem";
import type { TelemetryEventType, TelemetryPayload } from "../types/telemetry";
import type { ThemeMode } from "./WorkspaceHeader";

export interface WorkspaceSnapshotHandle {
  captureSnapshotB64: () => string | null;
}

type CanvasTool = "pen" | "arrow" | "eraser";

interface Point {
  x: number;
  y: number;
}

interface StrokeObject {
  id: string;
  tool: "pen" | "arrow";
  color: string;
  points: Point[];
  createdAtMs: number;
}

interface TelemetryCanvasProps {
  problem: ProblemDefinition;
  theme: ThemeMode;
  onEmitEvent: (
    eventType: TelemetryEventType,
    payload: TelemetryPayload,
    options?: { immediateFlush?: boolean }
  ) => void;
}

const HESITATION_THRESHOLD_MS = 3_000;
const MAX_SNAPSHOT_DIM = 768;
const SNAPSHOT_QUALITY = 0.7;

const LIGHT_SWATCHES = ["#16a34a", "#171717", "#d97706", "#dc2626"];
const DARK_SWATCHES = ["#22c55e", "#f1f5f9", "#f59e0b", "#ef4444"];

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTestStroke(pt: Point, stroke: StrokeObject, tolerance = 14): boolean {
  if (stroke.points.length === 0) return false;
  if (stroke.tool === "arrow" && stroke.points.length >= 2) {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    return distToSegment(pt, start, end) <= tolerance;
  }
  for (let i = 1; i < stroke.points.length; i += 1) {
    if (distToSegment(pt, stroke.points[i - 1], stroke.points[i]) <= tolerance) {
      return true;
    }
  }
  return Math.hypot(pt.x - stroke.points[0].x, pt.y - stroke.points[0].y) <= tolerance;
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  color: string,
  headLen = 12
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawProblemBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  problemId: ProblemDefinition["id"],
  theme: ThemeMode
) {
  const isDark = theme === "dark";
  const bg = isDark ? "#0b1222" : "#ffffff";
  const dot = isDark ? "rgba(148,163,184,0.16)" : "#d4d4d4";
  const chamberFill = isDark ? "rgba(15,23,42,0.5)" : "rgba(245,245,245,0.65)";
  const strokeMuted = isDark ? "rgba(148,163,184,0.3)" : "#a3a3a3";
  const textMain = isDark ? "#f1f5f9" : "#171717";
  const textSub = isDark ? "#94a3b8" : "#525252";
  const greenFill = isDark ? "rgba(34,197,94,0.16)" : "#f0fdf4";
  const greenStroke = isDark ? "#22c55e" : "#16a34a";
  const greenInk = isDark ? "#bbf7d0" : "#14532d";

  // Solid base fill (ensures JPEG snapshots are never black/transparent)
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Blueprint dot grid
  ctx.fillStyle = dot;
  for (let x = 22; x < width; x += 22) {
    for (let y = 22; y < height; y += 22) {
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  ctx.save();
  if (problemId === "physics-freefall") {
    const padX = Math.max(36, width * 0.08);
    const topY = 70;
    const boxW = width - padX * 2;
    const boxH = Math.max(220, height - 118);

    // Evacuated chamber outline
    ctx.fillStyle = chamberFill;
    ctx.strokeStyle = strokeMuted;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.roundRect(padX, topY, boxW, boxH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = textSub;
    ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.fillText("EVACUATED CHAMBER · P = 0 Pa (NO AIR RESISTANCE)", padX + 16, topY + 22);
    ctx.textAlign = "right";
    ctx.fillText("h = 20 m", padX + boxW - 16, topY + 22);

    // Release height guide
    const releaseY = topY + Math.min(105, boxH * 0.3);
    ctx.strokeStyle = isDark ? "rgba(148,163,184,0.16)" : "#d4d4d4";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padX + 16, releaseY);
    ctx.lineTo(padX + boxW - 16, releaseY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = textSub;
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.fillText("t = 0 s (rest)", padX + 18, releaseY - 8);

    // Sphere A (1 kg)
    const xA = padX + boxW * 0.3;
    ctx.beginPath();
    ctx.arc(xA, releaseY, 26, 0, Math.PI * 2);
    ctx.fillStyle = greenFill;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = greenStroke;
    ctx.stroke();
    ctx.fillStyle = greenInk;
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("1 kg", xA, releaseY + 5);
    ctx.fillStyle = textSub;
    ctx.font = "600 11.5px system-ui, sans-serif";
    ctx.fillText("Sphere A", xA, releaseY - 36);

    // Sphere B (10 kg)
    const xB = padX + boxW * 0.7;
    ctx.beginPath();
    ctx.arc(xB, releaseY, 36, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? "rgba(241,245,249,0.08)" : "#f5f5f5";
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = textMain;
    ctx.stroke();
    ctx.fillStyle = textMain;
    ctx.font = "700 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("10 kg", xB, releaseY + 5);
    ctx.fillStyle = textSub;
    ctx.font = "600 11.5px system-ui, sans-serif";
    ctx.fillText("Sphere B", xB, releaseY - 46);

    // Chamber floor
    const floorY = topY + boxH - 28;
    ctx.strokeStyle = strokeMuted;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX + 16, floorY);
    ctx.lineTo(padX + boxW - 16, floorY);
    ctx.stroke();
    ctx.fillStyle = textSub;
    ctx.font = "10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText("CHAMBER FLOOR (h = 0 m)", width / 2, floorY + 17);
  } else if (problemId === "physics-incline") {
    const ox = Math.max(64, width * 0.14);
    const oy = height - 64;
    const rampLen = Math.min(width * 0.68, 460);
    const rad = (30 * Math.PI) / 180;
    const rx = ox + rampLen * Math.cos(rad);
    const ry = oy - rampLen * Math.sin(rad);

    // Ramp triangle
    ctx.fillStyle = chamberFill;
    ctx.strokeStyle = strokeMuted;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(rx, ry);
    ctx.lineTo(rx, oy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Angle arc
    ctx.beginPath();
    ctx.arc(ox, oy, 46, -rad, 0);
    ctx.strokeStyle = greenStroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = textSub;
    ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.fillText("θ = 30°", ox + 52, oy - 10);

    // Block on ramp
    const bx = ox + rampLen * 0.54 * Math.cos(rad);
    const by = oy - rampLen * 0.54 * Math.sin(rad);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(-rad);
    ctx.fillStyle = greenFill;
    ctx.strokeStyle = greenStroke;
    ctx.lineWidth = 2.2;
    ctx.fillRect(-30, -48, 60, 48);
    ctx.strokeRect(-30, -48, 60, 48);
    ctx.fillStyle = greenInk;
    ctx.font = "700 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("m", 0, -20);
    ctx.restore();

    ctx.fillStyle = textSub;
    ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText("FRICTIONLESS INCLINE · DRAW ALL REAL FORCES ON BLOCK m", width / 2, 84);
  } else {
    // Freeform subtle axes
    ctx.strokeStyle = isDark ? "rgba(148,163,184,0.22)" : "#d4d4d4";
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(40, height / 2);
    ctx.lineTo(width - 40, height / 2);
    ctx.moveTo(width / 2, 74);
    ctx.lineTo(width / 2, height - 40);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = textSub;
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.fillText("FREEFORM CONCEPT CANVAS", 44, 86);
  }
  ctx.restore();
}

export const TelemetryCanvas = forwardRef<WorkspaceSnapshotHandle, TelemetryCanvasProps>(
  function TelemetryCanvas({ problem, theme, onEmitEvent }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const sizeRef = useRef<{ width: number; height: number }>({ width: 720, height: 480 });

    const [tool, setTool] = useState<CanvasTool>("arrow");
    const [colorIdx, setColorIdx] = useState<number>(0);
    const [strokeCount, setStrokeCount] = useState<number>(0);
    const [idleSeconds, setIdleSeconds] = useState<number>(0);
    const [hasSnapshotBuffer, setHasSnapshotBuffer] = useState<boolean>(false);

    const strokesRef = useRef<StrokeObject[]>([]);
    const activeStrokeRef = useRef<StrokeObject | null>(null);
    const isPointerDownRef = useRef<boolean>(false);
    const strokeCounterRef = useRef<number>(0);
    const lastStableSnapshotRef = useRef<string | null>(null);

    // Hesitation tracking refs
    const lastActivityMsRef = useRef<number>(0);
    const pauseLoggedForCurrentIdleRef = useRef<boolean>(false);
    const lastPauseDurationMsRef = useRef<number>(0);

    const swatches = theme === "dark" ? DARK_SWATCHES : LIGHT_SWATCHES;
    const activeColor = swatches[colorIdx] ?? swatches[0];

    const renderScene = useCallback(
      (strokesToDraw: StrokeObject[], previewStroke: StrokeObject | null = null) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const { width, height } = sizeRef.current;
        const dpr = window.devicePixelRatio || 1;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        drawProblemBackdrop(ctx, width, height, problem.id, theme);

        const allStrokes = previewStroke ? [...strokesToDraw, previewStroke] : strokesToDraw;
        for (const s of allStrokes) {
          if (s.points.length < 2) continue;
          ctx.save();
          ctx.strokeStyle = s.color;
          ctx.lineWidth = s.tool === "arrow" ? 3.2 : 2.6;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          if (s.tool === "arrow") {
            const first = s.points[0];
            const last = s.points[s.points.length - 1];
            ctx.moveTo(first.x, first.y);
            ctx.lineTo(last.x, last.y);
            ctx.stroke();
            if (Math.hypot(last.x - first.x, last.y - first.y) > 8) {
              drawArrowhead(ctx, first, last, s.color, 13);
            }
          } else {
            ctx.moveTo(s.points[0].x, s.points[0].y);
            for (let i = 1; i < s.points.length; i += 1) {
              ctx.lineTo(s.points[i].x, s.points[i].y);
            }
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.restore();
      },
      [problem.id, theme]
    );

    const captureCompressedSnapshot = useCallback((): string | null => {
      const src = canvasRef.current;
      if (!src || src.width === 0 || src.height === 0) return null;

      const scale = Math.min(1, MAX_SNAPSHOT_DIM / Math.max(src.width, src.height));
      const outW = Math.max(1, Math.round(src.width * scale));
      const outH = Math.max(1, Math.round(src.height * scale));

      const offscreen = document.createElement("canvas");
      offscreen.width = outW;
      offscreen.height = outH;
      const ctx = offscreen.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(src, 0, 0, outW, outH);
      const dataUrl = offscreen.toDataURL("image/jpeg", SNAPSHOT_QUALITY);
      const commaIdx = dataUrl.indexOf(",");
      return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        captureSnapshotB64: captureCompressedSnapshot,
      }),
      [captureCompressedSnapshot]
    );

    // Reset canvas state cleanly when switching problems
    useEffect(() => {
      strokesRef.current = [];
      activeStrokeRef.current = null;
      strokeCounterRef.current = 0;
      lastActivityMsRef.current = 0;
      pauseLoggedForCurrentIdleRef.current = false;
      lastPauseDurationMsRef.current = 0;
      setStrokeCount(0);
      setIdleSeconds(0);
      renderScene([]);
      const initialSnap = captureCompressedSnapshot();
      lastStableSnapshotRef.current = initialSnap;
      setHasSnapshotBuffer(Boolean(initialSnap));
    }, [problem.id, renderScene, captureCompressedSnapshot]);

    // ResizeObserver for crisp responsive DPI scaling
    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      const syncSize = () => {
        const rect = container.getBoundingClientRect();
        const width = Math.max(320, Math.floor(rect.width));
        const height = Math.max(260, Math.floor(rect.height));
        const dpr = window.devicePixelRatio || 1;
        sizeRef.current = { width, height };
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        renderScene(strokesRef.current, activeStrokeRef.current);
      };

      syncSize();
      const observer = new ResizeObserver(syncSize);
      observer.observe(container);
      return () => observer.disconnect();
    }, [renderScene]);

    // Re-render when theme changes
    useEffect(() => {
      renderScene(strokesRef.current, activeStrokeRef.current);
    }, [theme, renderScene]);

    // Hesitation pause detector (>3000ms idle after >=1 stroke)
    useEffect(() => {
      const timer = window.setInterval(() => {
        if (lastActivityMsRef.current === 0 || isPointerDownRef.current) return;
        const idleMs = Date.now() - lastActivityMsRef.current;
        if (idleMs >= 1_500) {
          setIdleSeconds(Number((idleMs / 1000).toFixed(1)));
        } else {
          setIdleSeconds(0);
        }
        if (idleMs >= HESITATION_THRESHOLD_MS) {
          lastPauseDurationMsRef.current = idleMs;
          if (!pauseLoggedForCurrentIdleRef.current) {
            pauseLoggedForCurrentIdleRef.current = true;
            onEmitEvent("hesitation_pause", {
              preceding_pause_ms: idleMs,
              active_mode: "canvas",
              stroke_count: strokesRef.current.length,
            });
          }
        }
      }, 250);
      return () => window.clearInterval(timer);
    }, [onEmitEvent]);

    const markActivity = useCallback(() => {
      const now = Date.now();
      if (lastActivityMsRef.current > 0) {
        const gap = now - lastActivityMsRef.current;
        if (gap >= HESITATION_THRESHOLD_MS) {
          lastPauseDurationMsRef.current = gap;
        }
      }
      lastActivityMsRef.current = now;
      pauseLoggedForCurrentIdleRef.current = false;
      setIdleSeconds(0);
    }, []);

    const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
      const rect = e.currentTarget.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    };

    const eraseAtPoint = useCallback(
      (pt: Point) => {
        const list = strokesRef.current;
        for (let i = list.length - 1; i >= 0; i -= 1) {
          const candidate = list[i];
          if (hitTestStroke(pt, candidate)) {
            const snapshotBefore = lastStableSnapshotRef.current ?? captureCompressedSnapshot() ?? undefined;
            const now = Date.now();
            const precedingPauseMs = Math.max(
              lastPauseDurationMsRef.current,
              lastActivityMsRef.current > 0 ? now - lastActivityMsRef.current : 0
            );

            const nextList = [...list.slice(0, i), ...list.slice(i + 1)];
            strokesRef.current = nextList;
            setStrokeCount(nextList.length);
            renderScene(nextList);

            const snapshotAfter = captureCompressedSnapshot() ?? undefined;
            lastStableSnapshotRef.current = snapshotAfter ?? null;
            setHasSnapshotBuffer(Boolean(snapshotAfter));

            onEmitEvent(
              "stroke_erase",
              {
                target_id: candidate.id,
                duration_since_creation_ms: now - candidate.createdAtMs,
                preceding_pause_ms: precedingPauseMs,
                snapshot_before_b64: snapshotBefore,
                snapshot_after_b64: snapshotAfter,
              },
              { immediateFlush: true }
            );

            lastPauseDurationMsRef.current = 0;
            lastActivityMsRef.current = now;
            pauseLoggedForCurrentIdleRef.current = false;
            setIdleSeconds(0);
            break;
          }
        }
      },
      [captureCompressedSnapshot, onEmitEvent, renderScene]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      isPointerDownRef.current = true;
      const pt = getCanvasPoint(e);

      if (tool === "eraser") {
        eraseAtPoint(pt);
        return;
      }

      markActivity();
      strokeCounterRef.current += 1;
      const idPrefix = tool === "arrow" ? "vec" : "stroke";
      const newStroke: StrokeObject = {
        id: `${idPrefix}_${String(strokeCounterRef.current).padStart(2, "0")}`,
        tool,
        color: activeColor,
        points: [pt],
        createdAtMs: Date.now(),
      };
      activeStrokeRef.current = newStroke;
      renderScene(strokesRef.current, newStroke);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isPointerDownRef.current) return;
      const pt = getCanvasPoint(e);

      if (tool === "eraser") {
        eraseAtPoint(pt);
        return;
      }

      const active = activeStrokeRef.current;
      if (!active) return;
      active.points.push(pt);
      renderScene(strokesRef.current, active);
    };

    const handlePointerUp = () => {
      if (!isPointerDownRef.current) return;
      isPointerDownRef.current = false;

      if (tool === "eraser") return;

      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      if (!finished || finished.points.length < 2) {
        renderScene(strokesRef.current);
        return;
      }

      const nextStrokes = [...strokesRef.current, finished];
      strokesRef.current = nextStrokes;
      setStrokeCount(nextStrokes.length);
      renderScene(nextStrokes);

      // Update pre-erase snapshot ring buffer after every stable stroke
      const snap = captureCompressedSnapshot();
      lastStableSnapshotRef.current = snap;
      setHasSnapshotBuffer(Boolean(snap));

      lastActivityMsRef.current = Date.now();
      pauseLoggedForCurrentIdleRef.current = false;
      lastPauseDurationMsRef.current = 0;

      onEmitEvent("stroke_add", {
        target_id: finished.id,
        tool: finished.tool,
        point_count: finished.points.length,
      });
    };

    const handleUndo = () => {
      const list = strokesRef.current;
      if (list.length === 0) return;

      const snapshotBefore = lastStableSnapshotRef.current ?? captureCompressedSnapshot() ?? undefined;
      const removed = list[list.length - 1];
      const now = Date.now();
      const precedingPauseMs = Math.max(
        lastPauseDurationMsRef.current,
        lastActivityMsRef.current > 0 ? now - lastActivityMsRef.current : 0
      );

      const nextList = list.slice(0, -1);
      strokesRef.current = nextList;
      setStrokeCount(nextList.length);
      renderScene(nextList);

      const snapshotAfter = captureCompressedSnapshot() ?? undefined;
      lastStableSnapshotRef.current = snapshotAfter ?? null;
      setHasSnapshotBuffer(Boolean(snapshotAfter));

      onEmitEvent(
        "stroke_undo",
        {
          target_id: removed.id,
          duration_since_creation_ms: now - removed.createdAtMs,
          preceding_pause_ms: precedingPauseMs,
          snapshot_before_b64: snapshotBefore,
          snapshot_after_b64: snapshotAfter,
        },
        { immediateFlush: true }
      );

      lastPauseDurationMsRef.current = 0;
      lastActivityMsRef.current = now;
      pauseLoggedForCurrentIdleRef.current = false;
      setIdleSeconds(0);
    };

    const handleClear = () => {
      if (strokesRef.current.length === 0) return;
      strokesRef.current = [];
      activeStrokeRef.current = null;
      setStrokeCount(0);
      renderScene([]);
      const snap = captureCompressedSnapshot();
      lastStableSnapshotRef.current = snap;
      setHasSnapshotBuffer(Boolean(snap));
      lastActivityMsRef.current = 0;
      pauseLoggedForCurrentIdleRef.current = false;
      lastPauseDurationMsRef.current = 0;
      setIdleSeconds(0);
    };

    return (
      <div className="canvas-stage" ref={containerRef}>
        <div className="tool-dock" role="toolbar" aria-label="Canvas drawing tools">
          <button
            type="button"
            className={tool === "pen" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("pen")}
          >
            ✎ Pen
          </button>
          <button
            type="button"
            className={tool === "arrow" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("arrow")}
          >
            ↗ Arrow
          </button>
          <button
            type="button"
            className={tool === "eraser" ? "tool-btn active" : "tool-btn"}
            onClick={() => setTool("eraser")}
          >
            ⌫ Eraser
          </button>
          <span className="tool-sep" aria-hidden="true" />
          <button
            type="button"
            className="tool-btn"
            onClick={handleUndo}
            disabled={strokeCount === 0}
          >
            ↶ Undo
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={handleClear}
            disabled={strokeCount === 0}
          >
            ✕ Clear
          </button>
          <span className="tool-sep" aria-hidden="true" />
          <div className="swatch-row" aria-label="Stroke color">
            {swatches.map((hex, idx) => (
              <button
                key={hex}
                type="button"
                className={colorIdx === idx ? "swatch active" : "swatch"}
                style={{ backgroundColor: hex }}
                onClick={() => {
                  setColorIdx(idx);
                  if (tool === "eraser") setTool("arrow");
                }}
                aria-label={`Color ${hex}`}
              />
            ))}
          </div>
        </div>

        <canvas
          ref={canvasRef}
          className={`telemetry-canvas tool-${tool}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />

        <div className="canvas-hud">
          {idleSeconds >= 1.5 && (
            <span className={idleSeconds >= 3.0 ? "chip chip-amber" : "chip"}>
              ⏱ {idleSeconds.toFixed(1)}s {idleSeconds >= 3.0 ? "pause detected" : "idle"}
            </span>
          )}
          {hasSnapshotBuffer && (
            <span className="chip hud-buffer-chip">
              {strokeCount} {strokeCount === 1 ? "stroke" : "strokes"} · buffer ready
            </span>
          )}
        </div>
      </div>
    );
  }
);

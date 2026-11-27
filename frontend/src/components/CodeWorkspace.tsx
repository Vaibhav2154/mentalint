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
import type { WorkspaceSnapshotHandle } from "./TelemetryCanvas";
import type { ThemeMode } from "./WorkspaceHeader";

interface CodeWorkspaceProps {
  problem: ProblemDefinition;
  theme: ThemeMode;
  onEmitEvent: (
    eventType: TelemetryEventType,
    payload: TelemetryPayload,
    options?: { immediateFlush?: boolean }
  ) => void;
}

const HESITATION_THRESHOLD_MS = 3_000;

function computeDiffSummary(prev: string, next: string): {
  lineNumber: number;
  deletedSnippet: string;
  deltaChars: number;
} {
  let start = 0;
  const minLen = Math.min(prev.length, next.length);
  while (start < minLen && prev[start] === next[start]) {
    start += 1;
  }

  let prevEnd = prev.length;
  let nextEnd = next.length;
  while (prevEnd > start && nextEnd > start && prev[prevEnd - 1] === next[nextEnd - 1]) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  const lineNumber = prev.slice(0, start).split("\n").length;
  const deletedSnippet = prev.slice(start, prevEnd);
  return {
    lineNumber,
    deletedSnippet,
    deltaChars: next.length - prev.length,
  };
}

function renderCodeToJpegB64(code: string, theme: ThemeMode, title: string): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 460;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const isDark = theme === "dark";
  ctx.fillStyle = isDark ? "#0b1222" : "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header strip
  ctx.fillStyle = isDark ? "#151f32" : "#fafafa";
  ctx.fillRect(0, 0, canvas.width, 36);
  ctx.strokeStyle = isDark ? "#1e293b" : "#e5e5e5";
  ctx.beginPath();
  ctx.moveTo(0, 36);
  ctx.lineTo(canvas.width, 36);
  ctx.stroke();

  ctx.fillStyle = isDark ? "#94a3b8" : "#525252";
  ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`swap.c — ${title}`, 16, 22);

  // Lines
  const lines = code.split("\n").slice(0, 18);
  ctx.font = "13.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  lines.forEach((line, idx) => {
    const y = 64 + idx * 21;
    ctx.fillStyle = isDark ? "#475569" : "#a3a3a3";
    ctx.textAlign = "right";
    ctx.fillText(String(idx + 1), 36, y);
    ctx.fillStyle = isDark ? "#e2e8f0" : "#171717";
    ctx.textAlign = "left";
    ctx.fillText(line.slice(0, 74), 48, y);
  });

  const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export const CodeWorkspace = forwardRef<WorkspaceSnapshotHandle, CodeWorkspaceProps>(
  function CodeWorkspace({ problem, theme, onEmitEvent }, ref) {
    const starter = problem.starter_code ?? "";
    const [code, setCode] = useState<string>(starter);
    const [idleSeconds, setIdleSeconds] = useState<number>(0);
    const [lastDeleted, setLastDeleted] = useState<string | null>(null);

    const codeRef = useRef<string>(starter);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const gutterRef = useRef<HTMLDivElement | null>(null);

    const lastActivityMsRef = useRef<number>(0);
    const firstEditMsRef = useRef<number>(0);
    const pauseLoggedRef = useRef<boolean>(false);
    const lastPauseDurationMsRef = useRef<number>(0);
    const lastSnapshotRef = useRef<string | null>(null);

    const captureSnapshotB64 = useCallback(() => {
      return renderCodeToJpegB64(codeRef.current, theme, problem.title);
    }, [problem.title, theme]);

    useImperativeHandle(
      ref,
      () => ({
        captureSnapshotB64,
      }),
      [captureSnapshotB64]
    );

    // Reset when problem changes
    useEffect(() => {
      const nextStarter = problem.starter_code ?? "";
      setCode(nextStarter);
      codeRef.current = nextStarter;
      setIdleSeconds(0);
      setLastDeleted(null);
      lastActivityMsRef.current = 0;
      firstEditMsRef.current = 0;
      pauseLoggedRef.current = false;
      lastPauseDurationMsRef.current = 0;
      lastSnapshotRef.current = renderCodeToJpegB64(nextStarter, theme, problem.title);
    }, [problem.id, problem.starter_code, problem.title, theme]);

    // Hesitation pause timer (>3000ms after >=1 edit)
    useEffect(() => {
      const id = window.setInterval(() => {
        if (lastActivityMsRef.current === 0) return;
        const idleMs = Date.now() - lastActivityMsRef.current;
        setIdleSeconds(idleMs >= 1_500 ? Number((idleMs / 1000).toFixed(1)) : 0);
        if (idleMs >= HESITATION_THRESHOLD_MS) {
          lastPauseDurationMsRef.current = idleMs;
          if (!pauseLoggedRef.current) {
            pauseLoggedRef.current = true;
            onEmitEvent("hesitation_pause", {
              preceding_pause_ms: idleMs,
              active_mode: "code",
              line_count: codeRef.current.split("\n").length,
            });
          }
        }
      }, 250);
      return () => window.clearInterval(id);
    }, [onEmitEvent]);

    const handleCodeChange = (nextValue: string) => {
      const prevValue = codeRef.current;
      const now = Date.now();
      if (firstEditMsRef.current === 0) {
        firstEditMsRef.current = now;
      }

      const precedingPauseMs = Math.max(
        lastPauseDurationMsRef.current,
        lastActivityMsRef.current > 0 ? now - lastActivityMsRef.current : 0
      );

      const { lineNumber, deletedSnippet, deltaChars } = computeDiffSummary(prevValue, nextValue);
      const snapshotBefore =
        lastSnapshotRef.current ?? renderCodeToJpegB64(prevValue, theme, problem.title) ?? undefined;

      setCode(nextValue);
      codeRef.current = nextValue;

      const snapshotAfter = renderCodeToJpegB64(nextValue, theme, problem.title) ?? undefined;
      lastSnapshotRef.current = snapshotAfter ?? null;

      if (deletedSnippet.length > 0 && deltaChars < 0) {
        const cleanSnippet = deletedSnippet.replace(/\s+/g, " ").trim();
        setLastDeleted(cleanSnippet || `${deletedSnippet.length} chars`);
        onEmitEvent(
          "code_delete",
          {
            deleted_snippet: deletedSnippet,
            line_number: lineNumber,
            preceding_pause_ms: precedingPauseMs,
            code_before: prevValue,
            code_after: nextValue,
            snapshot_before_b64: snapshotBefore,
            snapshot_after_b64: snapshotAfter,
          },
          { immediateFlush: true }
        );
      } else if (deltaChars !== 0) {
        onEmitEvent("code_edit", {
          line_number: lineNumber,
          delta_chars: deltaChars,
          code_snapshot: nextValue,
          preceding_pause_ms: precedingPauseMs,
        });
      }

      lastActivityMsRef.current = now;
      pauseLoggedRef.current = false;
      lastPauseDurationMsRef.current = 0;
      setIdleSeconds(0);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Tab") {
        e.preventDefault();
        const el = e.currentTarget;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const updated = `${code.slice(0, start)}    ${code.slice(end)}`;
        handleCodeChange(updated);
        window.requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = start + 4;
            textareaRef.current.selectionEnd = start + 4;
          }
        });
      }
    };

    const handleScroll = () => {
      if (textareaRef.current && gutterRef.current) {
        gutterRef.current.scrollTop = textareaRef.current.scrollTop;
      }
    };

    const handleResetCode = () => {
      handleCodeChange(problem.starter_code ?? "");
      setLastDeleted(null);
    };

    const lineCount = Math.max(14, code.split("\n").length);

    return (
      <div className="code-stage">
        <div className="code-toolbar">
          <div className="code-toolbar-left">
            <span className="code-filename">swap.c</span>
            <span className="chip">C99 · UTF-8</span>
          </div>
          <div className="code-toolbar-right">
            {idleSeconds >= 1.5 && (
              <span className={idleSeconds >= 3.0 ? "chip chip-amber" : "chip"}>
                ⏱ {idleSeconds.toFixed(1)}s {idleSeconds >= 3.0 ? "pause" : "idle"}
              </span>
            )}
            {lastDeleted && (
              <span className="chip chip-coral" title={`Deleted: ${lastDeleted}`}>
                deleted: {lastDeleted.slice(0, 18)}
              </span>
            )}
            <button type="button" className="tool-btn" onClick={handleResetCode}>
              ↺ Reset Code
            </button>
          </div>
        </div>

        <div className="code-editor-shell">
          <div className="code-gutter" ref={gutterRef} aria-hidden="true">
            {Array.from({ length: lineCount }, (_, idx) => (
              <div key={idx} className="code-gutter-num">
                {idx + 1}
              </div>
            ))}
          </div>
          <textarea
            ref={textareaRef}
            className="code-textarea"
            value={code}
            onChange={(e) => handleCodeChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onScroll={handleScroll}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            aria-label="C source code editor"
          />
        </div>
      </div>
    );
  }
);

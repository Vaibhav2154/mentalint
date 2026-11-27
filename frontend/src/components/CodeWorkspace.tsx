import { cpp } from "@codemirror/lang-cpp";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CodeLanguage, ProblemDefinition } from "../types/problem";
import type { TelemetryEventType, TelemetryPayload } from "../types/telemetry";
import type { WorkspaceSnapshotHandle } from "./TelemetryCanvas";
import type { ThemeMode } from "./WorkspaceHeader";

interface CodeWorkspaceProps {
  problem: ProblemDefinition;
  language: CodeLanguage;
  onChangeLanguage: (lang: CodeLanguage) => void;
  theme: ThemeMode;
  onEmitEvent: (
    eventType: TelemetryEventType,
    payload: TelemetryPayload,
    options?: { immediateFlush?: boolean }
  ) => void;
}

const HESITATION_THRESHOLD_MS = 3_000;

const LANGUAGE_META: Record<CodeLanguage, { label: string; filename: string }> = {
  python: { label: "Python 3", filename: "solution.py" },
  cpp: { label: "C++17", filename: "solution.cpp" },
  javascript: { label: "JavaScript", filename: "solution.js" },
  c: { label: "C99", filename: "solution.c" },
};

const EDITOR_BASE_THEME = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "13.5px",
    fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  ".cm-scroller": {
    overflow: "auto",
    lineHeight: "1.65",
    paddingTop: "8px",
    paddingBottom: "12px",
  },
  ".cm-gutters": {
    borderRight: "1px solid rgba(163, 163, 163, 0.16)",
    paddingRight: "4px",
  },
  ".cm-activeLineGutter": {
    fontWeight: "700",
  },
  ".cm-cursor": {
    borderLeftColor: "#22c55e",
    borderLeftWidth: "2px",
  },
  "&.cm-focused": {
    outline: "none",
  },
});

const EDITOR_DARK_OVERRIDES = EditorView.theme(
  {
    "&": {
      backgroundColor: "#171717",
      color: "#f5f5f5",
    },
    ".cm-gutters": {
      backgroundColor: "#141414",
      color: "#737373",
      borderRight: "1px solid #262626",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(34, 197, 94, 0.08)",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "rgba(34, 197, 94, 0.14)",
      color: "#4ade80",
    },
    ".cm-selectionBackground, ::selection": {
      backgroundColor: "rgba(34, 197, 94, 0.24) !important",
    },
  },
  { dark: true }
);

const EDITOR_LIGHT_OVERRIDES = EditorView.theme({
  "&": {
    backgroundColor: "#fafafa",
    color: "#171717",
  },
  ".cm-gutters": {
    backgroundColor: "#f5f5f5",
    color: "#737373",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(22, 163, 74, 0.06)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "rgba(22, 163, 74, 0.12)",
    color: "#15803d",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "rgba(22, 163, 74, 0.18) !important",
  },
});

function getStarterForLanguage(problem: ProblemDefinition, lang: CodeLanguage): string {
  const byLang = problem.starter_code_by_lang;
  if (byLang && byLang[lang]) {
    return byLang[lang] as string;
  }
  if (problem.starter_code) {
    return problem.starter_code;
  }
  return `// ${problem.title}\n`;
}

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

function renderCodeToJpegB64(
  code: string,
  editorDark: boolean,
  title: string,
  filename: string
): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 460;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = editorDark ? "#171717" : "#fafafa";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = editorDark ? "#1c1c1c" : "#f0f0f0";
  ctx.fillRect(0, 0, canvas.width, 36);
  ctx.strokeStyle = editorDark ? "#262626" : "#e5e5e5";
  ctx.beginPath();
  ctx.moveTo(0, 36);
  ctx.lineTo(canvas.width, 36);
  ctx.stroke();

  ctx.fillStyle = editorDark ? "#4ade80" : "#15803d";
  ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(`● ${filename} — ${title}`, 16, 22);

  const lines = code.split("\n").slice(0, 18);
  ctx.font = "13.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  lines.forEach((line, idx) => {
    const y = 64 + idx * 21;
    ctx.fillStyle = editorDark ? "#737373" : "#a3a3a3";
    ctx.textAlign = "right";
    ctx.fillText(String(idx + 1), 36, y);
    ctx.fillStyle = editorDark ? "#f5f5f5" : "#171717";
    ctx.textAlign = "left";
    ctx.fillText(line.slice(0, 74), 48, y);
  });

  const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export const CodeWorkspace = forwardRef<WorkspaceSnapshotHandle, CodeWorkspaceProps>(
  function CodeWorkspace({ problem, language, onChangeLanguage, theme, onEmitEvent }, ref) {
    const initialCode = getStarterForLanguage(problem, language);
    const [code, setCode] = useState<string>(initialCode);
    const [editorTheme, setEditorTheme] = useState<"dark" | "light">("dark");
    const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
    const [idleSeconds, setIdleSeconds] = useState<number>(0);
    const [lastDeleted, setLastDeleted] = useState<string | null>(null);

    const codeRef = useRef<string>(initialCode);
    const lastActivityMsRef = useRef<number>(0);
    const pauseLoggedRef = useRef<boolean>(false);
    const lastPauseDurationMsRef = useRef<number>(0);
    const lastSnapshotRef = useRef<string | null>(null);

    const isEditorDark = theme === "dark" || editorTheme === "dark";

    const filename =
      problem.id === "cs-c-pointer-swap" && language === "c"
        ? "swap.c"
        : LANGUAGE_META[language].filename;

    const availableLanguages: CodeLanguage[] = problem.starter_code_by_lang
      ? (Object.keys(problem.starter_code_by_lang) as CodeLanguage[])
      : ["python", "cpp", "javascript", "c"];

    const extensions = useMemo(() => {
      const langExt = (() => {
        switch (language) {
          case "python":
            return python();
          case "javascript":
            return javascript();
          case "cpp":
          case "c":
            return cpp();
        }
      })();
      return isEditorDark
        ? [langExt, oneDark, EDITOR_BASE_THEME, EDITOR_DARK_OVERRIDES]
        : [langExt, EDITOR_BASE_THEME, EDITOR_LIGHT_OVERRIDES];
    }, [isEditorDark, language]);

    const captureSnapshotB64 = useCallback(() => {
      return renderCodeToJpegB64(codeRef.current, isEditorDark, problem.title, filename);
    }, [filename, isEditorDark, problem.title]);

    useImperativeHandle(
      ref,
      () => ({
        captureSnapshotB64,
      }),
      [captureSnapshotB64]
    );

    // Reset editor when problem or language changes
    useEffect(() => {
      const nextStarter = getStarterForLanguage(problem, language);
      setCode(nextStarter);
      codeRef.current = nextStarter;
      setCursorPos({ line: 1, col: 1 });
      setIdleSeconds(0);
      setLastDeleted(null);
      lastActivityMsRef.current = 0;
      pauseLoggedRef.current = false;
      lastPauseDurationMsRef.current = 0;
      lastSnapshotRef.current = renderCodeToJpegB64(
        nextStarter,
        isEditorDark,
        problem.title,
        filename
      );
    }, [problem, language, filename, isEditorDark]);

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

    const handleCodeChange = useCallback(
      (nextValue: string) => {
        const prevValue = codeRef.current;
        if (nextValue === prevValue) return;

        const now = Date.now();
        const precedingPauseMs = Math.max(
          lastPauseDurationMsRef.current,
          lastActivityMsRef.current > 0 ? now - lastActivityMsRef.current : 0
        );

        const { lineNumber, deletedSnippet, deltaChars } = computeDiffSummary(prevValue, nextValue);
        const snapshotBefore =
          lastSnapshotRef.current ??
          renderCodeToJpegB64(prevValue, isEditorDark, problem.title, filename) ??
          undefined;

        setCode(nextValue);
        codeRef.current = nextValue;

        const snapshotAfter =
          renderCodeToJpegB64(nextValue, isEditorDark, problem.title, filename) ?? undefined;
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
      },
      [filename, isEditorDark, onEmitEvent, problem.title]
    );

    const handleViewUpdate = useCallback((update: ViewUpdate) => {
      if (update.selectionSet || update.docChanged) {
        const head = update.state.selection.main.head;
        const lineObj = update.state.doc.lineAt(head);
        setCursorPos({ line: lineObj.number, col: head - lineObj.from + 1 });
      }
    }, []);

    const handleResetCode = () => {
      handleCodeChange(getStarterForLanguage(problem, language));
      setLastDeleted(null);
    };

    return (
      <div className={isEditorDark ? "code-stage ide-dark" : "code-stage ide-light"}>
        <div className="code-toolbar">
          <div className="code-toolbar-left">
            <span className="code-file-tab">
              <span className="code-file-dot" aria-hidden="true" />
              <span className="code-filename">{filename}</span>
            </span>
            <select
              className="code-lang-select"
              value={language}
              onChange={(e) => onChangeLanguage(e.target.value as CodeLanguage)}
              aria-label="Programming language"
            >
              {availableLanguages.map((lang) => (
                <option key={lang} value={lang}>
                  {LANGUAGE_META[lang]?.label ?? lang}
                </option>
              ))}
            </select>
            <span className="code-cursor-meta">
              Ln {cursorPos.line}, Col {cursorPos.col}
            </span>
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
            {theme === "light" && (
              <button
                type="button"
                className="code-action-btn"
                onClick={() => setEditorTheme((t) => (t === "dark" ? "light" : "dark"))}
                title="Toggle Code Editor dark/light surface"
              >
                {editorTheme === "dark" ? "☀ Light Editor" : "☾ Dark Editor"}
              </button>
            )}
            <button type="button" className="code-action-btn" onClick={handleResetCode}>
              ↺ Reset
            </button>
          </div>
        </div>

        <div className="code-cm-wrapper">
          <CodeMirror
            value={code}
            height="100%"
            theme={isEditorDark ? "none" : "light"}
            extensions={extensions}
            onChange={handleCodeChange}
            onUpdate={handleViewUpdate}
            basicSetup={{
              lineNumbers: true,
              highlightActiveLineGutter: true,
              highlightActiveLine: true,
              foldGutter: true,
              dropCursor: true,
              allowMultipleSelections: true,
              indentOnInput: true,
              bracketMatching: true,
              closeBrackets: true,
              autocompletion: true,
              highlightSelectionMatches: true,
              tabSize: 4,
            }}
          />
        </div>
      </div>
    );
  }
);

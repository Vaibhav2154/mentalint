import { useEffect, useMemo, useRef, useState } from "react";
import type { DifficultyLevel, ProblemDefinition } from "../types/problem";

interface ProblemBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  problems: ProblemDefinition[];
  activeProblemId: string;
  solvedMap: Record<string, "practiced" | "mastered">;
  onToggleSolved: (problemId: string) => void;
  onSelectProblem: (problem: ProblemDefinition) => void;
}

const DOMAIN_TABS = [
  { id: "DSA", label: "DSA Sheet" },
  { id: "Physics", label: "Physics" },
  { id: "Computer Science", label: "Systems (C)" },
  { id: "Freeform", label: "Freeform" },
  { id: "All", label: "All Problems" },
] as const;

const DSA_SHEETS = ["All", "Blind 75", "NeetCode 150", "Striver SDE"] as const;
const DIFFICULTIES: Array<"All" | DifficultyLevel> = ["All", "Easy", "Medium", "Hard"];

export function ProblemBrowserModal({
  isOpen,
  onClose,
  problems,
  activeProblemId,
  solvedMap,
  onToggleSolved,
  onSelectProblem,
}: ProblemBrowserModalProps) {
  const [domain, setDomain] = useState<string>("DSA");
  const [sheet, setSheet] = useState<string>("All");
  const [difficulty, setDifficulty] = useState<"All" | DifficultyLevel>("All");
  const [selectedPattern, setSelectedPattern] = useState<string>("All");
  const [query, setQuery] = useState<string>("");
  const [collapsedPatterns, setCollapsedPatterns] = useState<Record<string, boolean>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const domainScoped = useMemo(() => {
    if (domain === "All") return problems;
    return problems.filter((p) => p.domain.toLowerCase() === domain.toLowerCase());
  }, [domain, problems]);

  const sheetScoped = useMemo(() => {
    if (domain !== "DSA" || sheet === "All") return domainScoped;
    return domainScoped.filter((p) => (p.sheet_tags ?? []).includes(sheet));
  }, [domain, domainScoped, sheet]);

  // Pattern facet list with total & solved counts for the sidebar rail
  const patternFacets = useMemo(() => {
    const order: string[] = [];
    const totals = new Map<string, number>();
    const done = new Map<string, number>();
    for (const p of sheetScoped) {
      const pat = p.pattern || "General";
      if (!totals.has(pat)) order.push(pat);
      totals.set(pat, (totals.get(pat) ?? 0) + 1);
      if (solvedMap[p.id]) {
        done.set(pat, (done.get(pat) ?? 0) + 1);
      }
    }
    return order.map((name) => ({
      name,
      total: totals.get(name) ?? 0,
      done: done.get(name) ?? 0,
    }));
  }, [sheetScoped, solvedMap]);

  const filteredProblems = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, "");
    return sheetScoped.filter((p) => {
      if (selectedPattern !== "All" && (p.pattern || "General") !== selectedPattern) {
        return false;
      }
      if (difficulty !== "All" && p.difficulty !== difficulty) {
        return false;
      }
      if (!q) return true;
      const hay = [
        p.leetcode_number != null ? String(p.leetcode_number) : "",
        p.title,
        p.id,
        p.pattern ?? "",
        p.domain,
        (p.sheet_tags ?? []).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [difficulty, query, selectedPattern, sheetScoped]);

  // Group filtered problems by pattern (DSA Sheet accordion view)
  const groupedByPattern = useMemo(() => {
    const map = new Map<string, ProblemDefinition[]>();
    for (const p of filteredProblems) {
      const pat = p.pattern || "General";
      const list = map.get(pat);
      if (list) list.push(p);
      else map.set(pat, [p]);
    }
    return Array.from(map.entries());
  }, [filteredProblems]);

  if (!isOpen) return null;

  const totalInScope = sheetScoped.length;
  const solvedInScope = sheetScoped.filter((p) => Boolean(solvedMap[p.id])).length;

  const handleDomainChange = (nextDomain: string) => {
    setDomain(nextDomain);
    setSelectedPattern("All");
    if (nextDomain !== "DSA") setSheet("All");
  };

  const togglePatternCollapse = (pat: string) => {
    setCollapsedPatterns((prev) => ({ ...prev, [pat]: !prev[pat] }));
  };

  return (
    <div
      className="pb-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Mentalint Problem & DSA Sheet Browser"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pb-modal">
        {/* Top Modal Header */}
        <div className="pb-header">
          <div className="pb-header-left">
            <h2 className="pb-title">Problem Library &amp; DSA Sheet</h2>
            <span className="chip chip-green">
              {solvedInScope} / {totalInScope} Practiced
            </span>
          </div>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Close problem browser"
          >
            ✕
          </button>
        </div>

        {/* Domain Tabs + Sheet Presets + Search */}
        <div className="pb-controls">
          <div className="pb-domain-row">
            <div className="pb-domain-tabs" role="tablist">
              {DOMAIN_TABS.map((t) => {
                const count =
                  t.id === "All"
                    ? problems.length
                    : problems.filter((p) => p.domain.toLowerCase() === t.id.toLowerCase()).length;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={domain === t.id}
                    className={domain === t.id ? "pb-domain-tab active" : "pb-domain-tab"}
                    onClick={() => handleDomainChange(t.id)}
                  >
                    {t.label} <span className="pb-tab-count">{count}</span>
                  </button>
                );
              })}
            </div>

            {domain === "DSA" && (
              <div className="pb-sheet-pills" aria-label="DSA Sheet filter">
                {DSA_SHEETS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={sheet === s ? "pb-pill active" : "pb-pill"}
                    onClick={() => {
                      setSheet(s);
                      setSelectedPattern("All");
                    }}
                  >
                    {s === "All" ? "All Sheets" : s}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="pb-search-row">
            <div className="pb-search-box">
              <span className="pb-search-icon" aria-hidden="true">
                ⌕
              </span>
              <input
                ref={searchInputRef}
                type="search"
                className="pb-search-input"
                placeholder="Search by #number (e.g. 146), title, or pattern..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="pb-clear-q"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="pb-diff-pills" aria-label="Difficulty filter">
              {DIFFICULTIES.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={
                    difficulty === d
                      ? `pb-diff-pill active diff-${d.toLowerCase()}`
                      : `pb-diff-pill diff-${d.toLowerCase()}`
                  }
                  onClick={() => setDifficulty(d)}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Two-Column Body: Pattern Rail (left) + Grouped DSA Sheet Accordion (right) */}
        <div className="pb-body">
          <aside className="pb-pattern-rail" aria-label="Pattern Categories">
            <div className="pb-rail-title">Patterns ({patternFacets.length})</div>
            <button
              type="button"
              className={selectedPattern === "All" ? "pb-pattern-btn active" : "pb-pattern-btn"}
              onClick={() => setSelectedPattern("All")}
            >
              <span>All Patterns</span>
              <span className="pb-pattern-meta">{sheetScoped.length}</span>
            </button>
            {patternFacets.map((pf) => (
              <button
                key={pf.name}
                type="button"
                className={selectedPattern === pf.name ? "pb-pattern-btn active" : "pb-pattern-btn"}
                onClick={() => setSelectedPattern(pf.name)}
              >
                <span className="pb-pattern-name">{pf.name}</span>
                <span className="pb-pattern-meta">
                  {pf.done > 0 ? `${pf.done}/${pf.total}` : pf.total}
                </span>
              </button>
            ))}
          </aside>

          <div className="pb-sheet-list">
            {groupedByPattern.length === 0 ? (
              <div className="pb-empty">
                No problems match your filters. Try clearing the search or switching sheets.
              </div>
            ) : (
              groupedByPattern.map(([patternName, list]) => {
                const isCollapsed = Boolean(collapsedPatterns[patternName]) && !query;
                const patSolved = list.filter((p) => Boolean(solvedMap[p.id])).length;
                const pct = Math.round((patSolved / list.length) * 100);
                return (
                  <section key={patternName} className="pb-group">
                    <button
                      type="button"
                      className="pb-group-hdr"
                      onClick={() => togglePatternCollapse(patternName)}
                      aria-expanded={!isCollapsed}
                    >
                      <div className="pb-group-left">
                        <span className="pb-chevron">{isCollapsed ? "▸" : "▾"}</span>
                        <span className="pb-group-name">{patternName}</span>
                        <span className="pb-group-count">
                          {patSolved} / {list.length}
                        </span>
                      </div>
                      <div className="pb-group-bar" aria-hidden="true">
                        <div className="pb-group-bar-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className="pb-rows">
                        {list.map((p) => {
                          const isCurrent = p.id === activeProblemId;
                          const isDone = Boolean(solvedMap[p.id]);
                          const diffClass = (p.difficulty || "Medium").toLowerCase();
                          return (
                            <div
                              key={p.id}
                              className={isCurrent ? "pb-row current" : "pb-row"}
                            >
                              <button
                                type="button"
                                className={isDone ? "pb-check done" : "pb-check"}
                                onClick={() => onToggleSolved(p.id)}
                                title={isDone ? "Marked practiced" : "Mark practiced"}
                                aria-label={`Mark ${p.title} as practiced`}
                              >
                                {isDone ? "✓" : ""}
                              </button>

                              <button
                                type="button"
                                className="pb-row-main"
                                onClick={() => {
                                  onSelectProblem(p);
                                  onClose();
                                }}
                              >
                                <div className="pb-row-title-line">
                                  {p.leetcode_number != null && (
                                    <span className="pb-lc-num">#{p.leetcode_number}</span>
                                  )}
                                  <span className="pb-row-title">{p.title}</span>
                                  {isCurrent && (
                                    <span className="chip chip-green pb-active-chip">Active</span>
                                  )}
                                </div>
                                <div className="pb-row-sub">{p.prompt}</div>
                              </button>

                              <div className="pb-row-right">
                                {p.difficulty && (
                                  <span className={`pb-diff-badge diff-${diffClass}`}>
                                    {p.difficulty}
                                  </span>
                                )}
                                {p.external_url && (
                                  <a
                                    href={p.external_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="pb-ext-link"
                                    title="Open on LeetCode"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    ↗
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

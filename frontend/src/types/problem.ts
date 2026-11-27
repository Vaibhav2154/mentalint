export type ProblemId = string;

export type WorkspaceMode = "canvas" | "code";
export type DifficultyLevel = "Easy" | "Medium" | "Hard";
export type CodeLanguage = "python" | "cpp" | "javascript" | "c";

export interface ProblemDefinition {
  id: ProblemId;
  leetcode_number?: number | null;
  slug?: string | null;
  domain: string;
  mode: WorkspaceMode;
  title: string;
  difficulty?: DifficultyLevel | null;
  pattern?: string | null;
  pattern_slug?: string | null;
  sheet_tags?: string[];
  prompt: string;
  starter_code?: string | null;
  starter_code_by_lang?: Partial<Record<CodeLanguage, string>> | null;
  starter_labels?: string[] | null;
  target_misconception: string;
  demo_hint: string;
  external_url?: string | null;
}

export interface ProblemListResponse {
  total: number;
  limit: number;
  offset: number;
  items: ProblemDefinition[];
}

export interface FacetCount {
  name: string;
  count: number;
}

export interface PatternFacetCount {
  name: string;
  slug: string;
  count: number;
}

export interface ProblemFacetsResponse {
  total: number;
  domains: FacetCount[];
  patterns: PatternFacetCount[];
  difficulties: FacetCount[];
  sheets: FacetCount[];
}

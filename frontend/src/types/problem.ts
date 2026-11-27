export type ProblemId =
  | "physics-freefall"
  | "physics-incline"
  | "cs-c-pointer-swap"
  | "freeform";

export type WorkspaceMode = "canvas" | "code";

export interface ProblemDefinition {
  id: ProblemId;
  domain: "Physics" | "Computer Science" | "Freeform";
  mode: WorkspaceMode;
  title: string;
  prompt: string;
  starter_code?: string;
  starter_labels?: string[];
  target_misconception: string;
  demo_hint: string;
}

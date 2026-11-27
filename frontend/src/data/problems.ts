import type { ProblemDefinition, ProblemId } from "../types/problem";

export const PROBLEMS: ProblemDefinition[] = [
  {
    id: "physics-freefall",
    domain: "Physics",
    mode: "canvas",
    title: "Free-Fall in a Vacuum",
    prompt:
      "Two solid spheres (1 kg and 10 kg) are released simultaneously from rest at height h = 20 m inside an evacuated chamber (no air). Draw the velocity vectors for both spheres 1 second after release.",
    starter_labels: ["1 kg", "10 kg", "h = 20 m (Vacuum)"],
    target_misconception:
      "Heavier objects fall faster because gravity pulls harder on them (forgetting inertial mass cancels: a = F/m = mg/m = g).",
    demo_hint:
      "Draw two equal downward arrows under 1 kg and 10 kg, wait >3s, then erase the 1 kg arrow and draw a shorter one to trigger the vacuum-drop counter-example.",
  },
  {
    id: "physics-incline",
    domain: "Physics",
    mode: "canvas",
    title: "Free-Body Diagram on a Frictionless Incline",
    prompt:
      "A block of mass m slides down a frictionless ramp inclined at angle θ = 30°. Draw all real forces acting on the block.",
    starter_labels: ["m", "θ = 30°", "Frictionless Ramp"],
    target_misconception:
      "Drawing the normal force vertically upward (opposing mg) instead of perpendicular to the ramp surface, or adding a phantom 'force of motion' arrow down the slope.",
    demo_hint:
      "Draw gravity (mg) straight down and normal force perpendicular to the ramp, wait >3s, then erase the normal arrow and draw it straight up to trigger the incline force visualizer.",
  },
  {
    id: "cs-c-pointer-swap",
    domain: "Computer Science",
    mode: "code",
    title: "C Pass-by-Value vs. Pointer Swap",
    prompt:
      "Complete swap() in C so calling it from main() exchanges the values of x and y (Expected output: x=25 y=10).",
    starter_code: `#include <stdio.h>

void swap(/* TODO: parameters */) {
    // TODO: swap values
}

int main(void) {
    int x = 10, y = 25;
    swap(/* TODO */);
    printf("x=%d y=%d\\n", x, y); // Expected: x=25 y=10
    return 0;
}
`,
    target_misconception:
      "Writing void swap(int a, int b) expecting assignments to local copies a and b inside swap() to modify x and y in main().",
    demo_hint:
      "Type 'int *a, int *b' inside swap(), pause >3s, then delete the pointer syntax and write pass-by-value 'int a, int b' to trigger the C stack-frame memory visualizer.",
  },
  {
    id: "freeform",
    domain: "Freeform",
    mode: "canvas",
    title: "Freeform Canvas Workspace",
    prompt:
      "Sketch any physics diagram, graph, or conceptual model. Mentalint watches for hesitation pauses and erasures to synthesize a tailored counter-example.",
    starter_labels: ["Freeform Sandbox"],
    target_misconception:
      "Inferred dynamically from workspace strokes, pauses, erasures, and verbal context.",
    demo_hint:
      "Sketch an initial relationship, pause >3s, erase a part of your sketch, or click 'Debug Misconception Now' to test synthesis on any custom diagram.",
  },
];

export const PROBLEM_MAP: Record<ProblemId, ProblemDefinition> = Object.fromEntries(
  PROBLEMS.map((p) => [p.id, p])
) as Record<ProblemId, ProblemDefinition>;

export function getProblemById(id: ProblemId): ProblemDefinition {
  return PROBLEM_MAP[id] ?? PROBLEMS[0];
}

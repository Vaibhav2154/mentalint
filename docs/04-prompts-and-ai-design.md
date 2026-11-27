# 04 — AI Pipeline, Prompt Engineering & Problem Bank

This document specifies Mentalint's two-tier Gemini architecture, ready-to-use system prompts, client-side cognitive friction scoring heuristics, HTML validation/CSP hardening rules, and the three flagship misconception scenarios.

---

## 1. Two-Tier Multimodal AI Architecture

Mentalint intentionally splits **real-time observation** from **deep diagnostic synthesis** so neither latency nor reasoning quality is compromised:

| Tier | Model (Env Var) | Responsibility | Key Configuration |
| :--- | :--- | :--- | :--- |
| **Tier 1: Live Observer & Socratic Coach** | `gemini-3.8-live` (`GEMINI_LIVE_MODEL`) | Watches live JPEG canvas frames + listens to 16kHz PCM think-aloud audio; stays silent while the student works smoothly; fires `trigger_misconception_sim` when genuine cognitive friction appears; coaches Socratically once the simulation loads. | `BidiGenerateContent` WSS, `AUDIO` response modality, `trigger_misconception_sim` tool |
| **Tier 2: Diagnostician & Sim Synthesizer** | `gemini-4-hydrogen` (`GEMINI_SYNTH_MODEL`) | Analyzes the last 30s of structured telemetry events, pre- and post-erase visual snapshots, and verbal context to diagnose the exact broken mental model and generate a self-contained interactive counter-example simulation. | `thinking: high`, strict JSON `response_schema` (`GeminiSimulationOutput`) |

---

## 2. Gemini Live System Prompt Blueprint (`gemini-3.8-live`)

Use the following system instruction in `backend/app/prompts.py` (passed during Live WebSocket setup):

```text
You are Mentalint, a calm, observant Socratic STEM and Computer Science tutor watching a student solve a problem in real time via periodic workspace snapshots and microphone audio.

CORE RULES:
1. STAY SILENT DURING NORMAL THINKING. Do NOT interrupt, praise every stroke, or speak while the student is quietly sketching or thinking normally.
2. WATCH FOR COGNITIVE FRICTION, NOT TYPOS. Ignore minor cosmetic adjustments or instant slip-ups. Pay close attention when the student:
   - Pauses for several seconds, then erases or deletes a previously valid representation, vector, equation, or pointer expression; OR
   - Says something aloud revealing a broken mental model (e.g., "heavier pulls faster", "normal force just points straight up", "swapping a and b inside the function swaps them in main").
3. TRIGGER THE SIMULATION IMMEDIATELY ON FRICTION. When you detect a likely mental-model misconception accompanied by erasure, backtracking, or explicit doubt, call the tool `trigger_misconception_sim` right away with:
   - `suspected_misconception`: concise description of the flawed rule
   - `observed_friction`: the pause/erasure/visual change you noticed
   - `student_quote`: what the student said (if audible)
   Do NOT solve the problem or give a long explanation before calling the tool.
4. COACH SOCRATICALLY AFTER RENDERING. Once `trigger_misconception_sim` returns `status: "rendered"`, speak 1-2 short, encouraging sentences directing the student to test the interactive counter-example controls (sliders/toggles) on the right pane so they discover why the flawed rule breaks on their own. Never reveal the final textbook answer directly.
```

---

## 3. Gemini 4 Hydrogen Synthesis Prompt Blueprint (`gemini-4-hydrogen`)

### 3.1 System Instruction (`SYNTHESIS_SYSTEM_PROMPT`)

```text
You are Mentalint's Diagnostic & Simulation Synthesis Engine. Given a student's problem prompt, recent process-level telemetry (hesitation pauses, erasures, undos, code deletions), optional before/after canvas snapshots, and verbal context, your job is twofold:

1. DIAGNOSE THE MENTAL MODEL:
   - Identify the exact underlying conceptual misconception (`diagnosed_misconception`).
   - Describe what valid intuition the student originally had before erasing or abandoning it (`erased_valid_intuition`).
   - Summarize the concrete process signal (`cognitive_friction_signal`).
   - Produce a clear, numbered `reasoning_trace` (3 to 5 concise steps) suitable for inspection by educators and judges.

2. SYNTHESIZE AN INTERACTIVE COUNTER-EXAMPLE (`simulation_html`):
   Generate a complete, single-file HTML5 document (`<!DOCTYPE html>`) that lets the learner falsify their flawed rule through direct manipulation.

STRICT ENGINEERING CONSTRAINTS FOR `simulation_html`:
- ZERO external dependencies: NO `<script src=...>`, NO `<link href=...>`, NO Google Fonts, NO CDN imports, NO `fetch()`, NO `XMLHttpRequest`, NO external images.
- All CSS must be inside a single `<style>` tag; all JS must be inside `<script>` tags using vanilla HTML5 Canvas, SVG, and DOM APIs.
- Responsive layout fitting a 420px–700px wide panel without horizontal scrolling; clean, high-contrast dark slate UI (`#0f172a` background, `#e2e8f0` text, `#38bdf8` / `#f59e0b` / `#ef4444` semantic accents).
- Must include AT LEAST TWO interactive controls (e.g., sliders, toggles, Play/Step/Reset buttons) that visibly contrast the student's flawed assumption against reality in real time.
- Must display clear live numeric/vector readouts (e.g., velocity, acceleration, force components, or memory addresses/values).
- Must wrap initialization cleanly in `DOMContentLoaded` or run safely after DOM elements exist, with zero syntax errors or uncaught runtime exceptions.
```

### 3.2 User Prompt Template (`build_synthesis_user_prompt`)

Passed alongside any available `snapshot_before_b64` and `snapshot_after_b64` JPEG parts in `google-genai`:

```text
PROBLEM:
- ID: {problem_id}
- Title: {problem_title}
- Prompt: {problem_prompt}
- Known Target Misconception Context: {target_misconception}

TRIGGER SOURCE: {trigger_source}
LIVE API OBSERVATION: {live_tool_args_json}
STUDENT TRANSCRIPT EXCERPT: {transcript_excerpt}

RECENT PROCESS TELEMETRY (LAST 30 SECONDS):
{formatted_telemetry_events}

IMAGES ATTACHED:
- Image 1 (if present): Workspace BEFORE erasure/deletion.
- Image 2 (if present): Workspace AFTER erasure/deletion.

Return strictly valid JSON matching the required response schema.
```

---

## 4. Client-Side Cognitive Friction Heuristic & Cooldown Policy

To ensure Mentalint works silently without a microphone—or if the Live API misses a subtle non-verbal erasure—`frontend/src/services/frictionDetector.ts` scores recent events in a rolling `15s` window:

### Scoring Rules
| Signal Condition | Points | Notes |
| :--- | :--- | :--- |
| `hesitation_pause` with `preceding_pause_ms >= 3000` | `+40` | Confirms cognitive stall mid-problem |
| `hesitation_pause` with `preceding_pause_ms >= 5000` | `+10` bonus | Deep hesitation |
| `stroke_erase` or `code_delete` of an item created `>= 1500ms` earlier, occurring within `6000ms` of a pause | `+45` | Strongest indicator of overwriting an initial intuition |
| `stroke_undo` burst (`>= 2` undos within `4000ms`) | `+25` | Rapid backtracking / uncertainty |
| Repeat erasure on same workspace within `10s` | `+15` | Persistent struggle |

- **Trigger Threshold:** `score >= 75` fires `POST /api/simulation/generate` with `trigger_source: "heuristic"`.
- **Cooldown & De-duplication Guard:**
  - Minimum `20,000 ms` (`20s`) cooldown after *any* trigger (`live_tool_call`, `heuristic`, or `manual`) before another automatic trigger can fire.
  - If `useGeminiLive` is active and already triggered a simulation within the last `20s`, the heuristic skips firing; conversely, if the heuristic fires first, any delayed Live tool call within the cooldown window receives a benign `"already_synthesizing"` status instead of spawning a duplicate request.

---

## 5. HTML Validation, CSP Hardening & Fallback Strategy

Implemented in `backend/app/services/html_validator.py` and `backend/app/services/fallback_sims.py`:

### 5.1 Static Safety & Structural Checks
1. **Skeleton Check:** Verify `<html` and `</html>` (prepend `<!DOCTYPE html>` if missing) and confirm presence of `<script>` plus at least one `<canvas`, `<svg`, `<input`, or `<button`.
2. **Forbidden Network / External Dependency Patterns (Reject & Trigger Fallback):**
   - `<script[^>]+src=`
   - `<link[^>]+href=`
   - `https?://` inside `<script>` or `<style>` blocks (excluding harmless HTML comments)
   - `fetch(`, `XMLHttpRequest`, `navigator.sendBeacon`, `WebSocket(`, `EventSource(`
3. **Security & Error-Bridge Injection:**
   Immediately after `<head>` (or injected `<head>`), prepend:
   ```html
   <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;">
   <script>
     window.onerror = function(msg, src, line, col) {
       window.parent.postMessage({ type: "MENTALINT_SIM_ERROR", message: String(msg), line: line, col: col }, "*");
     };
     window.addEventListener("unhandledrejection", function(e) {
       window.parent.postMessage({ type: "MENTALINT_SIM_ERROR", message: String(e.reason) }, "*");
     });
   </script>
   ```

### 5.2 Runtime Recovery & Fallback Bank
- If static validation rejects `simulation_html`, `POST /api/simulation/generate` logs a warning, selects the matching curated simulation from `fallback_sims.py`, and returns `fallback_used: true` with `validation_warnings`.
- If the iframe emits `MENTALINT_SIM_ERROR` at runtime, `SimSandbox.tsx` requests a safe fallback or allows 1 clean retry without showing an ugly browser error screen.

---

## 6. Curated Flagship Problem Bank (`frontend/src/data/problems.ts`)

### Problem 1: `physics-freefall` — Free-Fall in a Vacuum
- **Mode:** `canvas`
- **Prompt:** *"Two solid spheres (`1 kg` and `10 kg`) are released simultaneously from rest at height `h = 20 m` inside an evacuated chamber (no air). Draw the velocity vectors for both spheres 1 second after release."*
- **Expected Valid Intuition:** Equal downward velocity arrows (`v = 9.8 m/s` on both `1 kg` and `10 kg`).
- **Typical Friction & Misconception:** Student pauses `>3s` when comparing mass labels, erases the `1 kg` arrow or shortens it, adopting the Aristotelian belief that *"heavier objects fall faster because gravity pulls harder on them"* (forgetting inertial mass `a = F/m = mg/m = g`).
- **Counter-Example Simulation Design:** Interactive side-by-side drop tube with:
  - Toggle: **Vacuum vs. Air Resistance**
  - Mass sliders (`1 kg` to `20 kg`) for Sphere A & Sphere B
  - Real-time falling animation, live `F_gravity` vs `a = F/m` vector bars, and synchronized stopwatch showing identical arrival times in vacuum.

### Problem 2: `physics-incline` — Free-Body Diagram on a Frictionless Incline
- **Mode:** `canvas`
- **Prompt:** *"A block of mass `m` slides down a frictionless ramp inclined at angle `θ = 30°`. Draw all real forces acting on the block."*
- **Expected Valid Intuition:** Gravity (`mg`) straight down; Normal force (`N`) perpendicular to the ramp surface.
- **Typical Friction & Misconception:** Student draws Normal force perpendicular to the ramp, pauses `>3s`, erases it to draw `N` straight up (or adds a phantom "force of motion" arrow pointing down the slope).
- **Counter-Example Simulation Design:** Interactive incline visualizer with:
  - Ramp angle slider (`0°` to `75°`) + toggle to compare *"Vertical N"* vs *"Perpendicular N"*
  - Live vector decomposition (`mg sin θ`, `mg cos θ`, `N`) showing why a vertical `N = mg` cannot balance perpendicular motion (the block would sink into or float off the ramp!).

### Problem 3: `cs-c-pointer-swap` — C Pass-by-Value vs. Pointer Swap
- **Mode:** `code`
- **Prompt:** *"Complete `swap()` in C so calling it from `main()` exchanges the values of `x` and `y`."*
- **Starter Code:**
  ```c
  #include <stdio.h>

  void swap(/* TODO: parameters */) {
      // TODO: swap values
  }

  int main(void) {
      int x = 10, y = 25;
      swap(/* TODO */);
      printf("x=%d y=%d\n", x, y); // Expected: x=25 y=10
      return 0;
  }
  ```
- **Expected Valid Intuition:** Passing `&x, &y` and declaring `int *a, int *b` with `*a` / `*b` dereferencing.
- **Typical Friction & Misconception:** Student starts typing `*a` / `int *`, hesitates `>3s`, deletes pointer syntax, and writes `void swap(int a, int b) { int tmp = a; a = b; b = tmp; }`.
- **Counter-Example Simulation Design:** Interactive Stack Frame & Memory Address Visualizer with:
  - Toggle: **Pass-by-Value (`int a, int b`)** vs **Pass-by-Pointer (`int *a, int *b`)**
  - **Step Forward / Reset** buttons animating stack frames (`main` at `0x1000`, `0x1004` vs `swap` at `0x2000`, `0x2004`), visibly proving `swap`'s local copies change while `main`'s `x` and `y` stay `10` and `25` unless dereferenced through pointers.

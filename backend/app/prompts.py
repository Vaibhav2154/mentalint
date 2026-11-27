"""
Mentalint AI prompt templates and tool declarations.

Contains:
- LIVE_SYSTEM_INSTRUCTION: System prompt for gemini-3.8-live Socratic observer.
- SYNTHESIS_SYSTEM_PROMPT: System prompt for gemini-4-hydrogen diagnostic synthesizer.
- trigger_misconception_sim tool declaration (Gemini Live BidiGenerateContent format).
- build_synthesis_user_prompt(): User prompt builder for the synthesis call.
"""

from __future__ import annotations

import json

# ---------------------------------------------------------------------------
# Tier 1 — Gemini Live observer system instruction
# ---------------------------------------------------------------------------

LIVE_SYSTEM_INSTRUCTION: str = """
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
""".strip()

# ---------------------------------------------------------------------------
# Tier 1 — trigger_misconception_sim tool declaration (passed in WSS setup)
# ---------------------------------------------------------------------------

TRIGGER_MISCONCEPTION_SIM_TOOL: dict = {
    "functionDeclarations": [
        {
            "name": "trigger_misconception_sim",
            "description": (
                "Invoke when the student hesitates and erases or replaces a valid conceptual step "
                "with a flawed rule, or expresses self-doubt rooted in a clear mental-model "
                "misconception."
            ),
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "suspected_misconception": {
                        "type": "STRING",
                        "description": "Concise statement of the flawed rule the student appears to be adopting.",
                    },
                    "observed_friction": {
                        "type": "STRING",
                        "description": "What pause, erasure, or visual change signaled the cognitive friction.",
                    },
                    "student_quote": {
                        "type": "STRING",
                        "description": "Verbatim or close paraphrase of what the student just said, if audible.",
                    },
                },
                "required": ["suspected_misconception", "observed_friction"],
            },
        }
    ]
}

# Full Live BidiGenerateContent setup payload template (populated at runtime)
def build_live_setup_payload(live_model: str) -> dict:
    """Return the BidiGenerateContent setup payload for a Gemini Live session."""
    return {
        "setup": {
            "model": f"models/{live_model}",
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {"voiceName": "Aoede"}
                    }
                },
            },
            "systemInstruction": {
                "parts": [{"text": LIVE_SYSTEM_INSTRUCTION}]
            },
            "tools": [TRIGGER_MISCONCEPTION_SIM_TOOL],
        }
    }


# ---------------------------------------------------------------------------
# Tier 2 — Gemini 4 Hydrogen synthesis system prompt
# ---------------------------------------------------------------------------

SYNTHESIS_SYSTEM_PROMPT: str = """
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
- Responsive layout fitting a 420px–700px wide panel without horizontal scrolling; clean, high-contrast neutral/pure-white UI (`#ffffff` / `#fafafa` background, `#171717` ink text, `#e5e5e5` crisp borders, `#16a34a` green / `#d97706` amber / `#dc2626` coral semantic accents).
- Must include AT LEAST TWO interactive controls (e.g., sliders, toggles, Play/Step/Reset buttons) that visibly contrast the student's flawed assumption against reality in real time.
- For DSA / LeetCode problems, visualize concrete data structures step-by-step (array indices with L/R or low/mid/high pointers, sliding windows, stack/queue state, linked-list memory nodes, BFS/DFS visited sets, or DP transition tables) so the learner sees the exact counter-example input where their flawed rule fails.
- Must display clear live numeric/vector/state readouts (e.g., velocity, acceleration, force components, pointer indices, stack contents, or memory addresses/values).
- Must wrap initialization cleanly in `DOMContentLoaded` or run safely after DOM elements exist, with zero syntax errors or uncaught runtime exceptions.
""".strip()

# ---------------------------------------------------------------------------
# Tier 2 — User prompt builder
# ---------------------------------------------------------------------------

_PROBLEM_TITLES: dict[str, str] = {
    "physics-freefall": "Free-Fall in a Vacuum",
    "physics-incline": "Free-Body Diagram on a Frictionless Incline",
    "cs-c-pointer-swap": "C Pass-by-Value vs. Pointer Swap",
    "freeform": "Freeform Problem",
}

_PROBLEM_PROMPTS: dict[str, str] = {
    "physics-freefall": (
        "Two solid spheres (1 kg and 10 kg) are released simultaneously from rest at height "
        "h = 20 m inside an evacuated chamber (no air). Draw the velocity vectors for both "
        "spheres 1 second after release."
    ),
    "physics-incline": (
        "A block of mass m slides down a frictionless ramp inclined at angle θ = 30°. "
        "Draw all real forces acting on the block."
    ),
    "cs-c-pointer-swap": (
        "Complete swap() in C so calling it from main() exchanges the values of x and y."
    ),
    "freeform": "Open-ended problem — see transcript for student context.",
}

_PROBLEM_MISCONCEPTIONS: dict[str, str] = {
    "physics-freefall": (
        "Student believes heavier objects fall faster because gravity exerts more force on them, "
        "forgetting that inertial mass cancels (a = F/m = mg/m = g for all masses)."
    ),
    "physics-incline": (
        "Student draws normal force vertically upward (opposing gravity) instead of perpendicular "
        "to the ramp surface, or adds a phantom 'force of motion' arrow down the slope."
    ),
    "cs-c-pointer-swap": (
        "Student writes void swap(int a, int b) thinking that modifying local copies a and b "
        "inside swap() will change x and y in main() — confusing pass-by-value with pass-by-pointer."
    ),
    "freeform": "Misconception not pre-specified; infer from telemetry and transcript.",
}


_SNAPSHOT_KEYS = ("snapshot_before_b64", "snapshot_after_b64")
_CODE_TEXT_KEYS = ("code_snapshot", "code_before", "code_after")
_MAX_CODE_SNIPPET_CHARS = 2000


def _sanitize_payload(payload: dict) -> dict:
    """Redact large base64 snapshots and truncate oversized code blocks for text prompts."""
    sanitized = dict(payload)
    for key in _SNAPSHOT_KEYS:
        val = sanitized.get(key)
        if isinstance(val, str) and val:
            sanitized[key] = "<jpeg_snapshot_attached>"
    for key in _CODE_TEXT_KEYS:
        val = sanitized.get(key)
        if isinstance(val, str) and len(val) > _MAX_CODE_SNIPPET_CHARS:
            sanitized[key] = val[:_MAX_CODE_SNIPPET_CHARS] + "...(truncated)"
    return sanitized


def _format_telemetry_events(events: list[dict]) -> str:
    """Format a list of raw telemetry event dicts as a readable numbered list."""
    if not events:
        return "(no telemetry events available)"
    lines: list[str] = []
    for i, evt in enumerate(events, 1):
        raw_payload = evt.get("payload", {})
        payload = _sanitize_payload(raw_payload) if isinstance(raw_payload, dict) else {}
        payload_str = json.dumps(payload, ensure_ascii=False)
        lines.append(
            f"{i}. [{evt.get('event_type', 'unknown')}] "
            f"t={evt.get('timestamp_ms', 0)}ms — {payload_str}"
        )
    return "\n".join(lines)


def build_synthesis_user_prompt(
    *,
    problem_id: str,
    trigger_source: str,
    live_tool_args: dict | None,
    transcript_excerpt: str | None,
    telemetry_events: list[dict],
    language: str | None = None,
    problem_context: dict | None = None,
) -> str:
    """
    Build the user-turn text prompt for the gemini-4-hydrogen synthesis call.

    Resolves problem details dynamically from ProblemCatalogService (with optional
    client overrides) so all Physics, Systems, and 150+ DSA Sheet problems work.
    """
    from app.services.problem_catalog import get_problem_catalog

    catalog_entry = get_problem_catalog().get(problem_id) or {}
    ctx = problem_context or {}

    title = ctx.get("title") or catalog_entry.get("title") or _PROBLEM_TITLES.get(problem_id, problem_id)
    prompt_text = (
        ctx.get("prompt")
        or catalog_entry.get("prompt")
        or _PROBLEM_PROMPTS.get(problem_id, "See transcript for problem statement.")
    )
    pattern = ctx.get("pattern") or catalog_entry.get("pattern") or "General"
    difficulty = ctx.get("difficulty") or catalog_entry.get("difficulty") or "N/A"
    misconception_ctx = (
        ctx.get("target_misconception")
        or catalog_entry.get("target_misconception")
        or _PROBLEM_MISCONCEPTIONS.get(problem_id, "Infer from telemetry and transcript.")
    )

    live_args_json = json.dumps(live_tool_args or {}, ensure_ascii=False, indent=2)
    transcript = transcript_excerpt or "(no transcript excerpt available)"
    telemetry_block = _format_telemetry_events(telemetry_events)
    lang_line = f"\n- Active Programming Language: {language}" if language else ""

    return f"""PROBLEM:
- ID: {problem_id}
- Title: {title}
- Pattern / Category: {pattern} (Difficulty: {difficulty}){lang_line}
- Prompt: {prompt_text}
- Known Target Misconception Context: {misconception_ctx}

TRIGGER SOURCE: {trigger_source}
LIVE API OBSERVATION: {live_args_json}
STUDENT TRANSCRIPT EXCERPT: {transcript}

RECENT PROCESS TELEMETRY (LAST 30 SECONDS):
{telemetry_block}

IMAGES ATTACHED:
- Image 1 (if present): Workspace BEFORE erasure/deletion.
- Image 2 (if present): Workspace AFTER erasure/deletion.

Return strictly valid JSON matching the required response schema."""

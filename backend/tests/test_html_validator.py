"""
Tests for HtmlValidator: structural checks, forbidden patterns, CSP injection,
and verification of all curated fallback simulations.
"""

from __future__ import annotations

import pytest

from app.services.fallback_sims import get_fallback_simulation
from app.services.html_validator import HtmlValidator

validator = HtmlValidator()

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

MINIMAL_VALID_HTML = """<!DOCTYPE html>
<html>
<head><title>Test</title></head>
<body>
<canvas id="c" width="400" height="300"></canvas>
<button id="btn">Go</button>
<script>
document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("btn").onclick = () => {};
});
</script>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Valid HTML & injection
# ---------------------------------------------------------------------------


def test_valid_html_passes() -> None:
    result = validator.validate_and_harden(MINIMAL_VALID_HTML)
    assert result.is_valid, f"Expected valid, got warnings: {result.warnings}"


def test_csp_meta_injected_in_head() -> None:
    result = validator.validate_and_harden(MINIMAL_VALID_HTML)
    assert "Content-Security-Policy" in result.html


def test_error_bridge_injected() -> None:
    result = validator.validate_and_harden(MINIMAL_VALID_HTML)
    assert "MENTALINT_SIM_ERROR" in result.html


def test_doctype_prepended_if_missing() -> None:
    html_no_doctype = MINIMAL_VALID_HTML.replace("<!DOCTYPE html>\n", "")
    result = validator.validate_and_harden(html_no_doctype)
    assert result.html.lower().startswith("<!doctype html>")


def test_markdown_fences_stripped() -> None:
    fenced = f"```html\n{MINIMAL_VALID_HTML}\n```"
    result = validator.validate_and_harden(fenced)
    assert result.is_valid
    assert result.html.lower().startswith("<!doctype html>")


def test_double_validation_is_idempotent() -> None:
    first = validator.validate_and_harden(MINIMAL_VALID_HTML)
    second = validator.validate_and_harden(first.html)
    assert second.is_valid
    assert second.html.count("MENTALINT_SIM_ERROR") == 2  # only once per listener in single bridge


# ---------------------------------------------------------------------------
# Forbidden patterns — should be rejected
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "bad_snippet,label",
    [
        ('<script src="https://cdn.jsdelivr.net/npm/something.js"></script>', "external script src"),
        ('<link rel="stylesheet" href="https://fonts.googleapis.com/css">', "external link href"),
        ('<link rel="stylesheet" href="styles.css">', "relative link href"),
        ('<img src="https://example.com/pic.png">', "external img src"),
        ('<script>\nfetch("https://api.example.com/data")\n</script>', "fetch call"),
        ('<script>\nvar xhr = new XMLHttpRequest();\n</script>', "XMLHttpRequest"),
        ('<script>\nvar ws = new WebSocket("wss://example.com");\n</script>', "WebSocket"),
        ('<script>\nnew EventSource("https://example.com/stream");\n</script>', "EventSource"),
        ("<style>@import url('foo.css');</style>", "CSS @import"),
        ('<script>const u = "https://evil.example.com/x";</script>', "URL inside script"),
    ],
)
def test_forbidden_pattern_rejected(bad_snippet: str, label: str) -> None:
    html = MINIMAL_VALID_HTML.replace("</body>", f"{bad_snippet}\n</body>")
    result = validator.validate_and_harden(html)
    assert not result.is_valid, f"Should have been rejected: {label}"
    assert len(result.warnings) > 0


# ---------------------------------------------------------------------------
# Allowed inline SVG namespace & structural checks
# ---------------------------------------------------------------------------


def test_inline_svg_namespace_allowed() -> None:
    html = MINIMAL_VALID_HTML.replace(
        "document.getElementById(\"btn\").onclick = () => {};",
        'const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");',
    )
    result = validator.validate_and_harden(html)
    assert result.is_valid, result.warnings


def test_missing_script_tag_flagged() -> None:
    html = """<!DOCTYPE html><html><head></head><body><canvas id="c"></canvas></body></html>"""
    result = validator.validate_and_harden(html)
    assert not result.is_valid
    assert any("script" in w.lower() for w in result.warnings)


def test_missing_interactive_element_flagged() -> None:
    html = """<!DOCTYPE html><html><head></head><body><script>var x=1;</script></body></html>"""
    result = validator.validate_and_harden(html)
    assert not result.is_valid
    assert any("interactive" in w.lower() for w in result.warnings)


def test_injection_without_head_tag() -> None:
    html = """<!DOCTYPE html><html><body><canvas id="c"></canvas><button>Ok</button><script>var x=1;</script></body></html>"""
    result = validator.validate_and_harden(html)
    assert result.is_valid
    assert "MENTALINT_SIM_ERROR" in result.html


def test_inline_https_in_comment_allowed() -> None:
    html = MINIMAL_VALID_HTML.replace(
        "<script>",
        "<!-- see https://developer.mozilla.org for reference -->\n<script>",
    )
    result = validator.validate_and_harden(html)
    assert result.is_valid


# ---------------------------------------------------------------------------
# Curated fallback simulations
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "problem_id",
    ["physics-freefall", "physics-incline", "cs-c-pointer-swap", "freeform"],
)
def test_all_fallback_simulations_pass_validator(problem_id: str) -> None:
    raw_html = get_fallback_simulation(problem_id)
    result = validator.validate_and_harden(raw_html)
    assert result.is_valid, f"{problem_id} fallback failed: {result.warnings}"
    assert "Content-Security-Policy" in result.html
    assert "MENTALINT_SIM_ERROR" in result.html

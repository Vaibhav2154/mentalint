"""
HTML safety validator and CSP/error-bridge injector for generated simulations.

Implements the checks described in docs/04-prompts-and-ai-design.md §5:
  1. Structural skeleton check.
  2. Forbidden network/CDN pattern rejection.
  3. CSP <meta> + parent postMessage error-bridge injection.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field


# ---------------------------------------------------------------------------
# Result container
# ---------------------------------------------------------------------------


@dataclass
class ValidationResult:
    """Outcome of a validation pass."""

    html: str
    is_valid: bool
    warnings: list[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Injected head content (CSP + error bridge)
# ---------------------------------------------------------------------------

_CSP_META: str = (
    '<meta http-equiv="Content-Security-Policy" '
    'content="default-src \'none\'; script-src \'unsafe-inline\'; '
    "style-src 'unsafe-inline'; img-src data:;\">"
)

_ERROR_BRIDGE_SCRIPT: str = """\
<script>
  window.onerror = function(msg, src, line, col) {
    window.parent.postMessage({ type: "MENTALINT_SIM_ERROR", message: String(msg), line: line, col: col }, "*");
  };
  window.addEventListener("unhandledrejection", function(e) {
    window.parent.postMessage({ type: "MENTALINT_SIM_ERROR", message: String(e.reason) }, "*");
  });
</script>"""

_HEAD_INJECTION: str = f"{_CSP_META}\n{_ERROR_BRIDGE_SCRIPT}"

# ---------------------------------------------------------------------------
# Forbidden network patterns
# ---------------------------------------------------------------------------

_FORBIDDEN_TAG_PATTERNS: list[tuple[str, str]] = [
    (r"<script[^>]+src\s*=", "External <script src=> detected"),
    (r"<link[^>]+href\s*=", "External <link href=> detected"),
    (r'<img[^>]+src\s*=\s*["\']?\s*(?:https?:|//)', "External <img src=> detected"),
]

_FORBIDDEN_CODE_PATTERNS: list[tuple[str, str]] = [
    (r"\bfetch\s*\(", "fetch() network call detected"),
    (r"\bXMLHttpRequest\b", "XMLHttpRequest detected"),
    (r"\bnavigator\.sendBeacon\b", "navigator.sendBeacon detected"),
    (r"\bWebSocket\s*\(", "WebSocket() detected"),
    (r"\bEventSource\s*\(", "EventSource() detected"),
    (r"@import\b", "CSS @import detected"),
    (
        r"https?://(?!www\.w3\.org/(?:2000/svg|1999/xlink|1999/xhtml))\S+",
        "External URL reference detected in code",
    ),
]

_MARKDOWN_FENCE_RE = re.compile(
    r"^\s*```(?:html)?\s*\n?(.*?)\n?```\s*$",
    re.DOTALL | re.IGNORECASE,
)


# ---------------------------------------------------------------------------
# Validator
# ---------------------------------------------------------------------------


class HtmlValidator:
    """Validates and hardens model-generated simulation HTML."""

    _REQUIRED_SKELETON: list[tuple[re.Pattern[str], str]] = [
        (re.compile(r"<html[\s>]", re.IGNORECASE), "<html> element missing"),
        (re.compile(r"</html>", re.IGNORECASE), "</html> closing tag missing"),
        (re.compile(r"<script[\s>]", re.IGNORECASE), "No <script> block found"),
        (
            re.compile(r"<canvas[\s>]|<svg[\s>]|<input[\s>]|<button[\s>]", re.IGNORECASE),
            "No interactive element (<canvas>, <svg>, <input>, or <button>) found",
        ),
    ]

    def validate_and_harden(self, raw_html: str) -> ValidationResult:
        """
        Validate `raw_html` and inject CSP + error-bridge headers.

        Returns:
            ValidationResult with `is_valid=True` and hardened `html` on success,
            or `is_valid=False` with `warnings` listing rejection reasons.
        """
        warnings: list[str] = []
        html = self._strip_markdown_fences(raw_html).strip()

        if not html.lower().startswith("<!doctype html>"):
            html = "<!DOCTYPE html>\n" + html

        for pattern, msg in self._REQUIRED_SKELETON:
            if not pattern.search(html):
                warnings.append(f"STRUCTURE: {msg}")

        for pat_str, msg in _FORBIDDEN_TAG_PATTERNS:
            if re.search(pat_str, html, re.IGNORECASE):
                warnings.append(f"FORBIDDEN: {msg}")

        code_text = "\n".join(
            m.group(0)
            for m in re.finditer(
                r"<(script|style)[^>]*>(.*?)</\1>",
                html,
                re.DOTALL | re.IGNORECASE,
            )
        )
        for pat_str, msg in _FORBIDDEN_CODE_PATTERNS:
            if re.search(pat_str, code_text, re.IGNORECASE):
                warnings.append(f"FORBIDDEN: {msg}")

        if warnings:
            return ValidationResult(html=html, is_valid=False, warnings=warnings)

        if "MENTALINT_SIM_ERROR" in html and "Content-Security-Policy" in html:
            return ValidationResult(html=html, is_valid=True, warnings=[])

        hardened = self._inject_head(html)
        return ValidationResult(html=hardened, is_valid=True, warnings=[])

    # ------------------------------------------------------------------
    # Private helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _strip_markdown_fences(raw_html: str) -> str:
        """Unwrap optional ```html ... ``` markdown fences around raw HTML."""
        match = _MARKDOWN_FENCE_RE.match(raw_html)
        return match.group(1) if match else raw_html

    @staticmethod
    def _inject_head(html: str) -> str:
        """Inject _HEAD_INJECTION immediately after the opening <head> tag."""
        head_match = re.search(r"<head(?:\s[^>]*)?>", html, re.IGNORECASE)
        if head_match:
            insert_pos = head_match.end()
            return html[:insert_pos] + "\n" + _HEAD_INJECTION + "\n" + html[insert_pos:]

        body_match = re.search(r"<body(?:\s[^>]*)?>", html, re.IGNORECASE)
        if body_match:
            insert_pos = body_match.start()
            return html[:insert_pos] + f"<head>\n{_HEAD_INJECTION}\n</head>\n" + html[insert_pos:]

        doctype_match = re.search(r"<!doctype html>", html, re.IGNORECASE)
        if doctype_match:
            insert_pos = doctype_match.end()
            return html[:insert_pos] + f"\n<head>\n{_HEAD_INJECTION}\n</head>" + html[insert_pos:]

        return f"<head>\n{_HEAD_INJECTION}\n</head>\n" + html

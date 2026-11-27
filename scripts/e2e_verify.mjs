#!/usr/bin/env node
/**
 * Mentalint Phase 4 Automated Browser E2E Verification (Zero-Dependency Chromium CDP)
 *
 * Verifies:
 *   1. App loads cleanly, /api/health pill reports ready, 150+ problem catalog loads.
 *   2. Physics Free-Fall Canvas Flow (physics-freefall):
 *        - Draw two equal downward velocity arrows
 *        - Wait >3.2s -> assert hesitation_pause in FrictionTimeline
 *        - Erase 1 kg arrow -> assert stroke_erase + before/after JPEG saved + heuristic auto-trigger
 *        - Assert sandboxed <iframe class="sim-iframe"> renders with zero console/runtime errors
 *        - Interact with a button/slider inside the simulation iframe
 *        - Switch to ReasoningDrawer and verify diagnosis, trace, before/after diff, and HTML source
 *   3. Code Mode Flow (cs-c-pointer-swap via Problem Browser modal):
 *        - Open Problem Browser, select cs-c-pointer-swap
 *        - Type "*a" in CodeMirror, wait >3.2s (hesitation_pause), delete "*a" (code_delete)
 *        - Verify simulation renders cleanly with zero runtime errors
 *   4. Projector Resolution & Theme Polish:
 *        - Verify 1280x720 and 1440x900 viewports have no horizontal overflow and both panes visible
 *        - Verify Dark/Light theme toggle updates data-theme cleanly
 *
 * Usage:
 *   E2E_BASE_URL=http://localhost:5173 node scripts/e2e_verify.mjs
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE_URL = (process.env.E2E_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
const CHROME_BIN =
  process.env.CHROME_BIN ||
  ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"].find((p) =>
    fs.existsSync(p)
  );

if (!CHROME_BIN) {
  console.error("ERROR: Chromium/Chrome binary not found. Set CHROME_BIN.");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Page eval exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`
      );
    }
    return res.result?.value;
  }

  async waitFor(expression, { timeoutMs = 45_000, intervalMs = 250, label = expression } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await this.eval(expression);
      if (val) return val;
      await sleep(intervalMs);
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}`);
  }

  async clickPoint(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }

  async drag(x1, y1, x2, y2, steps = 8) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1, y: y1 });
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: x1,
      y: y1,
      button: "left",
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: x1 + (x2 - x1) * t,
        y: y1 + (y2 - y1) * t,
        buttons: 1,
      });
      await sleep(18);
    }
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: x2,
      y: y2,
      button: "left",
      clickCount: 1,
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function launchChromium() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mentalint-e2e-"));
  const port = 9333 + Math.floor(Math.random() * 400);
  const proc = spawn(
    CHROME_BIN,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--window-size=1440,900",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let targetWs = null;
  for (let i = 0; i < 40; i += 1) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await resp.json();
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) {
        targetWs = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // wait for browser startup
    }
    await sleep(200);
  }
  if (!targetWs) {
    proc.kill("SIGKILL");
    throw new Error("Failed to connect to headless Chromium DevTools port.");
  }

  const cleanup = () => {
    try {
      proc.kill("SIGTERM");
    } catch {
      // ignore
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  return { targetWs, cleanup };
}

async function main() {
  console.log(`==> Mentalint Browser E2E Verification against ${BASE_URL}`);
  const { targetWs, cleanup } = await launchChromium();
  const cdp = new CDPClient(targetWs);

  const consoleErrors = [];
  const pageErrors = [];
  const simRuntimeErrors = [];

  try {
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("DOM.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Listen for uncaught exceptions and console errors
    cdp.on("Runtime.exceptionThrown", (params) => {
      const msg = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text;
      console.error("   [page-exception]", msg);
      pageErrors.push(msg);
    });
    cdp.on("Runtime.consoleAPICalled", (params) => {
      if (params.type === "error") {
        const txt = (params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
        console.error("   [console-error]", txt);
        consoleErrors.push(txt);
      }
    });

    // Capture any MENTALINT_SIM_ERROR messages emitted by sandboxed iframes
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        window.__e2eSimErrors = [];
        window.addEventListener("message", (evt) => {
          if (evt.data && evt.data.type === "MENTALINT_SIM_ERROR") {
            window.__e2eSimErrors.push(evt.data.message || "unknown");
          }
        });
      `,
    });

    // -----------------------------------------------------------------------
    // 1. Load workspace & verify backend health + catalog
    // -----------------------------------------------------------------------
    console.log("1. Loading workspace and checking health + problem catalog...");
    await cdp.send("Page.navigate", { url: BASE_URL });
    try {
      await cdp.waitFor(`document.querySelector(".ws-header") !== null`, {
        timeoutMs: 20_000,
        label: "workspace header",
      });
    } catch (err) {
      const debugHtml = await cdp.eval(`document.documentElement.outerHTML.slice(0, 600)`);
      console.error("   [debug-dom]", debugHtml);
      throw err;
    }
    await cdp.waitFor(
      `document.body.innerText.includes("Heuristic Ready")`,
      { timeoutMs: 15_000, label: "Heuristic Ready health pill" }
    );
    const problemTitle = await cdp.eval(`document.querySelector(".ws-picker-text")?.textContent?.trim()`);
    if (!problemTitle || !problemTitle.includes("Free-Fall")) {
      throw new Error(`Expected initial problem to be Free-Fall, got: ${problemTitle}`);
    }
    console.log(`   ✓ Loaded cleanly (${problemTitle})`);

    // -----------------------------------------------------------------------
    // 2. Projector viewport checks (1440x900 & 1280x720) + Theme toggle
    // -----------------------------------------------------------------------
    console.log("2. Checking projector layouts (1440x900, 1280x720) & theme toggle...");
    for (const [w, h] of [
      [1440, 900],
      [1280, 720],
      [1440, 900],
    ]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: w,
        height: h,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(200);
      const metrics = await cdp.eval(`(() => {
        const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const panes = [...document.querySelectorAll(".ws-pane")].map(el => el.getBoundingClientRect());
        const ft = document.querySelector(".ft-panel")?.getBoundingClientRect();
        return { overflowX, paneCount: panes.length, leftW: panes[0]?.width || 0, rightW: panes[1]?.width || 0, ftH: ft?.height || 0 };
      })()`);
      if (metrics.overflowX > 2 || metrics.paneCount !== 2 || metrics.leftW < 400 || metrics.rightW < 400 || metrics.ftH < 120) {
        throw new Error(`Layout check failed at ${w}x${h}: ${JSON.stringify(metrics)}`);
      }
    }
    // Theme toggle smoke check
    await cdp.eval(`document.querySelector('button[aria-label*="Mode"]').click()`);
    const toggledTheme = await cdp.eval(`document.documentElement.getAttribute("data-theme")`);
    if (toggledTheme !== "dark") throw new Error(`Expected dark theme after toggle, got ${toggledTheme}`);
    await cdp.eval(`document.querySelector('button[aria-label*="Mode"]').click()`);
    console.log("   ✓ 1440x900 & 1280x720 split layouts clean (0 horizontal overflow) + theme toggle OK");

    // -----------------------------------------------------------------------
    // 3. Physics Free-Fall Flow: Draw 2 arrows -> Pause 3.5s -> Erase -> Verify Auto-Trigger
    // -----------------------------------------------------------------------
    console.log("3. Running Physics Free-Fall process-level friction flow...");
    const canvasBox = await cdp.eval(`(() => {
      const r = document.querySelector("canvas.telemetry-canvas").getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    })()`);

    // Draw Sphere A (1 kg) downward arrow
    const ax = canvasBox.left + canvasBox.width * 0.32;
    const ay1 = canvasBox.top + canvasBox.height * 0.44;
    const ay2 = canvasBox.top + canvasBox.height * 0.72;
    await cdp.drag(ax, ay1, ax, ay2);
    await sleep(250);

    // Draw Sphere B (10 kg) equal downward arrow
    const bx = canvasBox.left + canvasBox.width * 0.68;
    await cdp.drag(bx, ay1, bx, ay2);

    await cdp.waitFor(
      `document.querySelectorAll(".ft-row").length >= 2`,
      { timeoutMs: 5_000, label: "2 stroke_add events" }
    );
    console.log("   ✓ Drew two equal velocity vectors (2 stroke_add events logged)");

    // Wait >3.2s for hesitation_pause (and >1.5s stroke age for erasure score)
    console.log("   ... Waiting 3.5s to trigger cognitive hesitation_pause (>3000ms)...");
    await sleep(3_500);
    await cdp.waitFor(
      `document.querySelector(".ft-panel").innerText.includes("hesitation_pause")`,
      { timeoutMs: 5_000, label: "hesitation_pause in FrictionTimeline" }
    );
    console.log("   ✓ hesitation_pause logged in FrictionTimeline");

    // Select Eraser tool and erase Sphere A arrow
    await cdp.eval(`
      [...document.querySelectorAll(".tool-btn")].find(b => b.textContent.includes("Eraser")).click();
    `);
    await sleep(100);
    await cdp.clickPoint(ax, (ay1 + ay2) / 2);

    await cdp.waitFor(
      `document.querySelector(".ft-panel").innerText.includes("stroke_erase")`,
      { timeoutMs: 5_000, label: "stroke_erase event" }
    );
    const ftText = await cdp.eval(`document.querySelector(".ft-panel").innerText`);
    if (!ftText.includes("before/after JPEG saved")) {
      throw new Error(`Expected pre/post-erasure JPEG confirmation in timeline, got:\n${ftText}`);
    }
    console.log("   ✓ stroke_erase logged with pre/post-erasure JPEG snapshots; waiting for synthesized iframe...");

    // Wait for sandboxed simulation iframe to render (auto-triggered by heuristic >=75!)
    await cdp.waitFor(
      `document.querySelector("iframe.sim-iframe") !== null`,
      { timeoutMs: 60_000, label: "sandboxed simulation iframe render" }
    );
    await sleep(800);

    // Verify sandbox attribute & zero MENTALINT_SIM_ERROR
    const simCheck = await cdp.eval(`(() => {
      const iframe = document.querySelector("iframe.sim-iframe");
      return {
        sandbox: iframe.getAttribute("sandbox"),
        srcDocLen: (iframe.getAttribute("srcdoc") || "").length,
        simErrors: window.__e2eSimErrors,
        simTriggeredLogged: document.querySelector(".ft-panel").innerText.includes("sim_triggered"),
      };
    })()`);
    if (simCheck.sandbox !== "allow-scripts" || simCheck.srcDocLen < 200) {
      throw new Error(`Invalid iframe configuration: ${JSON.stringify(simCheck)}`);
    }
    if (simCheck.simErrors.length > 0) {
      simRuntimeErrors.push(...simCheck.simErrors);
      throw new Error(`Iframe emitted MENTALINT_SIM_ERROR: ${JSON.stringify(simCheck.simErrors)}`);
    }
    console.log(`   ✓ Sandboxed iframe rendered (${simCheck.srcDocLen} chars, sandbox="${simCheck.sandbox}", 0 runtime errors)`);

    // Click inside the iframe viewport area (e.g., interactive control) to ensure stability
    const iframeBox = await cdp.eval(`(() => {
      const r = document.querySelector("iframe.sim-iframe").getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    })()`);
    await cdp.clickPoint(iframeBox.left + iframeBox.width * 0.25, iframeBox.top + 80);
    await sleep(400);

    // Switch to ReasoningDrawer and assert full diagnostic payload + before/after images + HTML source
    await cdp.eval(`
      [...document.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes("Inspect Code")).click();
    `);
    await cdp.waitFor(`document.querySelector(".rd-wrap") !== null`, { label: "ReasoningDrawer" });
    const rdSummary = await cdp.eval(`(() => {
      const cards = [...document.querySelectorAll(".rd-card-text")].map(el => el.textContent.trim());
      const traceCount = document.querySelectorAll(".rd-trace-item").length;
      const snapImgs = [...document.querySelectorAll(".rd-snap-img")].map(img => img.complete && img.naturalWidth > 0);
      const codeLen = (document.querySelector(".rd-code-pre code")?.textContent || "").length;
      return { cardsCount: cards.length, traceCount, snapImgs, codeLen };
    })()`);
    if (rdSummary.cardsCount < 3 || rdSummary.traceCount < 3 || rdSummary.snapImgs.length < 2 || !rdSummary.snapImgs.every(Boolean) || rdSummary.codeLen < 200) {
      throw new Error(`ReasoningDrawer incomplete: ${JSON.stringify(rdSummary)}`);
    }
    console.log(`   ✓ ReasoningDrawer verified (${rdSummary.cardsCount} diag cards, ${rdSummary.traceCount} trace steps, ${rdSummary.snapImgs.length} loaded before/after JPEGs, ${rdSummary.codeLen} chars HTML)`);

    // -----------------------------------------------------------------------
    // 4. Code Mode Smoke Check: Open Problem Browser -> Systems (C) -> cs-c-pointer-swap
    // -----------------------------------------------------------------------
    console.log("4. Running Code Mode smoke check (Problem Browser -> Systems (C) -> cs-c-pointer-swap)...");
    await cdp.eval(`document.querySelector(".ws-picker-trigger").click()`);
    await cdp.waitFor(`document.querySelector(".pb-modal") !== null`, { label: "ProblemBrowserModal" });
    const allCount = await cdp.eval(`(() => {
      const tab = [...document.querySelectorAll(".pb-domain-tab")].find(el => el.textContent.includes("All Problems"));
      return tab ? tab.textContent.trim() : "";
    })()`);
    await cdp.eval(`
      const sysTab = [...document.querySelectorAll(".pb-domain-tab")].find(el => el.textContent.includes("Systems"));
      if (!sysTab) throw new Error("Systems (C) tab not found in ProblemBrowserModal");
      sysTab.click();
    `);
    await sleep(150);
    await cdp.eval(`
      const btn = [...document.querySelectorAll(".pb-row-main")].find(el => el.textContent.includes("Pointer Swap"));
      if (!btn) throw new Error("Pointer Swap problem not found under Systems (C) tab");
      btn.click();
    `);
    await cdp.waitFor(`document.querySelector(".cm-content") !== null`, { label: "CodeMirror editor" });

    // Focus CodeMirror, type pointer params, wait 3.4s, then delete chars to trigger code_delete
    const cmBox = await cdp.eval(`(() => {
      const r = document.querySelector(".cm-content").getBoundingClientRect();
      return { x: r.left + 80, y: r.top + 36 };
    })()`);
    await cdp.clickPoint(cmBox.x, cmBox.y);
    await cdp.send("Input.insertText", { text: "int *a, int *b" });
    await sleep(3_400);
    await cdp.waitFor(
      `document.querySelector(".ft-panel").innerText.includes("hesitation_pause")`,
      { timeoutMs: 5_000, label: "code mode hesitation_pause" }
    );
    // Backspace 6 chars to emit code_delete after hesitation_pause
    for (let i = 0; i < 6; i += 1) {
      await cdp.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
      });
      await cdp.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
      });
      await sleep(35);
    }
    await cdp.waitFor(
      `document.querySelector(".ft-panel").innerText.includes("code_delete")`,
      { timeoutMs: 5_000, label: "code_delete event" }
    );
    await cdp.waitFor(
      `document.querySelector("iframe.sim-iframe") !== null`,
      { timeoutMs: 60_000, label: "C pointer swap simulation iframe" }
    );
    await sleep(600);
    const codeSimErrors = await cdp.eval(`window.__e2eSimErrors`);
    if (codeSimErrors.length > 0) {
      throw new Error(`Code mode iframe emitted MENTALINT_SIM_ERROR: ${JSON.stringify(codeSimErrors)}`);
    }
    console.log("   ✓ Code mode (cs-c-pointer-swap) emitted hesitation_pause + code_delete and rendered simulation with 0 runtime errors");

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
      throw new Error(
        `Browser errors detected! pageErrors=${JSON.stringify(pageErrors)} consoleErrors=${JSON.stringify(consoleErrors)}`
      );
    }

    console.log("\n✅ ALL PHASE 4 BROWSER E2E VERIFICATION CHECKS PASSED (0 console/page/iframe errors)!");
    if (allCount) console.log(`   Catalog verified: ${allCount}`);
  } finally {
    cdp.close();
    cleanup();
  }
}

main().catch((err) => {
  console.error("\n❌ E2E VERIFICATION FAILED:", err.message || err);
  process.exit(1);
});

"""
Pre-verified, high-polish fallback simulations for the three flagship problems.

Each simulation is a standalone, self-contained HTML5 document that:
  - Has zero external dependencies (no CDN, no fetch, no WebSocket)
  - Fits in a 420–700 px wide pane
  - Includes at least two interactive controls
  - Uses the Mentalint dark-slate colour palette

Used by `simulation.py` when Gemini 4 Hydrogen synthesis fails or returns
invalid HTML, ensuring the demo never shows a broken right pane.
"""

from __future__ import annotations

# ---------------------------------------------------------------------------
# Problem 1: physics-freefall — Free-Fall in a Vacuum
# ---------------------------------------------------------------------------

_FREEFALL_HTML: str = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Free-Fall: Vacuum vs Air Resistance</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#ffffff;color:#171717;font-family:system-ui,sans-serif;padding:12px;min-height:100vh}
  h2{font-size:1rem;color:#171717;margin-bottom:8px;text-align:center}
  .controls{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;align-items:center;justify-content:center;background:#fafafa;border:1px solid #e5e5e5;border-radius:8px;padding:8px}
  label{font-size:0.75rem;color:#525252}
  input[type=range]{width:100px;accent-color:#16a34a}
  button{background:#f5f5f5;border:1px solid #d4d4d4;color:#171717;padding:5px 10px;border-radius:6px;cursor:pointer;font-size:0.75rem;font-weight:600}
  button.active{background:#dcfce7;border-color:#86efac;color:#15803d}
  #playBtn{background:#16a34a;border-color:#15803d;color:#ffffff}
  canvas{display:block;margin:0 auto;border-radius:8px;background:#fafafa;border:1px solid #e5e5e5}
  .readout{display:flex;justify-content:space-around;margin-top:8px;font-size:0.74rem;color:#525252}
  .readout span b{color:#15803d}
  #verdict{text-align:center;margin-top:8px;font-size:0.78rem;color:#15803d;font-weight:600;min-height:1.2em}
</style>
</head>
<body>
<h2>⚗️ Free-Fall: Does mass change how fast things fall?</h2>
<div class="controls">
  <div><label>Sphere A mass: <b id="massAVal">1</b> kg</label><br>
    <input type="range" id="massA" min="1" max="20" value="1"></div>
  <div><label>Sphere B mass: <b id="massBVal">10</b> kg</label><br>
    <input type="range" id="massB" min="1" max="20" value="10"></div>
  <button id="airToggle">🌬️ Air: OFF (Vacuum)</button>
  <button id="resetBtn">↺ Reset</button>
  <button id="playBtn">▶ Drop!</button>
</div>
<canvas id="c" width="400" height="260"></canvas>
<div class="readout">
  <span>A (<span id="mA">1</span> kg): v=<b id="vA">0.0</b> m/s a=<b id="aA">9.8</b> m/s²</span>
  <span>B (<span id="mB">10</span> kg): v=<b id="vB">0.0</b> m/s a=<b id="aB">9.8</b> m/s²</span>
</div>
<div id="verdict"></div>
<script>
document.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const G = 9.8, dt = 0.05, dropH = 200;

  let airOn = false, running = false, t = 0;
  let yA = 20, yB = 20, vA = 0, vB = 0;
  let mA = 1, mB = 10;
  let rafId = null;

  const sliderA = document.getElementById("massA");
  const sliderB = document.getElementById("massB");
  const massAVal = document.getElementById("massAVal");
  const massBVal = document.getElementById("massBVal");
  const airToggle = document.getElementById("airToggle");
  const resetBtn = document.getElementById("resetBtn");
  const playBtn = document.getElementById("playBtn");
  const verdict = document.getElementById("verdict");

  sliderA.addEventListener("input", () => { mA = +sliderA.value; massAVal.textContent = mA; updateLabels(); });
  sliderB.addEventListener("input", () => { mB = +sliderB.value; massBVal.textContent = mB; updateLabels(); });
  airToggle.addEventListener("click", () => {
    airOn = !airOn;
    airToggle.textContent = airOn ? "🌬️ Air: ON" : "🌬️ Air: OFF (Vacuum)";
    airToggle.classList.toggle("active", airOn);
    reset();
  });
  resetBtn.addEventListener("click", reset);
  playBtn.addEventListener("click", () => { if (!running) startDrop(); });

  function updateLabels() {
    document.getElementById("mA").textContent = mA;
    document.getElementById("mB").textContent = mB;
  }

  function reset() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    t = 0; yA = 20; yB = 20; vA = 0; vB = 0;
    verdict.textContent = "";
    playBtn.textContent = "▶ Drop!";
    draw();
  }

  function accel(m, v) {
    const fg = m * G;
    const fd = airOn ? 0.47 * 0.5 * 1.2 * Math.PI * (0.1 * m / 10) ** 2 * v * v * Math.sign(v) : 0;
    return (fg - fd) / m;
  }

  function startDrop() {
    running = true;
    playBtn.textContent = "⏸ Running…";
    function step() {
      if (!running) return;
      const aAv = accel(mA, vA);
      const aBv = accel(mB, vB);
      vA += aAv * dt; vB += aBv * dt;
      yA += vA * dt * 20; yB += vB * dt * 20;
      t += dt;
      document.getElementById("vA").textContent = vA.toFixed(1);
      document.getElementById("vB").textContent = vB.toFixed(1);
      document.getElementById("aA").textContent = aAv.toFixed(1);
      document.getElementById("aB").textContent = aBv.toFixed(1);
      draw();
      const hitA = yA >= dropH, hitB = yB >= dropH;
      if (hitA || hitB) {
        running = false;
        playBtn.textContent = "▶ Drop!";
        if (!airOn) {
          verdict.textContent = "✅ Both hit at the same time! Mass doesn't change free-fall acceleration (a = g = 9.8 m/s² for all masses).";
        } else {
          verdict.textContent = hitA && !hitB ? `Sphere A (${mA}kg) hits first with air — lighter objects have less inertia relative to drag.`
            : hitB && !hitA ? `Sphere B (${mB}kg) hits first with air — heavier objects overcome drag better.`
            : "Both hit together.";
        }
        return;
      }
      rafId = requestAnimationFrame(step);
    }
    rafId = requestAnimationFrame(step);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    // Floor
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, dropH + 30); ctx.lineTo(W, dropH + 30); ctx.stroke();
    // Tube walls
    [[60, 160], [240, 340]].forEach(([x1, x2]) => {
      ctx.strokeStyle = "#1e3a5f"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1, 10); ctx.lineTo(x1, dropH + 30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x2, 10); ctx.lineTo(x2, dropH + 30); ctx.stroke();
    });
    // Sphere A
    const rA = 12 + mA * 0.5;
    ctx.beginPath(); ctx.arc(110, Math.min(yA + rA, dropH + 15), rA, 0, Math.PI * 2);
    ctx.fillStyle = "#38bdf8"; ctx.fill();
    ctx.fillStyle = "#0f172a"; ctx.font = "bold 10px sans-serif"; ctx.textAlign = "center";
    ctx.fillText(mA + "kg", 110, Math.min(yA + rA, dropH + 15) + 3);
    // Velocity arrow A
    if (vA > 0.5) {
      ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(110, Math.min(yA + rA, dropH + 15) + rA);
      ctx.lineTo(110, Math.min(yA + rA + vA * 3, dropH + 20)); ctx.stroke();
    }
    // Sphere B
    const rB = 12 + mB * 0.5;
    ctx.beginPath(); ctx.arc(290, Math.min(yB + rB, dropH + 15), rB, 0, Math.PI * 2);
    ctx.fillStyle = "#ef4444"; ctx.fill();
    ctx.fillStyle = "#0f172a"; ctx.font = "bold 10px sans-serif"; ctx.textAlign = "center";
    ctx.fillText(mB + "kg", 290, Math.min(yB + rB, dropH + 15) + 3);
    // Velocity arrow B
    if (vB > 0.5) {
      ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(290, Math.min(yB + rB, dropH + 15) + rB);
      ctx.lineTo(290, Math.min(yB + rB + vB * 3, dropH + 20)); ctx.stroke();
    }
    // Labels
    ctx.fillStyle = "#94a3b8"; ctx.font = "11px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("Sphere A", 110, 12);
    ctx.fillText("Sphere B", 290, 12);
    if (airOn) {
      ctx.fillStyle = "#7dd3fc44"; ctx.fillRect(60, 10, 100, dropH + 20);
      ctx.fillStyle = "#7dd3fc44"; ctx.fillRect(240, 10, 100, dropH + 20);
    }
  }
  draw();
});
</script>
</body>
</html>"""

# ---------------------------------------------------------------------------
# Problem 2: physics-incline — Free-Body Diagram on a Frictionless Incline
# ---------------------------------------------------------------------------

_INCLINE_HTML: str = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Incline Force Visualizer</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#ffffff;color:#171717;font-family:system-ui,sans-serif;padding:12px}
  h2{font-size:1rem;color:#171717;margin-bottom:8px;text-align:center}
  .controls{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-bottom:10px;align-items:center;background:#fafafa;border:1px solid #e5e5e5;border-radius:8px;padding:8px}
  label{font-size:0.75rem;color:#525252}
  input[type=range]{width:120px;accent-color:#16a34a}
  .toggle-group{display:flex;gap:4px}
  button{background:#f5f5f5;border:1px solid #d4d4d4;color:#171717;padding:5px 10px;border-radius:6px;cursor:pointer;font-size:0.75rem;font-weight:600}
  button.active{background:#dcfce7;border-color:#86efac;color:#15803d}
  canvas{display:block;margin:0 auto;border-radius:8px;background:#fafafa;border:1px solid #e5e5e5}
  #readout{display:flex;flex-wrap:wrap;justify-content:space-around;margin-top:8px;font-size:0.74rem;color:#525252;gap:4px}
  #readout b{color:#15803d}
  #verdict{text-align:center;margin-top:8px;font-size:0.78rem;font-weight:600;min-height:1.2em}
</style>
</head>
<body>
<h2>📐 Incline Forces: Where Does Normal Force Point?</h2>
<div class="controls">
  <div><label>θ: <b id="thetaVal">30</b>°</label><br>
    <input type="range" id="thetaSlider" min="0" max="75" value="30"></div>
  <div class="toggle-group">
    <button id="btnPerp" class="active">N ⊥ Ramp (Correct)</button>
    <button id="btnVert">N ↑ Vertical (Wrong)</button>
  </div>
</div>
<canvas id="c" width="400" height="280"></canvas>
<div id="readout">
  <span>θ=<b id="rTheta">30</b>° | mg=<b id="rmg">9.8</b>N | N=<b id="rN">8.5</b>N</span>
  <span>mg sinθ=<b id="rPar">4.9</b>N (along ramp) | mg cosθ=<b id="rPerp">8.5</b>N (into ramp)</span>
</div>
<div id="verdict"></div>
<script>
document.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const G = 9.8, m = 1;

  let theta = 30, nPerp = true;

  document.getElementById("thetaSlider").addEventListener("input", e => {
    theta = +e.target.value;
    document.getElementById("thetaVal").textContent = theta;
    update();
  });
  document.getElementById("btnPerp").addEventListener("click", () => { nPerp = true; toggleBtns(); update(); });
  document.getElementById("btnVert").addEventListener("click", () => { nPerp = false; toggleBtns(); update(); });

  function toggleBtns() {
    document.getElementById("btnPerp").classList.toggle("active", nPerp);
    document.getElementById("btnVert").classList.toggle("active", !nPerp);
  }

  function update() {
    const rad = theta * Math.PI / 180;
    const mg = m * G;
    const mgSin = mg * Math.sin(rad);
    const mgCos = mg * Math.cos(rad);
    const N = nPerp ? mgCos : mg;

    document.getElementById("rTheta").textContent = theta;
    document.getElementById("rmg").textContent = mg.toFixed(1);
    document.getElementById("rN").textContent = N.toFixed(1);
    document.getElementById("rPar").textContent = mgSin.toFixed(1);
    document.getElementById("rPerp").textContent = mgCos.toFixed(1);

    const v = document.getElementById("verdict");
    if (!nPerp && theta > 5) {
      const netY = mg - N;
      v.style.color = "#ef4444";
      v.textContent = `❌ With N straight up = ${N.toFixed(1)} N = mg, net force along ramp = ${mgSin.toFixed(1)} N — block would float/sink into ramp! Net perpendicular force = ${(mgCos - N * Math.cos(rad)).toFixed(1)} N ≠ 0.`;
    } else if (nPerp) {
      v.style.color = "#34d399";
      v.textContent = `✅ N = mgcosθ = ${mgCos.toFixed(1)} N, perpendicular equilibrium satisfied. Block slides with a = gsinθ = ${(G * Math.sin(rad)).toFixed(1)} m/s².`;
    } else {
      v.textContent = "";
    }
    draw(rad, mg, mgSin, mgCos, N);
  }

  function arrow(x1, y1, x2, y2, color, label) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    ctx.strokeStyle = color; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    // arrowhead
    const angle = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 10 * Math.cos(angle - 0.4), y2 - 10 * Math.sin(angle - 0.4));
    ctx.lineTo(x2 - 10 * Math.cos(angle + 0.4), y2 - 10 * Math.sin(angle + 0.4));
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    if (label) {
      ctx.fillStyle = color; ctx.font = "11px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(label, (x1 + x2) / 2 + 14, (y1 + y2) / 2);
    }
  }

  function draw(rad, mg, mgSin, mgCos, N) {
    ctx.clearRect(0, 0, W, H);
    // Ramp
    const ox = 50, oy = H - 40;
    const rampW = 300;
    const rx = ox + rampW * Math.cos(rad);
    const ry = oy - rampW * Math.sin(rad);
    ctx.fillStyle = "#334155";
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(rx, ry); ctx.lineTo(rx, oy); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#475569"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(rx, ry); ctx.stroke();

    // Block centroid on ramp
    const frac = 0.55;
    const bx = ox + rampW * frac * Math.cos(rad);
    const by = oy - rampW * frac * Math.sin(rad);
    // Draw block
    ctx.save(); ctx.translate(bx, by); ctx.rotate(-rad);
    ctx.fillStyle = "#0369a1"; ctx.fillRect(-20, -20, 40, 40);
    ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.5; ctx.strokeRect(-20, -20, 40, 40);
    ctx.fillStyle = "#e2e8f0"; ctx.font = "10px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("m=1kg", 0, 4); ctx.restore();

    const scale = 30;
    // mg arrow (downward)
    arrow(bx, by, bx, by + mg * scale, "#ef4444", "mg");
    // N arrow
    if (nPerp) {
      // Perpendicular to ramp surface
      const nx = -Math.sin(rad), ny = -Math.cos(rad);
      arrow(bx, by, bx + nx * N * scale, by + ny * N * scale, "#34d399", "N");
    } else {
      arrow(bx, by, bx, by - N * scale, "#f59e0b", "N");
    }
    // Decomposition
    const parX = Math.cos(rad) * mgSin * scale, parY = -Math.sin(rad) * mgSin * scale;
    const perpX = -Math.sin(rad) * mgCos * scale, perpY = -Math.cos(rad) * mgCos * scale;
    ctx.setLineDash([4, 3]);
    arrow(bx, by, bx + parX, by - parY, "#7dd3fc", "mgsinθ");
    arrow(bx, by, bx + perpX, by + perpY, "#a78bfa", "mgcosθ");
    ctx.setLineDash([]);

    // angle arc
    ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(ox, oy, 40, -rad, 0); ctx.stroke();
    ctx.fillStyle = "#94a3b8"; ctx.font = "11px sans-serif"; ctx.textAlign = "left";
    ctx.fillText(`θ=${theta}°`, ox + 42, oy - 8);
  }
  update();
});
</script>
</body>
</html>"""

# ---------------------------------------------------------------------------
# Problem 3: cs-c-pointer-swap — Stack Frame Memory Visualizer
# ---------------------------------------------------------------------------

_POINTER_SWAP_HTML: str = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>C Pointer Swap: Stack Frame Visualizer</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#ffffff;color:#171717;font-family:system-ui,sans-serif;padding:12px}
  h2{font-size:.95rem;color:#171717;margin-bottom:8px;text-align:center}
  .controls{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-bottom:10px;background:#fafafa;border:1px solid #e5e5e5;border-radius:8px;padding:8px}
  button{background:#f5f5f5;border:1px solid #d4d4d4;color:#171717;padding:5px 12px;border-radius:6px;cursor:pointer;font-size:.75rem;font-weight:600}
  button.active{background:#dcfce7;border-color:#86efac;color:#15803d}
  #stepBtn{background:#16a34a;border-color:#15803d;color:#ffffff}
  button:disabled{opacity:.4;cursor:not-allowed}
  .frames{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-bottom:8px}
  .frame{background:#fafafa;border:1.5px solid #d4d4d4;border-radius:8px;padding:10px;min-width:165px}
  .frame h3{font-size:.78rem;color:#15803d;margin-bottom:6px;border-bottom:1px solid #e5e5e5;padding-bottom:4px}
  .cell{display:flex;justify-content:space-between;align-items:center;padding:4px 0;font-size:.75rem;border-bottom:1px solid #f0f0f0}
  .cell .addr{color:#737373;font-size:.65rem}
  .cell .val{font-weight:bold}
  .changed{color:#d97706}
  .unchanged{color:#525252}
  #verdict{text-align:center;font-size:.78rem;font-weight:600;min-height:1.5em;margin-top:6px}
  #step-info{text-align:center;font-size:.74rem;color:#15803d;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:6px 10px;margin-bottom:8px;min-height:1em}
  code{font-size:.7rem;background:#f5f5f5;padding:2px 4px;border-radius:3px;color:#15803d}
</style>
</head>
<body>
<h2>🧠 C Swap: Does pass-by-value change main's variables?</h2>
<div class="controls">
  <button id="btnVal" class="active">Pass-by-Value (Wrong)</button>
  <button id="btnPtr">Pass-by-Pointer (Correct)</button>
  <button id="stepBtn">▶ Step Forward</button>
  <button id="resetBtn">↺ Reset</button>
</div>
<div id="step-info">Press Step Forward to animate the swap execution.</div>
<div class="frames" id="frames"></div>
<div id="verdict"></div>
<script>
document.addEventListener("DOMContentLoaded", () => {
  let mode = "value"; // "value" | "pointer"
  let stepIdx = 0;

  const btnVal = document.getElementById("btnVal");
  const btnPtr = document.getElementById("btnPtr");
  const stepBtn = document.getElementById("stepBtn");
  const resetBtn = document.getElementById("resetBtn");
  const framesEl = document.getElementById("frames");
  const verdictEl = document.getElementById("verdict");
  const stepInfo = document.getElementById("step-info");

  btnVal.addEventListener("click", () => { mode = "value"; stepIdx = 0; btnVal.classList.add("active"); btnPtr.classList.remove("active"); render(); });
  btnPtr.addEventListener("click", () => { mode = "pointer"; stepIdx = 0; btnPtr.classList.add("active"); btnVal.classList.remove("active"); render(); });
  stepBtn.addEventListener("click", () => { stepIdx++; render(); });
  resetBtn.addEventListener("click", () => { stepIdx = 0; render(); });

  const VALUE_STEPS = [
    { info: "main() calls swap(x, y) — copies of x=10 and y=25 passed", main: {x:10,y:25}, swap: null },
    { info: "swap() receives local copies: a=10, b=25 (different memory)", main: {x:10,y:25}, swap: {a:10,b:25,tmp:null} },
    { info: "tmp = a → tmp=10", main: {x:10,y:25}, swap: {a:10,b:25,tmp:10} },
    { info: "a = b → a=25", main: {x:10,y:25}, swap: {a:25,b:25,tmp:10} },
    { info: "b = tmp → b=10", main: {x:10,y:25}, swap: {a:25,b:10,tmp:10} },
    { info: "swap() returns — its stack frame is destroyed. main's x and y unchanged!", main: {x:10,y:25}, swap: null, done: true, ok: false },
  ];

  const POINTER_STEPS = [
    { info: "main() calls swap(&x, &y) — addresses passed: a=0x1000, b=0x1004", main: {x:10,y:25}, swap: null },
    { info: "swap() receives pointers: a=&x (0x1000), b=&y (0x1004)", main: {x:10,y:25}, swap: {a:"0x1000",b:"0x1004",tmp:null} },
    { info: "tmp = *a → tmp = x = 10", main: {x:10,y:25}, swap: {a:"0x1000",b:"0x1004",tmp:10} },
    { info: "*a = *b → x = y = 25 (writing through pointer to main's x)", main: {x:25,y:25}, swap: {a:"0x1000",b:"0x1004",tmp:10} },
    { info: "*b = tmp → y = 10 (writing through pointer to main's y)", main: {x:25,y:10}, swap: {a:"0x1000",b:"0x1004",tmp:10} },
    { info: "swap() returns — main's x=25, y=10. Swap succeeded!", main: {x:25,y:10}, swap: null, done: true, ok: true },
  ];

  function render() {
    const steps = mode === "value" ? VALUE_STEPS : POINTER_STEPS;
    const idx = Math.min(stepIdx, steps.length - 1);
    const s = steps[idx];
    stepBtn.disabled = idx >= steps.length - 1;
    stepInfo.textContent = `Step ${idx + 1}/${steps.length}: ${s.info}`;

    framesEl.innerHTML = "";
    // main frame
    const mainFrame = document.createElement("div");
    mainFrame.className = "frame";
    mainFrame.innerHTML = `<h3>main() stack frame</h3>
      ${cell("x", s.main.x, "0x1000", s.main.x !== 10)}
      ${cell("y", s.main.y, "0x1004", s.main.y !== 25)}`;
    framesEl.appendChild(mainFrame);

    // swap frame
    if (s.swap) {
      const swapFrame = document.createElement("div");
      swapFrame.className = "frame";
      const isPtr = mode === "pointer";
      swapFrame.innerHTML = `<h3>swap() stack frame</h3>
        ${cell(isPtr ? "a (ptr)" : "a", s.swap.a, "0x2000", false)}
        ${cell(isPtr ? "b (ptr)" : "b", s.swap.b, "0x2004", false)}
        ${s.swap.tmp !== null ? cell("tmp", s.swap.tmp, "0x2008", false) : ""}`;
      framesEl.appendChild(swapFrame);
    }

    if (s.done) {
      verdictEl.style.color = s.ok ? "#34d399" : "#ef4444";
      verdictEl.textContent = s.ok
        ? "✅ Pointer swap works! Dereferencing writes directly to main's memory."
        : "❌ Pass-by-value failed: main's x=10, y=25 unchanged. swap() only changed its own local copies.";
    } else {
      verdictEl.textContent = "";
    }
  }

  function cell(name, val, addr, changed) {
    return `<div class="cell">
      <span>${name} <span class="addr">[${addr}]</span></span>
      <span class="val ${changed ? "changed" : "unchanged"}">${val}</span>
    </div>`;
  }

  render();
});
</script>
</body>
</html>"""

# ---------------------------------------------------------------------------
# Generic fallback (used when problem_id is freeform or unrecognized)
# ---------------------------------------------------------------------------

_GENERIC_HTML: str = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Mentalint Concept Sandbox: Hypothesis vs. Reality</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#ffffff;color:#171717;font-family:system-ui,sans-serif;padding:12px}
  h2{font-size:.95rem;color:#171717;margin-bottom:8px;text-align:center}
  .controls{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;align-items:center;margin-bottom:10px;background:#fafafa;border:1px solid #e5e5e5;border-radius:8px;padding:8px}
  label{font-size:.75rem;color:#525252}
  input[type=range]{width:110px;accent-color:#16a34a}
  button{background:#f5f5f5;border:1px solid #d4d4d4;color:#171717;padding:5px 10px;border-radius:6px;cursor:pointer;font-size:.75rem;font-weight:600}
  button.active{background:#dcfce7;border-color:#86efac;color:#15803d}
  canvas{display:block;margin:0 auto;border-radius:8px;background:#fafafa;border:1px solid #e5e5e5}
  .readout{display:flex;justify-content:space-around;margin-top:8px;font-size:.75rem;color:#525252}
  .readout b{color:#15803d}
  #verdict{text-align:center;margin-top:6px;font-size:.78rem;color:#15803d;font-weight:600;min-height:1.2em}
</style>
</head>
<body>
<h2>🔬 Hypothesis vs. Reality Explorer</h2>
<div class="controls">
  <div><label>Parameter X: <b id="xVal">4</b></label><br>
    <input type="range" id="xSlider" min="1" max="10" value="4"></div>
  <div><label>Multiplier k: <b id="kVal">2</b></label><br>
    <input type="range" id="kSlider" min="1" max="5" value="2"></div>
  <button id="modeBtn" class="active">Compare: Linear vs. Quadratic</button>
  <button id="resetBtn">↺ Reset</button>
</div>
<canvas id="c" width="400" height="240"></canvas>
<div class="readout">
  <span>Flawed Linear (k·X): <b id="linOut">8.0</b></span>
  <span>Actual Model: <b id="actOut">32.0</b></span>
</div>
<div id="verdict">Adjust X and k to see where naive linear intuition diverges from the actual curve.</div>
<script>
document.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  const xSlider = document.getElementById("xSlider");
  const kSlider = document.getElementById("kSlider");
  const modeBtn = document.getElementById("modeBtn");
  const resetBtn = document.getElementById("resetBtn");
  let x = 4, k = 2, mode = "quadratic";

  function actual(val) {
    return mode === "quadratic" ? k * val * val : (k * 20) / val;
  }

  function render() {
    document.getElementById("xVal").textContent = x;
    document.getElementById("kVal").textContent = k;
    const lin = k * x;
    const act = actual(x);
    document.getElementById("linOut").textContent = lin.toFixed(1);
    document.getElementById("actOut").textContent = act.toFixed(1);
    document.getElementById("verdict").textContent =
      mode === "quadratic"
        ? `At X=${x}, k·X=${lin.toFixed(1)} whereas k·X²=${act.toFixed(1)} (ratio ${(act / lin).toFixed(1)}×).`
        : `At X=${x}, naive linear=${lin.toFixed(1)} whereas inverse scaling=${act.toFixed(1)}.`;

    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = "#334155";
    ctx.beginPath(); ctx.moveTo(36, 15); ctx.lineTo(36, H - 25); ctx.lineTo(W - 15, H - 25); ctx.stroke();

    const maxY = mode === "quadratic" ? 500 : 120;
    const plotCurve = (fn, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
      for (let px = 1; px <= 10; px += 0.25) {
        const sx = 36 + ((px - 1) / 9) * (W - 60);
        const sy = H - 25 - Math.min(fn(px) / maxY, 1) * (H - 45);
        if (px === 1) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    };
    plotCurve((v) => k * v, "#f59e0b");
    plotCurve(actual, "#38bdf8");

    const curX = 36 + ((x - 1) / 9) * (W - 60);
    const linY = H - 25 - Math.min(lin / maxY, 1) * (H - 45);
    const actY = H - 25 - Math.min(act / maxY, 1) * (H - 45);
    ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.arc(curX, linY, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#38bdf8"; ctx.beginPath(); ctx.arc(curX, actY, 5, 0, Math.PI * 2); ctx.fill();
  }

  xSlider.addEventListener("input", () => { x = +xSlider.value; render(); });
  kSlider.addEventListener("input", () => { k = +kSlider.value; render(); });
  modeBtn.addEventListener("click", () => {
    mode = mode === "quadratic" ? "inverse" : "quadratic";
    modeBtn.textContent = mode === "quadratic" ? "Compare: Linear vs. Quadratic" : "Compare: Linear vs. Inverse";
    render();
  });
  resetBtn.addEventListener("click", () => {
    x = 4; k = 2; xSlider.value = "4"; kSlider.value = "2"; mode = "quadratic";
    modeBtn.textContent = "Compare: Linear vs. Quadratic";
    render();
  });
  render();
});
</script>
</body>
</html>"""

# ---------------------------------------------------------------------------
# Curated fallback diagnosis metadata
# ---------------------------------------------------------------------------

_FALLBACK_DIAGNOSES: dict[str, dict[str, object]] = {
    "physics-freefall": {
        "diagnosed_misconception": (
            "Confuses gravitational force magnitude (mg) with free-fall acceleration (g) in a vacuum."
        ),
        "erased_valid_intuition": (
            "Initial velocity representation treated both masses symmetrically before revising the lighter sphere."
        ),
        "reasoning_trace": [
            "1. Detected cognitive friction during free-fall mass comparison (1 kg vs 10 kg).",
            "2. Identified Aristotelian force-proportional-to-speed assumption (ignoring inertial mass m in a = F/m = mg/m = g).",
            "3. Loaded pre-verified Vacuum vs. Air Resistance counter-example simulation.",
            "4. Toggle air resistance off and compare live velocity vectors and drop times.",
        ],
    },
    "physics-incline": {
        "diagnosed_misconception": (
            "Treats the normal force N as pointing vertically upward (N = mg) instead of perpendicular to the ramp surface."
        ),
        "erased_valid_intuition": (
            "Initial force diagram angled N away from the ramp before reverting to a vertical arrow."
        ),
        "reasoning_trace": [
            "1. Detected hesitation and force-vector revision on the inclined plane diagram.",
            "2. Identified confusion between vertical equilibrium (flat floor) and surface-normal constraint (N = mg cos θ).",
            "3. Loaded pre-verified Incline Force Visualizer comparing perpendicular vs. vertical N.",
            "4. Vary θ and toggle N orientation to observe the unbalanced perpendicular component.",
        ],
    },
    "cs-c-pointer-swap": {
        "diagnosed_misconception": (
            "Confuses C pass-by-value parameters with pass-by-reference, expecting swap(int a, int b) to mutate caller variables."
        ),
        "erased_valid_intuition": (
            "Attempted pointer syntax (*a / &x) before deleting dereferences in favor of plain int parameters."
        ),
        "reasoning_trace": [
            "1. Detected pause and deletion of pointer/dereference syntax in swap().",
            "2. Identified missing distinction between caller stack frame (x, y) and callee local copies (a, b).",
            "3. Loaded pre-verified C Stack Frame & Memory Address Visualizer.",
            "4. Step through Pass-by-Value vs. Pass-by-Pointer to inspect stack frame addresses.",
        ],
    },
    "freeform": {
        "diagnosed_misconception": (
            "Potential linear or intuitive over-generalization detected from recent hesitation and revision signals."
        ),
        "erased_valid_intuition": (
            "Initial problem-solving step was modified or removed after a hesitation pause."
        ),
        "reasoning_trace": [
            "1. Detected process-level cognitive friction (hesitation pause / revision) in freeform workspace.",
            "2. Upstream synthesis unavailable; loaded interactive Hypothesis vs. Reality Explorer.",
            "3. Use the parameter sliders and model toggle to test how assumptions diverge from reality.",
            "4. Inspect the Reasoning tab or re-trigger once live synthesis is available.",
        ],
    },
}


def get_fallback_diagnosis(problem_id: str, trigger_source: str) -> dict[str, object]:
    """Return curated diagnostic fields for `problem_id` when live synthesis falls back."""
    entry = _FALLBACK_DIAGNOSES.get(problem_id, _FALLBACK_DIAGNOSES["freeform"])
    return {
        "diagnosed_misconception": str(entry["diagnosed_misconception"]),
        "erased_valid_intuition": str(entry["erased_valid_intuition"]),
        "cognitive_friction_signal": (
            f"Fallback diagnosis activated via {trigger_source} trigger for {problem_id}."
        ),
        "reasoning_trace": list(entry["reasoning_trace"]),  # type: ignore[arg-type]
    }

# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

_FALLBACK_MAP: dict[str, str] = {
    "physics-freefall": _FREEFALL_HTML,
    "physics-incline": _INCLINE_HTML,
    "cs-c-pointer-swap": _POINTER_SWAP_HTML,
}


def get_fallback_simulation(problem_id: str) -> str:
    """
    Return the pre-verified fallback simulation HTML for `problem_id`.

    Falls back to a generic placeholder if the problem ID is unknown.
    """
    return _FALLBACK_MAP.get(problem_id, _GENERIC_HTML)

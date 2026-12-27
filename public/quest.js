const status = document.querySelector("#status");
const diagnostics = document.querySelector("#diagnostics");
let session = null;
let scene, camera, renderer;
let solaceArmed = false;
let activeController = null;
const pressedControllers = new Set();
let lastControllerValue = null;
let controlCenterValue = 1.05;
const controlHalfRange = 0.06;
const SOLACE_STORAGE_KEY = "monoko-solace-xr-config-v1";
const solaceConfig = { axis: "y", mode: "manual", rangeMin: 10, rangeMax: 90, speedCap: 0.8, curve: "linear", deadzone: 0.002, sessionLimit: 0, paused: false };
let solaceModeStartedAt = 0;
let solaceSessionEndsAt = 0;
let remoteMotionActive = false;
let lastUsedController = null;
let xrMenuCanvas = null;
let xrMenuContext = null;
let xrMenuTexture = null;
let xrMenuMesh = null;
const xrMenuState = { open: false, selected: 0 };
const palette = {
  bg: 0x160a14, fog: 0x1d0c19, gridIdle: 0x3b182c, gridActive: 0x8f2456,
  ringOuter: 0xd96b8d, ringInner: 0xf3a683, railIdle: 0xb56588, railActive: 0xff5ca8,
  markerIdle: 0xe8a0b5, markerEmissive: 0x7a2548, coreIdle: 0xffb3c6, outerIdle: 0xf48fb1
};
let lastMotionAt = 0;
let previousPoseTime = 0;
const recentPositions = [];
const controllerMotionSamples = { left: null, right: null };
let renderFrame = 0;
let hapticVisualIntensity = 0;
let smoothedSpeed = 0;
let hapticPinkMix = 0;
let hapticPulseWave = 0;
let pulseWaveRing = null;
let pulseWaveMaterial = null;
let shockwaveProgress = 0;
let shockwaveStrength = 0;
const socket = io();
function loadSolaceConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(SOLACE_STORAGE_KEY) || "null");
    if (saved && typeof saved === "object") Object.assign(solaceConfig, saved);
  } catch {}
  if (!["y", "z", "yz"].includes(solaceConfig.axis)) solaceConfig.axis = "y";
  if (!["manual", "pulse", "wave", "escalate"].includes(solaceConfig.mode)) solaceConfig.mode = "manual";
  if (!["soft", "linear", "aggressive"].includes(solaceConfig.curve)) solaceConfig.curve = "linear";
  const savedMin = Number(solaceConfig.rangeMin);
  const savedMax = Number(solaceConfig.rangeMax);
  solaceConfig.rangeMin = Math.max(0, Math.min(70, Number.isFinite(savedMin) ? savedMin : 10));
  solaceConfig.rangeMax = Math.max(solaceConfig.rangeMin + 20, Math.min(100, Number.isFinite(savedMax) ? savedMax : 90));
  solaceConfig.speedCap = Math.max(0.15, Math.min(1, Number(solaceConfig.speedCap) || 0.8));
  if (![0.001, 0.002, 0.004].includes(Number(solaceConfig.deadzone))) solaceConfig.deadzone = 0.002;
  if (![0, 10, 20, 30].includes(Number(solaceConfig.sessionLimit))) solaceConfig.sessionLimit = 0;
  solaceConfig.paused = solaceConfig.paused === true;
}
function saveSolaceConfig() {
  try { localStorage.setItem(SOLACE_STORAGE_KEY, JSON.stringify(solaceConfig)); } catch {}
}
function readControllerAxis(model) {
  if (solaceConfig.axis === "z") return -model.position.z;
  if (solaceConfig.axis === "yz") return model.position.y - model.position.z * 0.5;
  return model.position.y;
}
function applySolaceCurve(speed) {
  const value = Math.max(0, Math.min(1, speed));
  if (solaceConfig.curve === "soft") return Math.pow(value, 1.5);
  if (solaceConfig.curve === "aggressive") return Math.pow(value, 0.65);
  return value;
}
function updateSolacePause(paused) {
  solaceConfig.paused = paused;
  saveSolaceConfig();
  const button = document.querySelector("#solace-toggle-pause");
  button.setAttribute("aria-pressed", String(paused));
  button.textContent = paused ? "Reanudar Solace" : "Pausar Solace";
  status.textContent = paused ? "Solace en pausa." : "Solace reanudado.";
  document.querySelector("#solace-vr-readout").textContent = paused ? "Pausado · toca Reanudar Solace para continuar." : "Solace activo al mantener el gatillo.";
  if (paused && remoteMotionActive && socket.connected) socket.emit("solace-motion", { speed: 0, active: false });
  if (paused) remoteMotionActive = false;
}
function syncSolaceControls() {
  const axis = document.querySelector("#solace-axis");
  const mode = document.querySelector("#solace-mode");
  const min = document.querySelector("#solace-min");
  const max = document.querySelector("#solace-max");
  const cap = document.querySelector("#solace-cap");
  const curve = document.querySelector("#solace-curve");
  const filter = document.querySelector("#solace-filter");
  const limit = document.querySelector("#solace-session-limit");
  axis.value = solaceConfig.axis; mode.value = solaceConfig.mode;
  min.value = solaceConfig.rangeMin; max.value = solaceConfig.rangeMax;
  cap.value = Math.round(solaceConfig.speedCap * 100); curve.value = solaceConfig.curve;
  filter.value = String(solaceConfig.deadzone); limit.value = String(solaceConfig.sessionLimit);
  document.querySelector("#solace-min-val").textContent = `${solaceConfig.rangeMin}%`;
  document.querySelector("#solace-max-val").textContent = `${solaceConfig.rangeMax}%`;
  document.querySelector("#solace-cap-val").textContent = `${Math.round(solaceConfig.speedCap * 100)}%`;
  const pauseButton = document.querySelector("#solace-toggle-pause");
  pauseButton.setAttribute("aria-pressed", String(solaceConfig.paused));
  pauseButton.textContent = solaceConfig.paused ? "Reanudar Solace" : "Pausar Solace";
}
const xrUiInputState = new WeakMap();
const xrMenuRows = ["Modo", "Eje", "Recorrido", "Tope velocidad", "Curva", "Filtro", "Límite sesión", "Pausa", "Recentrar"];
function xrMenuValue(index) {
  return [solaceConfig.mode, solaceConfig.axis.toUpperCase(), `${solaceConfig.rangeMin}–${solaceConfig.rangeMax}%`, `${Math.round(solaceConfig.speedCap * 100)}%`, solaceConfig.curve, `${Math.round(solaceConfig.deadzone * 1000)} mm`, solaceConfig.sessionLimit ? `${solaceConfig.sessionLimit} min` : "Off", solaceConfig.paused ? "Pausado" : "Activo", "A/X"] [index];
}
function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
function drawSolaceXrMenu() {
  if (!xrMenuContext || !xrMenuTexture) return;
  const ctx = xrMenuContext;
  ctx.clearRect(0, 0, 768, 900);
  const glass = ctx.createLinearGradient(0, 0, 768, 900);
  glass.addColorStop(0, "rgba(38,17,34,0.88)");
  glass.addColorStop(1, "rgba(20,11,24,0.94)");
  ctx.fillStyle = glass;
  roundedRectPath(ctx, 12, 12, 744, 876, 28); ctx.fill();
  ctx.strokeStyle = "rgba(255,138,190,0.72)"; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = "#ffe6f0"; ctx.font = "600 42px sans-serif"; ctx.fillText("AJUSTES SOLACE", 44, 72);
  ctx.fillStyle = "rgba(255,214,232,0.82)"; ctx.font = "24px sans-serif"; ctx.fillText("Stick: navegar / ajustar · A/X: activar · B/Y: cerrar", 44, 112);
  xrMenuRows.forEach((label, index) => {
    const y = 148 + index * 77;
    const selected = index === xrMenuState.selected;
    ctx.fillStyle = selected ? "rgba(236,72,153,0.34)" : "rgba(255,255,255,0.05)";
    roundedRectPath(ctx, 32, y, 704, 64, 14); ctx.fill();
    if (selected) { ctx.strokeStyle = "rgba(255,179,217,0.9)"; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.fillStyle = selected ? "#ffffff" : "#f3d5e3";
    ctx.font = selected ? "600 28px sans-serif" : "26px sans-serif";
    ctx.fillText(`${index === xrMenuState.selected ? "› " : "  "}${label}`, 48, y + 42);
    ctx.textAlign = "right"; ctx.fillStyle = selected ? "#ffd166" : "#ff9ec7"; ctx.fillText(xrMenuValue(index), 712, y + 42); ctx.textAlign = "left";
  });
  xrMenuTexture.needsUpdate = true;
}
function adjustXrMenu(direction) {
  const cycle = (items, current) => items[(items.indexOf(current) + direction + items.length) % items.length];
  switch (xrMenuState.selected) {
    case 0: solaceConfig.mode = cycle(["manual", "pulse", "wave", "escalate"], solaceConfig.mode); solaceModeStartedAt = performance.now(); break;
    case 1: solaceConfig.axis = cycle(["y", "z", "yz"], solaceConfig.axis); if (activeController) controlCenterValue = readControllerAxis(activeController); lastControllerValue = null; recentPositions.length = 0; break;
    case 2: {
      const ranges = [[0, 100], [10, 90], [20, 80], [40, 70]];
      const current = ranges.findIndex((range) => range[0] === solaceConfig.rangeMin && range[1] === solaceConfig.rangeMax);
      const next = ranges[(Math.max(-1, current) + direction + ranges.length) % ranges.length];
      solaceConfig.rangeMin = next[0]; solaceConfig.rangeMax = next[1]; break;
    }
    case 3: solaceConfig.speedCap = Math.max(0.15, Math.min(1, solaceConfig.speedCap + direction * 0.05)); break;
    case 4: solaceConfig.curve = cycle(["soft", "linear", "aggressive"], solaceConfig.curve); break;
    case 5: solaceConfig.deadzone = cycle([0.001, 0.002, 0.004], Number(solaceConfig.deadzone)); break;
    case 6: solaceConfig.sessionLimit = cycle([0, 10, 20, 30], Number(solaceConfig.sessionLimit)); if (session) solaceSessionEndsAt = solaceConfig.sessionLimit ? performance.now() + solaceConfig.sessionLimit * 60000 : 0; break;
    case 7: updateSolacePause(!solaceConfig.paused); break;
    case 8: {
      const controller = activeController || lastUsedController;
      if (controller) { controlCenterValue = readControllerAxis(controller); lastControllerValue = null; recentPositions.length = 0; status.textContent = "Centro Solace recalibrado."; }
      break;
    }
  }
  saveSolaceConfig(); syncSolaceControls(); drawSolaceXrMenu();
}
function navigateSolaceMenu(frame) {
  if (!session || !frame) return;
  for (const source of session.inputSources) {
    const pad = source.gamepad;
    if (!pad) continue;
    let prior = xrUiInputState.get(source);
    if (!prior) prior = { primary: false, secondary: false, lastNavAt: 0, lastAdjustAt: 0 };
    const primary = Boolean(pad.buttons[3] && pad.buttons[3].pressed);
    const secondary = Boolean(pad.buttons[4] && pad.buttons[4].pressed);
    if (secondary && !prior.secondary) {
      xrMenuState.open = !xrMenuState.open;
      if (xrMenuMesh) xrMenuMesh.visible = xrMenuState.open;
      if (xrMenuState.open) drawSolaceXrMenu();
    }
    if (primary && !prior.primary && xrMenuState.open) adjustXrMenu(1);
    if (xrMenuState.open && pad.axes && pad.axes.length >= 2) {
      const x = pad.axes[pad.axes.length - 2];
      const y = pad.axes[pad.axes.length - 1];
      const now = performance.now();
      if (Math.abs(y) > 0.65 && now - prior.lastNavAt > 280) {
        xrMenuState.selected = (xrMenuState.selected + (y < 0 ? 1 : -1) + xrMenuRows.length) % xrMenuRows.length;
        drawSolaceXrMenu();
        prior.lastNavAt = now;
      }
      if (Math.abs(x) > 0.65 && now - prior.lastAdjustAt > 180) {
        adjustXrMenu(x > 0 ? 1 : -1);
        prior.lastAdjustAt = now;
      }
    }
    prior.primary = primary;
    prior.secondary = secondary;
    xrUiInputState.set(source, prior);
  }
}
loadSolaceConfig();
syncSolaceControls();
document.querySelector("#solace-axis").addEventListener("change", (event) => {
  solaceConfig.axis = event.target.value;
  if (activeController) controlCenterValue = readControllerAxis(activeController);
  lastControllerValue = null;
  recentPositions.length = 0;
  saveSolaceConfig();
});
document.querySelector("#solace-mode").addEventListener("change", (event) => { solaceConfig.mode = event.target.value; solaceModeStartedAt = performance.now(); saveSolaceConfig(); });
document.querySelector("#solace-curve").addEventListener("change", (event) => { solaceConfig.curve = event.target.value; saveSolaceConfig(); });
document.querySelector("#solace-filter").addEventListener("change", (event) => { solaceConfig.deadzone = Number(event.target.value); saveSolaceConfig(); });
document.querySelector("#solace-session-limit").addEventListener("change", (event) => { solaceConfig.sessionLimit = Number(event.target.value); saveSolaceConfig(); });
document.querySelector("#solace-min").addEventListener("input", (event) => {
  solaceConfig.rangeMin = Math.min(Number(event.target.value), solaceConfig.rangeMax - 20);
  saveSolaceConfig(); syncSolaceControls();
});
document.querySelector("#solace-max").addEventListener("input", (event) => {
  solaceConfig.rangeMax = Math.max(Number(event.target.value), solaceConfig.rangeMin + 20);
  saveSolaceConfig(); syncSolaceControls();
});
document.querySelector("#solace-cap").addEventListener("input", (event) => { solaceConfig.speedCap = Number(event.target.value) / 100; saveSolaceConfig(); syncSolaceControls(); });
document.querySelector("#solace-toggle-pause").addEventListener("click", () => updateSolacePause(!solaceConfig.paused));
document.querySelector("#solace-recenter").addEventListener("click", () => {
  const controller = activeController || lastUsedController;
  if (controller) {
    controlCenterValue = readControllerAxis(controller);
    lastControllerValue = null;
    recentPositions.length = 0;
    status.textContent = "Centro Solace recalibrado.";
  } else status.textContent = "Aprieta un gatillo en VR para recentrar el control.";
});
function triggerFloorPulse(intensity = 0.7) {
  if (!pulseWaveRing) return;
  shockwaveProgress = 0.01;
  shockwaveStrength = Math.max(shockwaveStrength, Math.max(0.2, Math.min(1, Number(intensity) || 0.7)));
  pulseWaveRing.visible = true;
}
function setSafeStatus(message) {
  if (!session) status.textContent = message;
}
diagnostics.textContent = `Origen seguro: ${window.isSecureContext ? "sí" : "no"}\nnavigator.xr: ${navigator.xr ? "disponible" : "no disponible"}\n`;

function inspectInputs() {
  if (!session) return;
  diagnostics.textContent += session.inputSources.length ? "" : "No hay controles detectados todavía.\n";
  for (const source of session.inputSources) {
    const gp = source.gamepad;
    diagnostics.textContent += `Control ${source.handedness || "sin mano"}: gamepad ${gp ? "sí" : "no"}, hapticActuators ${gp?.hapticActuators?.length || 0}, vibrationActuator ${gp?.vibrationActuator ? "sí" : "no"}\n`;
  }
}
function findInputSource(hand) {
  if (!session) return null;
  for (const source of session.inputSources) if (source.handedness === hand) return source;
  return null;
}

function pulseSource(source, intensity, duration) {
  const gamepad = source && source.gamepad;
  if (!gamepad) return false;

  // Compatibilidad con implementaciones de Gamepad Haptics.
  const actuator = gamepad.hapticActuators && gamepad.hapticActuators[0];
  if (actuator && typeof actuator.pulse === "function") {
    actuator.pulse(intensity, duration);
    return true;
  }
  if (gamepad.hapticActuator && typeof gamepad.hapticActuator.playEffect === "function") {
    gamepad.hapticActuator.playEffect("dual-rumble", {
      duration,
      strongMagnitude: intensity,
      weakMagnitude: intensity
    });
    return true;
  }
  return false;
}

function stopSource(source) {
  const gamepad = source && source.gamepad;
  if (!gamepad) return;
  const actuator = gamepad.hapticActuators && gamepad.hapticActuators[0];
  if (actuator && typeof actuator.reset === "function") actuator.reset();
  if (gamepad.hapticActuator && typeof gamepad.hapticActuator.reset === "function") {
    gamepad.hapticActuator.reset();
  }
}

const holdTimers = new Map();
const holdStates = new Map();
const movementSpeedByHand = { left: 0, right: 0 };
function stopHold(hand) {
  const hands = hand === "both" ? ["left", "right"] : [hand];
  for (const side of hands) {
    clearInterval(holdTimers.get(side));
    holdTimers.delete(side);
    holdStates.delete(side);
    movementSpeedByHand[side] = 0;
    for (const source of session?.inputSources || []) if (source.handedness === side) stopSource(source);
  }
}

function startHold(data) {
  const hands = data.hand === "both" ? ["left", "right"] : [data.hand];
  for (const hand of hands) {
    clearInterval(holdTimers.get(hand));
    const state = {
      startedAt: performance.now(),
      rhythm: Math.max(250, Number(data.rhythm) || 600),
      pattern: data.pattern || "constant",
      intensity: Math.max(0, Math.min(1, Number(data.intensity) || 0)),
      duration: Math.max(50, Number(data.duration) || 150)
    };
    holdStates.set(hand, state);
    const tick = () => {
      if (!session) return;
      const now = performance.now();
      const elapsed = now - state.startedAt;
      const phase = (elapsed % state.rhythm) / state.rhythm;
      let level = state.intensity;
      let active = true;
      hapticPinkMix = Math.max(hapticPinkMix, 0.85);
      hapticVisualIntensity = Math.max(hapticVisualIntensity, level);
      if (elapsed > 0 && Math.floor(elapsed / state.rhythm) > Math.floor((elapsed - 120) / state.rhythm)) {
        hapticPulseWave = 1;
        triggerFloorPulse(level);
      }
      if (state.pattern === "pulse") active = phase < 0.32;
      else if (state.pattern === "wave") level *= 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(phase * Math.PI * 2));
      else if (state.pattern === "accelerate") level *= Math.min(1, elapsed / 5000);
      else if (state.pattern === "alternate") {
        const leftHalf = phase < 0.5;
        active = hand === "left" ? leftHalf : !leftHalf;
      } else if (state.pattern === "movement") level *= 0.12 + 0.88 * movementSpeedByHand[hand];
      for (const source of session.inputSources) {
        if (source.handedness !== hand) continue;
        if (active) pulseSource(source, level, Math.min(180, state.duration));
        else stopSource(source);
      }
    };
    tick();
    holdTimers.set(hand, setInterval(tick, 120));
  }
}

function adjustHold(data) {
  const hands = data.hand === "both" ? ["left", "right"] : [data.hand];
  for (const hand of hands) {
    const state = holdStates.get(hand);
    if (!state) continue;
    state.intensity = Math.max(0, Math.min(1, Number(data.intensity) || 0));
    state.rhythm = Math.max(250, Math.min(1500, Number(data.rhythm) || state.rhythm));
    state.duration = Math.max(50, Math.min(2000, Number(data.duration) || state.duration));
    state.pattern = data.pattern || state.pattern;
  }
}

socket.on("connect", () => setSafeStatus("Servidor conectado. Inicia WebXR para habilitar los controles."));
socket.on("disconnect", () => setSafeStatus("Conexión perdida con el servidor."));

socket.on("haptic", (data) => {
  if (!session) return;
  if (data.action === "adjust") {
    adjustHold(data);
    hapticPinkMix = Math.max(hapticPinkMix, 0.75);
    return;
  }
  let found = false;
  for (const source of session.inputSources) {
    if (!source.gamepad) continue;
    const matches = data.hand === "both" ||
      (data.hand === "left" && source.handedness === "left") ||
      (data.hand === "right" && source.handedness === "right");
    if (!matches) continue;
    if (data.action === "stop") { stopHold(data.hand); stopSource(source); hapticVisualIntensity = 0; }
    else if (data.action === "start") { startHold(data); hapticVisualIntensity = Math.max(hapticVisualIntensity, data.intensity); hapticPinkMix = 1; }
    else { found = pulseSource(source, data.intensity, data.duration) || found; hapticVisualIntensity = Math.max(hapticVisualIntensity, data.intensity); hapticPinkMix = 1; hapticPulseWave = 1; triggerFloorPulse(data.intensity); }
  }
  if (!found && data.action !== "stop") {
    setSafeStatus("Orden recibida, pero el navegador no expone hápticos compatibles.");
  }
});

document.querySelector("#start").addEventListener("click", async () => {
  if (!navigator.xr) {
    status.textContent = window.isSecureContext ? "Este navegador no ofrece WebXR." : "WebXR requiere HTTPS o localhost; esta dirección HTTP no es segura.";
    return;
  }
  try {
    const supported = await navigator.xr.isSessionSupported("immersive-vr");
    if (!supported) throw new Error("immersive-vr no está disponible");
    session = await navigator.xr.requestSession("immersive-vr", {
      optionalFeatures: ["local-floor"]
    });
    document.body.classList.remove("xr-active");
    document.querySelector("#solace-xr-settings").open = false;
    xrMenuState.open = false;
    solaceSessionEndsAt = solaceConfig.sessionLimit ? performance.now() + solaceConfig.sessionLimit * 60000 : 0;
    hapticVisualIntensity = 0;
    smoothedSpeed = 0;
    hapticPinkMix = 0;
    hapticPulseWave = 0;
    session.addEventListener("inputsourceschange", inspectInputs);

    // Escena WebXR mínima para mantener la sesión inmersiva activa.
    // Keep the Quest's per-eye render cost low so trigger input stays responsive.
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.xr.enabled = true;
    document.body.appendChild(renderer.domElement);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(palette.bg);
    scene.fog = new THREE.FogExp2(palette.fog, 0.11);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    camera = new THREE.PerspectiveCamera();
    scene.add(camera);
    xrMenuCanvas = document.createElement("canvas");
    xrMenuCanvas.width = 768;
    xrMenuCanvas.height = 900;
    xrMenuContext = xrMenuCanvas.getContext("2d");
    xrMenuTexture = new THREE.CanvasTexture(xrMenuCanvas);
    xrMenuMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.9),
      new THREE.MeshBasicMaterial({ map: xrMenuTexture, transparent: true, side: THREE.DoubleSide, depthTest: false })
    );
    // World-anchored panel: fixed just left of the user's initial forward view.
    xrMenuMesh.position.set(-0.5, 1.28, -1.1);
    xrMenuMesh.renderOrder = 1000;
    xrMenuMesh.visible = false;
    scene.add(xrMenuMesh);
    scene.add(new THREE.HemisphereLight(0xffd6df, 0x351020, 1.5));
    const particleCanvas = document.createElement("canvas");
    particleCanvas.width = 64;
    particleCanvas.height = 64;
    const particleContext = particleCanvas.getContext("2d");
    const particleGradient = particleContext.createRadialGradient(32, 32, 2, 32, 32, 32);
    particleGradient.addColorStop(0, "rgba(255,240,248,1)");
    particleGradient.addColorStop(0.38, "rgba(255,110,180,0.82)");
    particleGradient.addColorStop(0.72, "rgba(244,114,182,0.2)");
    particleGradient.addColorStop(1, "rgba(244,114,182,0)");
    particleContext.fillStyle = particleGradient;
    particleContext.fillRect(0, 0, 64, 64);
    const softParticleTexture = new THREE.CanvasTexture(particleCanvas);
    const particleCount = 48;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleVelocity = Array.from({ length: particleCount }, () => new THREE.Vector3());
    for (let i = 0; i < particleCount; i++) particlePositions[i * 3 + 1] = -100;
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particleMaterial = new THREE.PointsMaterial({ color: 0xff7ac6, map: softParticleTexture, size: 0.045, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    scene.add(new THREE.Points(particleGeometry, particleMaterial));
    const grid = new THREE.GridHelper(8, 24, palette.gridActive, palette.gridIdle);
    grid.material.transparent = true; grid.material.opacity = 0.28; scene.add(grid);
    const platform = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.46, 48), new THREE.MeshBasicMaterial({ color: palette.ringOuter, side: THREE.DoubleSide, transparent: true, opacity: 0.55 }));
    platform.rotation.x = -Math.PI / 2; platform.position.y = 0.01; scene.add(platform);
    const midPlatform = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.565, 48), new THREE.MeshBasicMaterial({ color: palette.ringInner, side: THREE.DoubleSide, transparent: true, opacity: 0.28 }));
    midPlatform.rotation.x = -Math.PI / 2; midPlatform.position.y = 0.015; scene.add(midPlatform);
    const innerPlatform = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.355, 48), new THREE.MeshBasicMaterial({ color: palette.ringInner, side: THREE.DoubleSide, transparent: true, opacity: 0.3 }));
    innerPlatform.rotation.x = -Math.PI / 2; innerPlatform.position.y = 0.012; scene.add(innerPlatform);
    pulseWaveMaterial = new THREE.MeshBasicMaterial({ color: 0xff5cb8, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    pulseWaveRing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.41, 48), pulseWaveMaterial);
    pulseWaveRing.rotation.x = -Math.PI / 2;
    pulseWaveRing.position.y = 0.018;
    pulseWaveRing.visible = false;
    scene.add(pulseWaveRing);
    const starCount = 180;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const radius = 4.5 + Math.random() * 5.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.55;
      starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = 0.3 + radius * Math.cos(phi);
      starPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starField = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: palette.outerIdle, size: 0.025, transparent: true, opacity: 0.55, depthWrite: false }));
    scene.add(starField);
    const idlePinkColor = new THREE.Color(palette.railIdle);
    const activePinkColor = new THREE.Color(palette.railActive);
    const softPinkColor = new THREE.Color(palette.ringInner);
    const idleGridColor = new THREE.Color(palette.gridIdle);
    const activeGridColor = new THREE.Color(palette.gridActive);
    const idleSceneColor = new THREE.Color(palette.bg);
    const pinkSceneColor = new THREE.Color(0x351020);
    const markerIdleColor = new THREE.Color(palette.markerIdle);
    const markerIdleEmissive = new THREE.Color(palette.markerEmissive);
    const coreIdleColor = new THREE.Color(palette.coreIdle);
    const outerIdleColor = new THREE.Color(palette.outerIdle);
    const guide = new THREE.Group();
    guide.position.set(0.25, 0, -0.8);
    const railMaterial = new THREE.MeshBasicMaterial({ color: palette.railIdle, transparent: true, opacity: 0.2 });
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.45, 24), railMaterial);
    rail.position.y = 1.05;
    guide.add(rail);
    const coreRail = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.45, 16), new THREE.MeshBasicMaterial({ color: palette.coreIdle }));
    coreRail.position.y = 1.05; guide.add(coreRail);
    const strokeRangeMat = new THREE.MeshBasicMaterial({ color: 0xff5cb8, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending });
    const strokeRangeBar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 12), strokeRangeMat);
    strokeRangeBar.position.y = 1.05;
    strokeRangeBar.visible = false;
    guide.add(strokeRangeBar);
    const capGeo = new THREE.SphereGeometry(0.045, 18, 18);
    const capMat = new THREE.MeshBasicMaterial({ color: palette.ringOuter });
    const lowCap = new THREE.Mesh(capGeo, capMat); lowCap.position.y = 0.825; guide.add(lowCap);
    const highCap = new THREE.Mesh(capGeo, capMat); highCap.position.y = 1.275; guide.add(highCap);
    const markerGroup = new THREE.Group(); markerGroup.position.set(0.25, 1.05, -0.8); scene.add(markerGroup);
    const markerMat = new THREE.MeshStandardMaterial({ color: palette.markerIdle, emissive: palette.markerEmissive, emissiveIntensity: 0.8 });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 24), markerMat); markerGroup.add(marker);
    markerMat.roughness = 0.2;
    markerMat.metalness = 0.25;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.006, 12, 28), new THREE.MeshBasicMaterial({ color: palette.ringOuter }));
    halo.rotation.x = Math.PI / 2; markerGroup.add(halo);
    const outerHalo = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.003, 10, 32), new THREE.MeshBasicMaterial({ color: palette.outerIdle, transparent: true, opacity: 0.6 }));
    outerHalo.rotation.y = Math.PI / 3; markerGroup.add(outerHalo);
    function setVisualArmedState(armed) {
      markerMat.color.setHex(armed ? palette.railActive : palette.markerIdle);
      markerMat.emissive.setHex(armed ? 0xb83262 : palette.markerEmissive);
      markerMat.emissiveIntensity = armed ? 1.1 : 0.8;
      halo.material.color.setHex(armed ? palette.railActive : palette.ringOuter);
      outerHalo.material.color.setHex(armed ? palette.ringInner : palette.outerIdle);
      coreRail.material.color.setHex(armed ? palette.railActive : palette.coreIdle);
      strokeRangeBar.visible = armed;
    }
    const tickGeo = new THREE.TorusGeometry(0.032, 0.003, 8, 20);
    for (const y of [0.9375, 1.05, 1.1625]) { const tick = new THREE.Mesh(tickGeo, new THREE.MeshBasicMaterial({ color: palette.ringInner })); tick.rotation.x = Math.PI / 2; tick.position.y = y; guide.add(tick); }
    scene.add(guide);
    const controllerModels = [renderer.xr.getController(0), renderer.xr.getController(1)];
    const controllerRings = [];
    for (const model of controllerModels) {
      model.addEventListener("connected", (event) => {
        model.userData.handedness = event.data?.handedness;
      });
      model.addEventListener("disconnected", () => {
        const hand = model.userData.handedness;
        if (hand === "left" || hand === "right") {
          controllerMotionSamples[hand] = null;
          movementSpeedByHand[hand] = 0;
        }
      });
      const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.11, 6, 12), new THREE.MeshStandardMaterial({ color: 0x321624, metalness: 0.45, roughness: 0.3 }));
      grip.rotation.x = Math.PI / 2;
      model.add(grip);
      const controllerRing = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.004, 10, 24), new THREE.MeshStandardMaterial({ color: palette.coreIdle, emissive: palette.ringOuter, emissiveIntensity: 0.75 }));
      controllerRing.position.set(0, 0.015, -0.055);
      controllerRing.rotation.x = Math.PI / 3;
      model.add(controllerRing);
      controllerRings.push({ model, ring: controllerRing });
      model.addEventListener("squeezestart", () => {
        updateSolacePause(!solaceConfig.paused);
        const source = findInputSource(model.userData.handedness);
        if (source) pulseSource(source, 0.35, 65);
      });
      scene.add(model);
    }
    await renderer.xr.setSession(session);
    renderer.setAnimationLoop((time, frame) => {
      renderFrame++;
      navigateSolaceMenu(frame);
      for (const model of controllerModels) {
        const hand = model.userData.handedness;
        if (hand !== "left" && hand !== "right") continue;
        const source = findInputSource(hand);
        const triggerPressed = Boolean(source && source.gamepad && source.gamepad.buttons[0] && source.gamepad.buttons[0].pressed);
        const wasPressed = pressedControllers.has(model);
        if (triggerPressed && !wasPressed) {
          pressedControllers.add(model);
          activeController = model;
          lastUsedController = model;
          controlCenterValue = readControllerAxis(model);
          solaceArmed = true;
          lastControllerValue = null;
          previousPoseTime = 0;
          recentPositions.length = 0;
          solaceModeStartedAt = performance.now();
          setVisualArmedState(true);
          if (source) pulseSource(source, 0.28, 55);
        } else if (!triggerPressed && wasPressed) {
          pressedControllers.delete(model);
          activeController = Array.from(pressedControllers).pop() || null;
          solaceArmed = Boolean(activeController);
          lastControllerValue = null;
          previousPoseTime = 0;
          recentPositions.length = 0;
          if (!solaceArmed) {
            setVisualArmedState(false);
            if (socket.connected) socket.emit("solace-motion", { speed: 0, active: false });
            remoteMotionActive = false;
          } else if (activeController) controlCenterValue = readControllerAxis(activeController);
        }
        if (!model.visible) continue;
        const currentY = model.position.y;
        const previous = controllerMotionSamples[hand];
        if (previous) {
          const sampleDt = Math.max(0.001, (time - previous.time) / 1000);
          const deltaY = Math.abs(currentY - previous.y);
          const effectiveDelta = deltaY < 0.002 ? 0 : deltaY;
          const sampleSpeed = Math.min(1, effectiveDelta / sampleDt / 0.45);
          movementSpeedByHand[hand] = movementSpeedByHand[hand] * 0.7 + sampleSpeed * 0.3;
        }
        controllerMotionSamples[hand] = { y: currentY, time };
      }
      hapticVisualIntensity *= hapticPinkMix > 0.25 ? 0.985 : 0.93;
      hapticPinkMix = Math.max(0, hapticPinkMix - (hapticVisualIntensity > 0.12 ? 0.004 : 0.025));
      hapticPulseWave *= 0.92;
      const activePink = Math.max(hapticPinkMix, Math.min(1, hapticVisualIntensity * 1.15));
      starField.material.opacity = 0.4 + activePink * 0.32 + Math.sin(time * 0.002) * 0.055;
      const energyLevel = Math.max(smoothedSpeed * 0.65, hapticVisualIntensity);
      particleMaterial.opacity = Math.min(0.92, activePink * 0.82 + hapticPulseWave * 0.18);
      particleMaterial.size = 0.032 + activePink * 0.025 + hapticPulseWave * 0.012;
      const positions = particleGeometry.attributes.position.array;
      // Keep the decorative particle simulation at about 20 Hz for Quest performance.
      for (let i = 0; i < particleCount; i++) {
        const j = i * 3;
        if (positions[j + 1] < -10 && activePink > 0.12 && renderFrame % 4 === 0 && Math.random() < 0.08 + activePink * 0.18) {
          positions[j] = (Math.random() - 0.5) * 1.1; positions[j + 1] = 0.55 + Math.random() * 0.9; positions[j + 2] = -0.8 + (Math.random() - 0.5) * 0.7;
          particleVelocity[i].set((Math.random() - 0.5) * 0.16, 0.22 + activePink * 0.5, (Math.random() - 0.5) * 0.16);
        }
        if (positions[j + 1] >= -10 && renderFrame % 4 === 0) {
          positions[j] += particleVelocity[i].x + Math.sin(time * 0.0018 + i) * 0.002;
          positions[j + 1] += particleVelocity[i].y * 0.012;
          positions[j + 2] += particleVelocity[i].z + Math.cos(time * 0.0015 + i) * 0.002;
          particleVelocity[i].y *= 0.992;
          if (positions[j + 1] > 2.4 || particleVelocity[i].y < 0.04) positions[j + 1] = -100;
        }
      }
      if (renderFrame % 4 === 0) particleGeometry.attributes.position.needsUpdate = true;
      if (renderFrame % 4 === 0) {
        platform.material.color.copy(idlePinkColor).lerp(activePinkColor, activePink);
        midPlatform.material.color.copy(softPinkColor).lerp(activePinkColor, activePink * 0.85);
        midPlatform.material.opacity = 0.2 + activePink * 0.22;
        innerPlatform.material.color.copy(softPinkColor).lerp(activePinkColor, activePink);
        railMaterial.color.copy(idlePinkColor).lerp(activePinkColor, activePink);
        grid.material.color.copy(idleGridColor).lerp(activeGridColor, activePink * 0.85);
        scene.fog.color.copy(idleSceneColor).lerp(pinkSceneColor, activePink * 0.45);
        markerMat.color.copy(markerIdleColor).lerp(softPinkColor, activePink);
        markerMat.emissive.copy(markerIdleEmissive).lerp(activePinkColor, activePink);
        markerMat.emissiveIntensity = 0.8 + activePink * 0.95 + hapticPulseWave * 0.35;
        coreRail.material.color.copy(coreIdleColor).lerp(activePinkColor, activePink);
        halo.material.color.copy(idlePinkColor).lerp(activePinkColor, activePink);
        outerHalo.material.color.copy(outerIdleColor).lerp(softPinkColor, activePink);
        for (const item of controllerRings) {
          const hand = item.model.userData.handedness;
          const ringEnergy = Math.max(activePink * 0.55, movementSpeedByHand[hand] || 0);
          item.ring.material.color.copy(idlePinkColor).lerp(activePinkColor, ringEnergy);
          item.ring.material.emissive.copy(coreIdleColor).lerp(activePinkColor, ringEnergy);
          item.ring.material.emissiveIntensity = 0.55 + ringEnergy * 1.3;
        }
      }
      if (shockwaveProgress > 0) {
        shockwaveProgress += 0.024;
        if (shockwaveProgress >= 1) {
          shockwaveProgress = 0;
          shockwaveStrength = 0;
          pulseWaveRing.visible = false;
          pulseWaveMaterial.opacity = 0;
        } else {
          const easeOut = 1 - Math.pow(1 - shockwaveProgress, 3);
          const scale = 0.85 + easeOut * 2.2;
          pulseWaveRing.scale.set(scale, scale, 1);
          pulseWaveMaterial.opacity = (1 - shockwaveProgress) * 0.72 * shockwaveStrength;
        }
      }
      halo.rotation.z += 0.02 + energyLevel * 0.12;
      outerHalo.rotation.x -= 0.015 + energyLevel * 0.08;
      marker.scale.setScalar(1 + energyLevel * 0.24);
      if (renderFrame % 4 === 0) starField.rotation.y += 0.0005;
      if (!activeController || (!activeController.visible && !pressedControllers.has(activeController))) {
        smoothedSpeed *= 0.92;
        renderer.render(scene, camera);
        return;
      }
      if (solaceConfig.paused) {
        if (remoteMotionActive && socket.connected) socket.emit("solace-motion", { speed: 0, active: false });
        remoteMotionActive = false;
        renderer.render(scene, camera);
        return;
      }
      if (solaceSessionEndsAt && time >= solaceSessionEndsAt) {
        updateSolacePause(true);
        status.textContent = "Límite de sesión alcanzado; Solace pausado.";
        renderer.render(scene, camera);
        return;
      }
      // Three.js actualiza la pose del mando durante el frame de WebXR.
      const axisValue = readControllerAxis(activeController);
      const clampedAxis = Math.max(controlCenterValue - controlHalfRange, Math.min(controlCenterValue + controlHalfRange, axisValue));
      const rawPosition = 100 - Math.round(((clampedAxis - (controlCenterValue - controlHalfRange)) / (controlHalfRange * 2)) * 100);
      const position = Math.round(solaceConfig.rangeMin + (rawPosition / 100) * (solaceConfig.rangeMax - solaceConfig.rangeMin));
      const visualPosition = (position - solaceConfig.rangeMin) / Math.max(1, solaceConfig.rangeMax - solaceConfig.rangeMin) * 100;
      markerGroup.position.set(0.25, 0.825 + visualPosition * 0.0045, -0.8);
      recentPositions.push({ time, position });
      while (recentPositions.length && time - recentPositions[0].time > 1200) recentPositions.shift();
      let minPos = 100;
      let maxPos = 0;
      for (const sample of recentPositions) {
        minPos = Math.min(minPos, sample.position);
        maxPos = Math.max(maxPos, sample.position);
      }
      const strokeRatio = Math.max(0.08, (maxPos - minPos) / 100);
      const configuredSpan = Math.max(1, solaceConfig.rangeMax - solaceConfig.rangeMin);
      const visualMinPos = ((minPos - solaceConfig.rangeMin) / configuredSpan) * 100;
      const visualMaxPos = ((maxPos - solaceConfig.rangeMin) / configuredSpan) * 100;
      strokeRangeBar.scale.y = Math.max(0.04, ((visualMaxPos - visualMinPos) / 100) * 0.45);
      strokeRangeBar.position.y = 0.825 + ((visualMinPos + visualMaxPos) / 200) * 0.45;
      strokeRangeMat.color.copy(idlePinkColor).lerp(activePinkColor, Math.max(activePink, 0.45));
      strokeRangeMat.opacity = 0.35 + Math.min(0.55, smoothedSpeed * 0.55 + activePink * 0.25);
      if (lastControllerValue !== null) {
        const dt = Math.max(0.001, (time - previousPoseTime) / 1000);
        const deltaY = Math.abs(axisValue - lastControllerValue);
        const effectiveDelta = deltaY < solaceConfig.deadzone ? 0 : deltaY;
        const rawSpeed = Math.min(1, effectiveDelta / dt / 0.45);
        smoothedSpeed = smoothedSpeed * 0.78 + rawSpeed * 0.22;
        let assistedSpeed = smoothedSpeed;
        if (solaceConfig.mode === "pulse") assistedSpeed = (Math.floor(time / 420) % 2 === 0) ? 0.75 : 0.08;
        else if (solaceConfig.mode === "wave") assistedSpeed = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(time * 0.003));
        else if (solaceConfig.mode === "escalate") assistedSpeed = Math.min(1, 0.15 + ((time - solaceModeStartedAt) / 20000) * 0.85);
        let outputSpeed = Math.min(solaceConfig.speedCap, applySolaceCurve(assistedSpeed));
        if (solaceSessionEndsAt) outputSpeed *= Math.max(0.07, Math.min(1, (solaceSessionEndsAt - time) / 3000));
        const sessionRemaining = solaceSessionEndsAt ? solaceSessionEndsAt - time : 0;
        const sessionHint = solaceSessionEndsAt ? (sessionRemaining <= 3000 ? " · apagado gradual" : " · temporizador activo") : "";
        document.querySelector("#solace-vr-readout").textContent = `${solaceConfig.mode} · recorrido ${position}% · velocidad ${Math.round(outputSpeed * 100)}%${sessionHint}`;
        hapticVisualIntensity = Math.max(hapticVisualIntensity, smoothedSpeed * 0.72);
        const hue = 0.96 - smoothedSpeed * 0.06;
        if (renderFrame % 4 === 0) {
          markerMat.color.setHSL(hue, 0.85, 0.66);
          markerMat.emissive.setHSL(0.93, 0.9, 0.42);
          coreRail.material.color.setHSL(hue, 0.88, 0.68);
        }
        if (time - lastMotionAt >= 180) {
          if (socket.connected) socket.emit("solace-motion", { speed: outputSpeed, position, minPos, maxPos, active: true });
          remoteMotionActive = socket.connected;
          lastMotionAt = time;
        }
      } else lastMotionAt = time;
      lastControllerValue = axisValue;
      previousPoseTime = time;
      renderer.render(scene, camera);
    });

    socket.emit("join-quest", document.querySelector("#room").value.trim());
    status.textContent = "Quest conectado. Esperando órdenes de vibración…";
    diagnostics.textContent += "Sesión immersive-vr iniciada.\n";
    diagnostics.textContent += "Menú 3D dentro de VR: botón B/Y para mostrar u ocultar.\n";
    inspectInputs();
    session.addEventListener("end", () => {
      solaceArmed = false;
      pressedControllers.clear();
      activeController = null;
      recentPositions.length = 0;
      controllerMotionSamples.left = null;
      controllerMotionSamples.right = null;
      movementSpeedByHand.left = 0;
      movementSpeedByHand.right = 0;
      shockwaveProgress = 0;
      shockwaveStrength = 0;
      for (const timer of holdTimers.values()) clearInterval(timer);
      holdTimers.clear();
      holdStates.clear();
      hapticVisualIntensity = 0;
      smoothedSpeed = 0;
      hapticPinkMix = 0;
      hapticPulseWave = 0;
      if (pulseWaveRing) pulseWaveRing.visible = false;
      if (pulseWaveMaterial) pulseWaveMaterial.opacity = 0;
      if (strokeRangeBar) strokeRangeBar.visible = false;
      solaceSessionEndsAt = 0;
      remoteMotionActive = false;
      document.body.classList.remove("xr-active");
      document.querySelector("#solace-xr-settings").open = false;
      xrMenuState.open = false;
      if (xrMenuMesh) xrMenuMesh.visible = false;
      if (socket.connected) socket.emit("solace-motion", { speed: 0, active: false });
      session = null;
      renderer.setAnimationLoop(null);
      renderer.domElement.remove();
      status.textContent = "Sesión cerrada. Vuelve a pulsar para reconectar.";
    });
  } catch (err) {
    status.textContent = "No se pudo iniciar WebXR: " + err.message;
    diagnostics.textContent += `Error WebXR: ${err.name}: ${err.message}\n`;
  }
});

document.querySelector("#room").addEventListener("change", () => {
  if (session) socket.emit("join-quest", document.querySelector("#room").value.trim());
});

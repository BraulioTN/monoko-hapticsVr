const status = document.querySelector("#status");
const diagnostics = document.querySelector("#diagnostics");
let session = null;
let scene, camera, renderer;
const socket = io();
diagnostics.textContent = `Origen seguro: ${window.isSecureContext ? "sí" : "no"}\nnavigator.xr: ${navigator.xr ? "disponible" : "no disponible"}\n`;

function inspectInputs() {
  if (!session) return;
  diagnostics.textContent += session.inputSources.length ? "" : "No hay controles detectados todavía.\n";
  for (const source of session.inputSources) {
    const gp = source.gamepad;
    diagnostics.textContent += `Control ${source.handedness || "sin mano"}: gamepad ${gp ? "sí" : "no"}, hapticActuators ${gp?.hapticActuators?.length || 0}, vibrationActuator ${gp?.vibrationActuator ? "sí" : "no"}\n`;
  }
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
function stopHold(hand) {
  const hands = hand === "both" ? ["left", "right"] : [hand];
  for (const side of hands) {
    clearInterval(holdTimers.get(side));
    holdTimers.delete(side);
    for (const source of session?.inputSources || []) if (source.handedness === side) stopSource(source);
  }
}

function startHold(data) {
  const hands = data.hand === "both" ? ["left", "right"] : [data.hand];
  for (const hand of hands) {
    clearInterval(holdTimers.get(hand));
    const pulse = () => {
      for (const source of session.inputSources) if (source.handedness === hand) pulseSource(source, data.intensity, 250);
    };
    pulse();
    holdTimers.set(hand, setInterval(pulse, 200));
  }
}

socket.on("connect", () => status.textContent = "Servidor conectado. Inicia WebXR para habilitar los controles.");
socket.on("disconnect", () => status.textContent = "Conexión perdida con el servidor.");

socket.on("haptic", (data) => {
  if (!session) return;
  let found = false;
  for (const source of session.inputSources) {
    if (!source.gamepad) continue;
    const matches = data.hand === "both" ||
      (data.hand === "left" && source.handedness === "left") ||
      (data.hand === "right" && source.handedness === "right");
    if (!matches) continue;
    if (data.action === "stop") { stopHold(data.hand); stopSource(source); }
    else if (data.action === "start") startHold(data);
    else found = pulseSource(source, data.intensity, data.duration) || found;
  }
  if (!found && data.action !== "stop") {
    status.textContent = "Orden recibida, pero el navegador no expone hápticos compatibles.";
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
    session.addEventListener("inputsourceschange", inspectInputs);

    // Escena WebXR mínima para mantener la sesión inmersiva activa.
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.xr.enabled = true;
    document.body.appendChild(renderer.domElement);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera();
    renderer.xr.setSession(session);
    renderer.setAnimationLoop(() => renderer.render(scene, camera));

    socket.emit("join-quest", document.querySelector("#room").value.trim());
    status.textContent = "Quest conectado. Esperando órdenes de vibración…";
    diagnostics.textContent += "Sesión immersive-vr iniciada.\n";
    inspectInputs();
    session.addEventListener("end", () => {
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

const status = document.querySelector("#status");
const diagnostics = document.querySelector("#diagnostics");
let session = null;
let scene, camera, renderer;
let solaceArmed = false;
const pressedTriggers = new Set();
let lastControllerY = null;
let lastMotionAt = 0;
let previousPoseTime = 0;
let renderFrame = 0;
let hapticVisualIntensity = 0;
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
    if (data.action === "stop") { stopHold(data.hand); stopSource(source); hapticVisualIntensity = 0; }
    else if (data.action === "start") { startHold(data); hapticVisualIntensity = Math.max(hapticVisualIntensity, data.intensity); }
    else { found = pulseSource(source, data.intensity, data.duration) || found; hapticVisualIntensity = Math.max(hapticVisualIntensity, data.intensity); }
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
    session.addEventListener("selectstart", (event) => {
      const hand = event.inputSource.handedness;
      if (hand !== "left" && hand !== "right") return;
      pressedTriggers.add(hand);
      solaceArmed = true;
      lastControllerY = null;
      previousPoseTime = 0;
      status.textContent = `Gatillo ${hand === "left" ? "izquierdo" : "derecho"} mantenido: mueve el mando arriba y abajo.`;
    });
    session.addEventListener("selectend", (event) => {
      pressedTriggers.delete(event.inputSource.handedness);
      solaceArmed = pressedTriggers.size > 0;
      lastControllerY = null;
      if (!solaceArmed) {
        socket.emit("solace-motion", { speed: 0, active: false });
        status.textContent = "Gatillo suelto. Solace detenido.";
      }
    });

    // Escena WebXR mínima para mantener la sesión inmersiva activa.
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.xr.enabled = true;
    document.body.appendChild(renderer.domElement);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090b16);
    scene.fog = new THREE.FogExp2(0x090b16, 0.12);
    camera = new THREE.PerspectiveCamera();
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e1b4b, 1.5));
    const particleCount = 40;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleVelocity = Array.from({ length: particleCount }, () => new THREE.Vector3());
    for (let i = 0; i < particleCount; i++) particlePositions[i * 3 + 1] = -100;
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particleMaterial = new THREE.PointsMaterial({ color: 0xff4f9a, size: 0.03, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    scene.add(new THREE.Points(particleGeometry, particleMaterial));
    const grid = new THREE.GridHelper(8, 24, 0x5149a5, 0x252344);
    grid.material.transparent = true; grid.material.opacity = 0.28; scene.add(grid);
    const guide = new THREE.Group();
    guide.position.set(0.25, 0, -0.8);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.7, 16), new THREE.MeshBasicMaterial({ color: 0x8c7bff }));
    rail.position.y = 1.05;
    guide.add(rail);
    const capGeo = new THREE.SphereGeometry(0.045, 18, 18);
    const capMat = new THREE.MeshBasicMaterial({ color: 0x8c7bff });
    const lowCap = new THREE.Mesh(capGeo, capMat); lowCap.position.y = 0.7; guide.add(lowCap);
    const highCap = new THREE.Mesh(capGeo, capMat); highCap.position.y = 1.4; guide.add(highCap);
    const markerGroup = new THREE.Group(); markerGroup.position.set(0.25, 1.05, -0.8); scene.add(markerGroup);
    const markerMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, emissive: 0x334155, emissiveIntensity: 0.8 });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 24), markerMat); markerGroup.add(marker);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.006, 12, 28), new THREE.MeshBasicMaterial({ color: 0x8c7bff }));
    halo.rotation.x = Math.PI / 2; markerGroup.add(halo);
    const tickGeo = new THREE.TorusGeometry(0.032, 0.003, 8, 20);
    for (const y of [0.875, 1.05, 1.225]) { const tick = new THREE.Mesh(tickGeo, new THREE.MeshBasicMaterial({ color: 0xb4b8ff })); tick.rotation.x = Math.PI / 2; tick.position.y = y; guide.add(tick); }
    scene.add(guide);
    const controllerModels = [renderer.xr.getController(0), renderer.xr.getController(1)];
    for (const model of controllerModels) {
      const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.13, 4, 10), new THREE.MeshStandardMaterial({ color: 0xdddfff, metalness: 0.15, roughness: 0.4 }));
      grip.rotation.x = Math.PI / 2;
      model.add(grip);
      scene.add(model);
    }
    renderer.xr.setSession(session);
    const refSpace = await session.requestReferenceSpace("local-floor").catch(() => session.requestReferenceSpace("local"));
    renderer.setAnimationLoop((time, frame) => {
      renderFrame++;
      hapticVisualIntensity *= 0.94;
      particleMaterial.opacity = Math.min(0.95, hapticVisualIntensity * 1.25);
      particleMaterial.size = 0.018 + hapticVisualIntensity * 0.03;
      const positions = particleGeometry.attributes.position.array;
      // Update particle simulation at 20 Hz instead of every XR frame.
      for (let i = 0; i < particleCount; i++) {
        const j = i * 3;
        if (positions[j + 1] < -10 && hapticVisualIntensity > 0.12 && renderFrame % 4 === 0 && Math.random() < hapticVisualIntensity * 0.35) {
          positions[j] = (Math.random() - 0.5) * 0.5; positions[j + 1] = 0.75 + Math.random() * 0.65; positions[j + 2] = -0.8 + (Math.random() - 0.5) * 0.25;
          particleVelocity[i].set((Math.random() - 0.5) * 0.5, 0.5 + hapticVisualIntensity * 2, (Math.random() - 0.5) * 0.4);
        }
        if (positions[j + 1] >= -10 && renderFrame % 4 === 0) {
          positions[j] += particleVelocity[i].x * 0.016; positions[j + 1] += particleVelocity[i].y * 0.016; positions[j + 2] += particleVelocity[i].z * 0.016;
          if (positions[j + 1] > 2.5) positions[j + 1] = -100;
        }
      }
      if (renderFrame % 4 === 0) particleGeometry.attributes.position.needsUpdate = true;
      halo.rotation.z += 0.02;
      renderer.render(scene, camera);
      if (!solaceArmed || !frame) return;
      const source = session.inputSources.find((item) => pressedTriggers.has(item.handedness) && item.gripSpace);
      if (!source) return;
      const pose = frame.getPose(source.gripSpace, refSpace);
      if (!pose) return;
      const y = pose.transform.position.y;
      markerGroup.position.set(0.25, Math.max(0.7, Math.min(1.4, y)), -0.8);
      if (lastControllerY !== null) {
        const dt = Math.max(0.001, (time - previousPoseTime) / 1000);
        const speed = Math.min(1, Math.abs(y - lastControllerY) / dt / 1.2);
        if (time - lastMotionAt >= 250) {
          socket.emit("solace-motion", { speed, active: true });
          lastMotionAt = time;
        }
      } else lastMotionAt = time;
      lastControllerY = y;
      previousPoseTime = time;
    });

    socket.emit("join-quest", document.querySelector("#room").value.trim());
    status.textContent = "Quest conectado. Esperando órdenes de vibración…";
    diagnostics.textContent += "Sesión immersive-vr iniciada.\n";
    inspectInputs();
    session.addEventListener("end", () => {
      solaceArmed = false;
      pressedTriggers.clear();
      socket.emit("solace-motion", { speed: 0, active: false });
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

/**
 * Computes an independent viewing direction from yaw and pitch in radians.
 * @param {number} yaw Horizontal angle.
 * @param {number} pitch Vertical angle.
 * @return {number[]} Unit direction in room coordinates.
 */
export function freeCameraDirection(yaw, pitch) {
  return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
}

/**
 * Moves a camera along its horizontal heading, right axis and vertical axis.
 * @param {number[]} position Current position in metres.
 * @param {number} yaw Horizontal heading in radians.
 * @param {Set<string>} keys Active movement commands.
 * @param {number} distance Maximum displacement in metres for this step.
 * @return {number[]} New position, with normalized diagonal speed.
 */
export function moveFreeCamera(position, yaw, keys, distance) {
  const forward = Number(keys.has('forward')) - Number(keys.has('back'));
  const right = Number(keys.has('right')) - Number(keys.has('left'));
  const up = Number(keys.has('up')) - Number(keys.has('down'));
  const scale = distance / Math.max(1, Math.hypot(forward, right, up));
  return [position[0] + (Math.sin(yaw) * forward + Math.cos(yaw) * right) * scale,
    position[1] + up * scale, position[2] + (-Math.cos(yaw) * forward + Math.sin(yaw) * right) * scale];
}

/**
 * Creates navigation independent of OrbitControls. Keyboard input is scoped to
 * the focused canvas, and movement frames exist only while input is held.
 * @param {*} THREE Local Three.js module.
 * @param {*} camera Perspective camera to move.
 * @param {HTMLCanvasElement} canvas Interactive surface.
 * @param {HTMLElement} panel Movement button container.
 * @param {function(): void} changed Redraw and reprioritize the active scene.
 * @return {!Object} Navigation lifecycle and pose operations.
 */
export function createWarehouseFreeCamera(THREE, camera, canvas, panel, changed) {
  let enabled = false, yaw = 0, pitch = 0, frame = 0, previous = 0;
  const keys = new Map(), pointers = new Map(), held = new Map();
  const bindings = {KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right', KeyE: 'up', KeyQ: 'down', ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right'};
  const listeners = new AbortController();
  const signal = listeners.signal;

  /** Applies the current orientation without moving the camera. */
  function orient() {
    const [x, y, z] = freeCameraDirection(yaw, pitch);
    camera.lookAt(new THREE.Vector3(camera.position.x + x, camera.position.y + y, camera.position.z + z));
    changed();
  }

  /** Clears input on mode changes, focus loss and disposal. */
  function stop() {
    keys.clear(); held.clear(); pointers.clear();
    cancelAnimationFrame(frame); frame = 0; previous = 0;
  }

  /**
   * Advances movement by elapsed time, not by frame count.
   * @param {number} now Animation frame timestamp in milliseconds.
   */
  function tick(now) {
    frame = 0;
    const commands = new Set([...keys.values(), ...held.values()]);
    if (!enabled || ![...commands].some(command => command !== 'fast')) {previous = 0; return;}
    const dt = previous ? Math.min(0.05, (now - previous) / 1000) : 0;
    previous = now;
    const p = camera.position;
    p.set(...moveFreeCamera([p.x, p.y, p.z], yaw, commands, dt * (commands.has('fast') ? 3 : 1.2)));
    orient();
    frame = requestAnimationFrame(tick);
  }

  /** Starts a movement frame if one is not already scheduled. */
  function start() {if (!frame) frame = requestAnimationFrame(tick);}

  /**
   * Changes the perspective zoom while maintaining the current position.
   * @param {number} factor Multiplicative zoom change.
   */
  function zoomBy(factor) {
    camera.zoom = Math.max(0.5, Math.min(3, camera.zoom * factor));
    camera.updateProjectionMatrix(); changed();
  }

  canvas.addEventListener('keydown', event => {
    const command = bindings[event.code] || (event.key === 'Shift' ? 'fast' : '');
    if (!enabled || !command || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault(); keys.set(event.code, command); start();
  }, {signal});
  canvas.addEventListener('keyup', event => {keys.delete(event.code);}, {signal});
  canvas.addEventListener('blur', () => {keys.clear();}, {signal});
  window.addEventListener('blur', stop, {signal});
  document.addEventListener('visibilitychange', () => {if (document.hidden) stop();}, {signal});
  canvas.addEventListener('pointerdown', event => {
    if (!enabled || event.button !== 0) return;
    canvas.focus({preventScroll: true});
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    canvas.setPointerCapture(event.pointerId);
  }, {signal});
  canvas.addEventListener('pointermove', event => {
    const old = pointers.get(event.pointerId);
    if (!enabled || !old) return;
    const next = [event.clientX, event.clientY];
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, next);
    if (other) {
      const before = Math.hypot(old[0] - other[0], old[1] - other[1]);
      const after = Math.hypot(next[0] - other[0], next[1] - other[1]);
      if (before > 5 && after > 5) zoomBy(after / before);
    } else {
      yaw += (next[0] - old[0]) * 0.004;
      pitch = Math.max(-1.5, Math.min(1.5, pitch - (next[1] - old[1]) * 0.004));
      orient();
    }
  }, {signal});
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {pointers.delete(/** @type {PointerEvent} */(event).pointerId);}, {signal});
  }
  canvas.addEventListener('wheel', event => {
    if (!enabled) return;
    event.preventDefault(); zoomBy(Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.003));
  }, {signal, passive: false});
  for (const element of panel?.querySelectorAll('button[data-camera-move]') || []) {
    const button = /** @type {HTMLButtonElement} */(element);
    button.addEventListener('pointerdown', event => {
      if (!enabled || event.button !== 0) return;
      event.preventDefault(); button.setPointerCapture(event.pointerId);
      held.set(event.pointerId, button.dataset.cameraMove);
      const p = camera.position;
      p.set(...moveFreeCamera([p.x, p.y, p.z], yaw, new Set([button.dataset.cameraMove]), 0.06));
      orient(); start();
    }, {signal});
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => {held.delete(/** @type {PointerEvent} */(event).pointerId);}, {signal});
    }
    button.addEventListener('click', event => {
      if (!enabled || event.detail !== 0) return;
      const p = camera.position;
      p.set(...moveFreeCamera([p.x, p.y, p.z], yaw, new Set([button.dataset.cameraMove]), 0.25)); orient();
    }, {signal});
  }
  return {
    /**
     * Activates navigation with the supplied position, orientation and zoom.
     * @param {{position: number[], yaw: number, pitch: number, zoom: number}} pose Camera pose.
     */
    activate(pose) {
      stop(); enabled = true; yaw = pose.yaw; pitch = pose.pitch;
      camera.position.set(...pose.position); camera.zoom = pose.zoom;
      camera.updateProjectionMatrix(); orient();
    },
    /** Stops navigation without resetting the camera pose. */
    deactivate() {enabled = false; stop();},
    /**
     * Captures the pose so selecting furniture does not reset navigation.
     * @return {{position: number[], yaw: number, pitch: number, zoom: number}} Current pose.
     */
    pose() {return {position: [camera.position.x, camera.position.y, camera.position.z], yaw, pitch, zoom: camera.zoom};},
    /** Releases input listeners and animation frames. */
    dispose() {enabled = false; stop(); listeners.abort();},
  };
}

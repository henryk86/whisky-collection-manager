import {request} from '../api.js';
import {t} from '../i18n/index.js';
import {warehouse3DGeometry, cameraDirection, groupCameraDirection, shelfIdAtHeight}
  from '../domain/warehouse-3d-model.js';
import {createFurnitureActivation} from './warehouse-furniture-activation.js';
import {createWarehouseBottleImages, warehouseBottleGeometry, warehouseBottlePriority} from './warehouse-bottle-images.js';
import {createWarehouseFreeCamera} from './warehouse-free-camera.js';
import {getWarehouseRenderPreferences} from '../domain/warehouse-render-preferences.js';

const PALETTE = {
  light: {
    background: 0xfaf9f6, floor: 0xf2efe9, frame: 0x656b70, board: 0xd7c5a4,
    cabinet: 0xddd0b9, door: 0xe1d3bb, drawer: 0xe9dbc6, glass: 0xb4d3d7,
    bottle: 0x547080, back: 0xe3ddd1, edge: 0x626b72,
  },
  dark: {
    background: 0x142130, floor: 0x243448, frame: 0xc7d0d7, board: 0x927c5c,
    cabinet: 0x586473, door: 0x738093, drawer: 0x718091, glass: 0x7294a4,
    bottle: 0xdbc18c, back: 0x495669, edge: 0xc9cfd6,
  },
};

/**
 * Create a new real 3D scene. No SVG, painter sorting or custom depth masks.
 *
 * @param {*} THREE Loaded Three.js module providing scene, mesh and material constructors.
 * @param {*} room Room model containing dimensions and furniture.
 * @param {!Object} warehouse Warehouse model being processed.
 * @param {!Object=} options Optional configuration; includeBottles=false builds furniture-only previews.
 * @return {!Object} Scene, furniture meshes, room bounds and material, visibility and cleanup operations.
 */
export function buildWarehouseThreeScene(THREE, room, warehouse, options = {}) {
  const theme = options.theme === 'dark' ? 'dark' : 'light';
  const c = PALETTE[theme];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(c.background);
  const all = new THREE.Group();
  scene.add(all);
  const geometryWarehouse = options.includeBottles === false ? {} : warehouse;
  const {objects, roomWidth, roomDepth, maxHeight} = warehouse3DGeometry(
    room, geometryWarehouse, options.isolatedId, options.contours
  );
  const selectables = [];
  const bottleImages = createWarehouseBottleImages(THREE, options.renderPreferences);
  const materials = new Map();
  let bottleGeometry;
  const bottleBatches = new Map();
  /**
   * Creates or reuses the material matching a scene part's color and appearance.
   *
   * @param {*} style Visual style or rendering properties.
   * @return {*} Cached or newly created mesh material for the scene style.
   */
  function material(style) {
    if (!materials.has(style)) materials.set(
      style,
      new THREE.MeshBasicMaterial({
        color: c[style] || c.board,
        transparent: style === 'glass', opacity: style === 'glass' ? 0.22 : 1,
        side: THREE.DoubleSide, depthWrite: style !== 'glass',
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      })
    );
    return materials.get(style);
  }
  const edgeMaterial = new THREE.LineBasicMaterial({
    color: c.edge, transparent: true, opacity: 0.8,
  });
  const highlightEdgeMaterial = new THREE.LineBasicMaterial({color: 0xffca58, transparent: false});
  const highlightMaterials = new Map();
  const byFurniture = new Map();
  const hiddenFurniture = new Set(options.hiddenIds || []);
  /**
   * Creates or reuses the material used to highlight a selected scene part.
   *
   * @param {*} style Visual style or rendering properties.
   * @return {*} Cached or newly created highlighted mesh material for the scene style.
   */
  function highlightedMaterial(style) {
    if (!highlightMaterials.has(style)) {
      const mat = material(style).clone();
      mat.color.lerp(new THREE.Color(0xffcb58), 0.55);
      if (style === 'glass') mat.opacity = 0.56;
      highlightMaterials.set(style, mat);
    }
    return highlightMaterials.get(style);
  }
  let highlightedId = null;
  /**
   * Highlights a visible furniture item and restores the previous selection's materials.
   *
   * @param {*} id Identifier of the affected record.
   * @return {*} Identifier of the highlighted item, or null when none is eligible.
   */
  function setHighlightedFurniture(id) {
    const next = byFurniture.has(id) && !hiddenFurniture.has(id) ? id : null;
    if (highlightedId === next) return highlightedId;
    /**
     * Switches the meshes and edge materials belonging to a furniture item between normal and highlighted colors.
     *
     * @param {*} owner Furniture owner identifier whose meshes should be highlighted.
     * @param {*} active Whether the owner is currently highlighted.
     */
    function apply(owner, active) {
      for (const mesh of byFurniture.get(owner) || []) {
        const style = mesh.userData.style;
        const nextMaterial = active ? highlightedMaterial(style) : material(style);
        if (mesh.userData.role === 'bottle') bottleImages.setFallbackMaterial(mesh, nextMaterial);
        else mesh.material = nextMaterial;
        if (mesh.children[0]) mesh.children[0].material = active ? highlightEdgeMaterial : edgeMaterial;
      }
    }
    if (highlightedId) apply(highlightedId, false);
    highlightedId = next;
    if (highlightedId) apply(highlightedId, true);
    refreshBottleBatches();
    return highlightedId;
  }

  /**
   * Adds a furniture box or a bottle silhouette, recording its owner and role.
   *
   * @param {*} part Geometry descriptor for a single room or furniture part.
   * @param {*} owner Identifier of the furniture owning the mesh.
   */
  function piece(part, owner) {
    const bottle = part.role === 'bottle';
    if (bottle && !bottleGeometry) bottleGeometry = warehouseBottleGeometry(THREE, [1, 1, 1]);
    const geo = bottle ? bottleGeometry : new THREE.BoxGeometry(...part.size);
    const mesh = new THREE.Mesh(geo, material(part.style));
    mesh.position.set(...part.center);
    mesh.userData.furnitureId = owner;
    mesh.visible = !hiddenFurniture.has(owner);
    mesh.userData.role = part.role;
    mesh.userData.style = part.style;
    if (bottle) {
      mesh.userData.bottleId = part.bottleId;
      // All fallback bottles share a unit silhouette. Scale the instance matrix
      // rather than creating a separate draw call for every measured dimension.
      const radiusScale = Math.min(part.size[0] / 2, part.size[1] * 0.21) / 0.21;
      mesh.scale.set(radiusScale, part.size[1], radiusScale);
      bottleImages.register(mesh, part);
      // Keep individual meshes for existing picking and optional image planes.
      // Only their shared, untextured representation is submitted to WebGL.
      const batchKey = owner;
      if (!bottleBatches.has(batchKey)) bottleBatches.set(batchKey, {owner, geo, meshes: [], batch: null});
      bottleBatches.get(batchKey).meshes.push(mesh);
    } else {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMaterial);
      mesh.add(edges);
    }
    all.add(mesh);
    selectables.push(mesh);
    if (!byFurniture.has(owner)) byFurniture.set(owner, []);
    byFurniture.get(owner).push(mesh);
  }
  for (const item of objects) for (const part of item.parts) piece(part, item.id);
  for (const group of bottleBatches.values()) {
    group.batch = new THREE.InstancedMesh(group.geo, material('bottle'), group.meshes.length);
    all.add(group.batch);
  }

  /**
   * Updates instanced fallback geometry after texture or furniture changes.
   * Layer 1 keeps individual fallback picking meshes out of the camera render;
   * the raycaster enables both layers, so existing compartment picking remains intact.
   */
  function refreshBottleBatches() {
    for (const {owner, meshes, batch} of bottleBatches.values()) {
      let count = 0;
      for (const mesh of meshes) {
        const pictured = bottleImages.hasImage(mesh);
        mesh.layers.set(pictured ? 0 : 1);
        if (!mesh.visible || pictured) continue;
        mesh.updateMatrix();
        batch.setMatrixAt(count++, mesh.matrix);
      }
      batch.count = count;
      batch.visible = count > 0;
      batch.material = highlightedId === owner ? highlightedMaterial('bottle') : material('bottle');
      batch.instanceMatrix.needsUpdate = true;
      if (count) batch.computeBoundingSphere();
    }
  }
  refreshBottleBatches();
  /**
   * Changes a furniture item's visibility and clears its highlight when hidden.
   *
   * @param {*} id Identifier of the affected record.
   * @param {boolean} visible Whether meshes belonging to the furniture are shown.
   * @return {boolean} True if the scene contains the requested furniture item.
   */
  function setFurnitureVisible(id, visible) {
    if (!byFurniture.has(id)) return false;
    setFurnitureVisibilities([[id, visible]]);
    return true;
  }

  /**
   * Changes several furniture items before rebuilding instanced bottle meshes once.
   * @param {!Array<!Array>} changes Furniture IDs paired with visibility.
   * @return {boolean} Whether a known item was changed.
   */
  function setFurnitureVisibilities(changes) {
    let changed = false;
    for (const [id, visible] of changes) {
      if (!byFurniture.has(id) || hiddenFurniture.has(id) === !visible) continue;
      if (visible) hiddenFurniture.delete(id); else hiddenFurniture.add(id);
      for (const mesh of byFurniture.get(id)) mesh.visible = visible;
      changed = true;
    }
    if (changed) {
      if (highlightedId && hiddenFurniture.has(highlightedId)) setHighlightedFurniture(null);
      else refreshBottleBatches();
    }
    return changed;
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(roomWidth, 0.035, roomDepth), new THREE.MeshBasicMaterial({color: c.floor}));
  floor.position.set(roomWidth / 2, -0.045, roomDepth / 2);
  all.add(floor);
  const grid = new THREE.GridHelper(
    Math.max(roomWidth, roomDepth),
    Math.max(2, Math.ceil(Math.max(roomWidth, roomDepth))),
    c.edge,
    c.edge
  );
  grid.position.set(roomWidth / 2, -0.021, roomDepth / 2);
  grid.material.opacity = 0.12; grid.material.transparent = true;
  // GridHelper lines extend outside rectangular rooms; the actual floor remains
  // bounded.
  all.add(grid);

  /**
   * Shows the floor and grid for downward or horizontal views only. An upward
   * orthographic view would otherwise be blocked by the underside of the floor.
   *
   * @param {boolean} visible Whether the floor and grid should be rendered.
   */
  function setFloorVisible(visible) {
    floor.visible = visible;
    grid.visible = visible;
  }

  /**
   * Returns world-space opaque furniture bounds for the current visibility state.
   * Glass doors and bottle geometry must not hide otherwise visible cutouts.
   * @return {{min: number[], max: number[]}[]} Opaque box bounds.
   */
  function opaqueBoxes() {
    return objects.filter(item => !hiddenFurniture.has(item.id)).flatMap(item =>
      item.parts.filter(part => part.role !== 'bottle' && part.style !== 'glass').map(part => ({
        min: part.center.map((coordinate, axis) => coordinate - part.size[axis] / 2),
        max: part.center.map((coordinate, axis) => coordinate + part.size[axis] / 2),
      })));
  }

  /**
   * Updates the scene background, furniture materials, floor and grid for the selected color scheme.
   *
   * @param {*} next Next candidate state or entry.
   */
  const setTheme = next => {
    const palette = PALETTE[next === 'dark' ? 'dark' : 'light'];
    scene.background.setHex(palette.background);
    for (const [style, mat] of materials) mat.color.setHex(palette[style] || palette.board);
    edgeMaterial.color.setHex(palette.edge);
    for (const [style, mat] of highlightMaterials) {
      mat.color.setHex(palette[style] || palette.board).lerp(new THREE.Color(0xffcb58), 0.55);
    }
    floor.material.color.setHex(palette.floor);
    grid.material.color.setHex(palette.edge);
  };

  /**
   * Releases the geometries and materials allocated by the room scene.
   */
  const dispose = () => {
    bottleImages.dispose();
    const geometries = new Set();
    all.traverse(obj => {if (obj.geometry) geometries.add(obj.geometry);});
    for (const geometry of geometries) geometry.dispose();
    for (const {batch} of bottleBatches.values()) batch.dispose();
    for (const mat of materials.values()) mat.dispose();
    edgeMaterial.dispose(); highlightEdgeMaterial.dispose();
    for (const mat of highlightMaterials.values()) mat.dispose();
    floor.material.dispose(); grid.material.dispose();
  };
  return {
    scene,
    objects,
    selectables,
    bottleImages,
    refreshBottleBatches,
    opaqueBoxes,
    roomWidth,
    roomDepth,
    maxHeight,
    setTheme,
    setFloorVisible,
    setHighlightedFurniture,
    setFurnitureVisible,
    setFurnitureVisibilities,
    dispose,
  };
}

/**
 * Orthographic framing with a small, predictable margin. The dominant
 * projected dimension uses about 92% of the available viewport at 100% zoom.
 *
 * @param {number} projectedWidth Scene width projected onto the camera plane.
 * @param {number} projectedHeight Scene height projected onto the camera plane.
 * @param {number} aspect Viewport width divided by height.
 * @return {number} Required vertical half-extent of the orthographic frustum.
 */
export function warehouseCameraHalfHeight(projectedWidth, projectedHeight,
  aspect) {
  const dominant = Math.max(projectedHeight, projectedWidth / Math.max(aspect, 0.2));
  return dominant * 0.535 + 0.035;
}

/**
 * Computes the combined world-space bounds of the selected furniture geometry.
 * @param {!Array<!Object>} objects Scene objects with generated mesh parts.
 * @param {!Array<string>} ids Selected furniture identifiers.
 * @return {?{min: number[], max: number[]}} Bounding box, or null for an empty selection.
 */
export function warehouseGroupBounds(objects, ids) {
  const selected = new Set(ids);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const item of objects) if (selected.has(item.id)) for (const part of item.parts) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], part.center[axis] - part.size[axis] / 2);
      max[axis] = Math.max(max[axis], part.center[axis] + part.size[axis] / 2);
    }
  }
  return min.every(Number.isFinite) ? {min, max} : null;
}

/**
 * Fit projected room bounds to the orthographic frustum, independent of zoom.
 *
 * @param {*} THREE Loaded Three.js module providing vector and camera helpers.
 * @param {*} camera Orthographic camera to position and frame.
 * @param {number} roomWidth Room width in metres.
 * @param {number} roomDepth Room depth in metres.
 * @param {number} maxHeight Maximum scene height in metres.
 * @param {*} corner Corner of the furniture footprint.
 * @param {number} aspect Viewport width divided by height.
 * @param {number=} zoom Map scale used for projection.
 * @param {?{min: number[], max: number[]}=} bounds Optional group bounding box.
 * @param {?number[]=} frontDirection Horizontal direction toward the camera for a frontal group view.
 * @return {*} World-space center vector used as the camera target.
 */
export function frameWarehouseCamera(
  THREE,
  camera,
  roomWidth,
  roomDepth,
  maxHeight,
  corner,
  aspect,
  zoom = 100,
  bounds = null,
  frontDirection = null
) {
  const [sx, sz] = frontDirection || cameraDirection(corner);
  const min = bounds?.min || [0, -0.1, 0], max = bounds?.max || [roomWidth, maxHeight, roomDepth];
  const centre = bounds ? new THREE.Vector3(...min.map((value, axis) => (value + max[axis]) / 2)) : new THREE.Vector3(roomWidth / 2, maxHeight / 2, roomDepth / 2);
  const distance = (bounds ? Math.max(...max.map((value, axis) => value - min[axis])) : Math.max(roomWidth, roomDepth, maxHeight)) * 2.2 + 4;
  camera.position.set(centre.x + sx * distance, centre.y + (frontDirection ? 0 : distance * 0.85), centre.z + sz * distance);
  camera.up.set(0, 1, 0);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  const projected = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (
    const z of [min[2], max[2]]) {
    projected.push(new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse));
  }
  /**
   * Measures the projected extent along one camera-plane axis.
   *
   * @param {*} axis Coordinate axis used to determine the projected scene bounds.
   * @return {number} Difference between the maximum and minimum projected coordinates.
   */
  const range = (axis) => Math.max(...projected.map(p => p[axis])) - Math.min(...projected.map(p => p[axis]));
  const halfH = warehouseCameraHalfHeight(range('x'), range('y'), aspect);
  camera.left = -halfH * aspect; camera.right = halfH * aspect;
  camera.top = halfH; camera.bottom = -halfH;
  camera.near = 0.1; camera.far = distance * 10;
  camera.zoom = Math.max(0.5, Math.min(3, Number(zoom) / 100));
  camera.updateProjectionMatrix();
  return centre;
}

/**
 * Configures the interactive orbit, including upward views up to 30 degrees
 * above the horizontal. The default room framing remains unchanged.
 *
 * @param {!import('/vendor/three/addons/controls/OrbitControls.js').OrbitControls} controls Camera controls for the room.
 */
export function configureWarehouseOrbit(controls) {
  controls.enableDamping = false;
  controls.enableZoom = true;
  controls.enablePan = true;
  controls.enableRotate = true;
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI * 2 / 3;
}

/**
 * Mount only when the 3D tab is visible. All imports load from local npm
 * files.
 *
 * @param {*} viewport DOM element that hosts the WebGL canvas.
 * @param {!Object} options2 Destructured options for this operation.
 * @return {!Promise<(!Object)>} Scene handle for disposal, zoom and highlighting, or an inactive handle if the viewport is disconnected.
 */
export async function mountWarehouseThree(
  viewport,
  {
    room,
    warehouse,
    corner = 'nw',
    zoom = 100,
    hiddenIds = [],
    focusedId = null,
    cameraState = null,
    signal,
    onSelect,
    onOpenShelf = () => {}
  }
) {
  if (!viewport || !viewport.isConnected || signal?.aborted) return {
    /**
     * No scene resources require disposal when the viewport is not connected.
     */
    dispose() {},
    /**
     * Rejects zoom changes when no scene is mounted.
     * @return {boolean} Always false because no camera is available.
     */
    setZoom() {return false;},
    /**
     * Ignores furniture highlights when no scene is mounted.
     */
    setHighlightedFurniture() {},
  };
  const [THREE, {OrbitControls}, measured] = await Promise.all([
    import('/vendor/three.module.js'), import('/vendor/three/addons/controls/OrbitControls.js'),
    request(`/api/warehouse/rooms/${encodeURIComponent(room.id)}/contours`, {signal}).catch(() => ({})),
  ]);
  const contours = new Map(Object.entries(measured || {}));
  if (!viewport.isConnected || signal?.aborted) return {
    /**
     * No scene resources require disposal when WebGL is unavailable.
     */
    dispose() {},
    /**
     * Rejects zoom changes when WebGL is unavailable.
     * @return {boolean} Always false because no camera is available.
     */
    setZoom() {return false;},
    /**
     * Ignores furniture highlights when WebGL is unavailable.
     */
    setHighlightedFurniture() {},
  };
  const canvas = document.createElement('canvas');
  canvas.className = 'warehouse-three-canvas';
  canvas.setAttribute('aria-label', 'Dreidimensionaler Raumplan');
  canvas.dataset.hiddenFurniture = hiddenIds.join(',');
  canvas.tabIndex = 0;
  const overlay = /** @type {HTMLElement} */(viewport.querySelector('.warehouse-camera-overlay'));
  const movement = /** @type {HTMLElement} */(viewport.querySelector('.warehouse-free-movement'));
  viewport.replaceChildren(canvas, ...[overlay, movement].filter(Boolean));
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: true,
      alpha: false, powerPreference: 'low-power',
    });
  }
  catch (error) {
    viewport.textContent = t('warehouse.view.webglUnavailable'); return {
      /**
       * No scene resources require disposal after renderer initialization fails.
       */
      dispose() {},
      /**
       * Rejects zoom changes after renderer initialization fails.
       * @return {boolean} Always false because no camera is available.
       */
      setZoom() {return false;},
      /**
       * Ignores furniture highlights after renderer initialization fails.
       */
      setHighlightedFurniture() {},
    };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const theme = document.documentElement.dataset.theme;
  const model = buildWarehouseThreeScene(THREE, room, warehouse, {
    hiddenIds,
    theme,
    renderPreferences: getWarehouseRenderPreferences(),
    contours,
  });
  const orbitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  const perspective = new THREE.PerspectiveCamera(65, 1, 0.025, 1000);
  let camera = /** @type {import('/vendor/three.module.js').OrthographicCamera|import('/vendor/three.module.js').PerspectiveCamera} */(orbitCamera);
  const controls = new OrbitControls(orbitCamera, canvas);
  configureWarehouseOrbit(controls);
  let cameraZoom = Number(zoom) || 100;
  let textureTimer;
  let free = false;
  let selectedFurnitureId = focusedId;
  let freePose = cameraState;
  let groupBounds = null;
  let groupFrontDirection = null;
  const navigation = createWarehouseFreeCamera(THREE, perspective, canvas, movement, cameraChanged);
  const cameraListeners = new AbortController();
  /**
   * Renders the current room scene and records its camera zoom percentage.
   */
  function render() {
    if (!free) cameraZoom = orbitCamera.zoom * 100;
    model.setFloorVisible(free ? perspective.position.y >= 0 : orbitCamera.position.y >= controls.target.y);
    model.bottleImages.faceCamera(camera);
    renderer.render(model.scene, camera);
  }

  /**
   * Resizes the renderer and adjusts projection without losing the current view.
   * @param {boolean=} reset Whether to restore the initial orbit position.
   */
  function resize(reset = false) {
    const width = Math.max(1, viewport.clientWidth), height = Math.max(1, viewport.clientHeight);
    renderer.setSize(width, height, false);
    perspective.aspect = width / height;
    perspective.updateProjectionMatrix();
    if (free) {cameraChanged(); return;}
    const previousPosition = new THREE.Vector3().copy(orbitCamera.position);
    const previousTarget = new THREE.Vector3().copy(controls.target);
    const target = frameWarehouseCamera(
      THREE,
      orbitCamera,
      model.roomWidth,
      model.roomDepth,
      model.maxHeight,
      corner,
      width / height,
      cameraZoom,
      groupBounds,
      groupFrontDirection
    );
    if (!reset) orbitCamera.position.copy(previousPosition);
    controls.target.copy(reset ? target : previousTarget);
    controls.update(); render();
    refreshTextures();
  }

  /** Synchronizes the instanced fallback geometry before displaying newly loaded images. */
  function redrawTextures() {
    model.refreshBottleBatches();
    render();
  }

  /** Reprioritizes pictures using the current camera after movement settles. */
  function refreshTextures() {
    clearTimeout(textureTimer);
    camera.updateMatrixWorld();
    const direction = camera.getWorldDirection(new THREE.Vector3());
    const occlusion = {direction: [-direction.x, -direction.y, -direction.z], boxes: model.opaqueBoxes(),
      position: free ? [camera.position.x, camera.position.y, camera.position.z] : undefined};
    const priorities = new Map();
    model.bottleImages.loadVisible(redrawTextures, (entry, retained) => {
      // Ranking/occlusion is calculated once per camera update, not for each
      // asynchronous texture completion.
      if (!priorities.has(entry.mesh)) priorities.set(entry.mesh, warehouseBottlePriority(
        THREE, entry.part, camera, canvas.height, retained, entry.mesh.userData.furnitureId === selectedFurnitureId, occlusion));
      return priorities.get(entry.mesh);
    });
  }

  /** Renders camera movement immediately while coalescing expensive texture ranking. */
  function cameraChanged() {
    render();
    model.bottleImages.pause();
    clearTimeout(textureTimer);
    textureTimer = setTimeout(refreshTextures, 100);
  }

  /**
   * Switches projections without rebuilding the scene or texture cache.
   * @param {boolean} enabled Whether free navigation is requested.
   */
  function setFree(enabled) {
    if (free === enabled) return;
    if (free) {freePose = navigation.pose(); navigation.deactivate();}
    free = enabled;
    controls.enabled = !free;
    camera = free ? perspective : orbitCamera;
    canvas.dataset.cameraMode = free ? 'free' : 'orbit';
    if (movement) movement.hidden = !free;
    for (const button of overlay?.querySelectorAll('[data-camera-mode]') || []) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-camera-mode') === canvas.dataset.cameraMode));
    }
    if (free) {
      const direction = new THREE.Vector3().subVectors(controls.target, orbitCamera.position).normalize();
      navigation.activate(freePose || {
        position: [model.roomWidth / 2, 1.5, model.roomDepth / 2],
        yaw: Math.atan2(direction.x, -direction.z), pitch: Math.asin(direction.y), zoom: 1,
      });
    } else cameraChanged();
  }

  /** Restores the original room overview and discards the free-camera pose. */
  function resetCamera() {
    setFree(false); freePose = null; cameraZoom = Number(zoom) || 100; resize(true);
  }
  canvas.dataset.cameraMode = 'orbit';
  if (overlay) {
    overlay.hidden = false;
    for (const button of overlay.querySelectorAll('[data-camera-mode]')) {
      button.addEventListener('click', () => {setFree(button.getAttribute('data-camera-mode') === 'free'); canvas.focus({preventScroll: true});}, {signal: cameraListeners.signal});
    }
    overlay.querySelector('[data-camera-reset]')?.addEventListener('click', resetCamera, {signal: cameraListeners.signal});
  }
  controls.addEventListener('change', cameraChanged);
  /** Recalculates the projection after layout or fullscreen changes. */
  function onResize() {resize();}
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
  observer?.observe(viewport);
  if (!observer) window.addEventListener('resize', onResize);
  resize(true);
  if (cameraState) setFree(true);
  const ray = new THREE.Raycaster();
  ray.layers.enable(1);
  let down = null;
  const activation = createFurnitureActivation(
    onSelect,
    (_furnitureId, shelfId) => {
      if (shelfId) onOpenShelf(shelfId);
    }
  );
  const furnitureById = new Map((room.furniture || []).map(item => [item.id, item]));
  /**
   * Records the initial pointer position for distinguishing clicks from camera gestures.
   *
   * @param {*} e Pointer-down event used to record the initial picking position.
   */
  function pointerDown(e) {
    if (down || e.button !== 0 || !e.isPrimary) {down = null; return;}
    down = {x: e.clientX, y: e.clientY, id: e.pointerId};
  }

  /**
   * Raycasts a stationary pointer release into selectable furniture meshes and dispatches activation.
   *
   * @param {*} e Pointer-up event used to distinguish a click from camera movement.
   */
  function pointerUp(e) {
    if (!down || down.id !== e.pointerId || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) {down = null; return;}
    down = null;
    const rect = canvas.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(model.selectables.filter(mesh => mesh.visible), false)[0];
    const furnitureId = hit?.object?.userData?.furnitureId;
    if (furnitureId) {
      const shelfId = shelfIdAtHeight(furnitureById.get(furnitureId), hit.point.y);
      // Selection stays furniture-wide; only a double-click into the
      // same physical bay can open that bay's occupied contents.
      activation.activate(furnitureId, shelfId);
    }
  }
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', event => {
    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 7) down = null;
  }, {signal: cameraListeners.signal});
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('pointercancel', () => {down = null;}, {signal: cameraListeners.signal});
  let disposed = false;
  const removalObserver = typeof MutationObserver === 'undefined' ? null :
    new MutationObserver(() => {if (!viewport.isConnected) handle.dispose();});
  removalObserver?.observe(document.body, {childList: true, subtree: true});
  const themeObserver = typeof MutationObserver === 'undefined' ? null :
    new MutationObserver(() => {
      model.setTheme(document.documentElement.dataset.theme); render();
    });
  themeObserver?.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
  // The renderer must be disposed on every tab switch and DOM removal.
  const handle = {
    /**
     * Releases the mounted room scene, observers, pointer listeners, controls and renderer.
     */
    dispose() {
      if (disposed) return; disposed = true; activation.cancel(); removalObserver?.disconnect();
      themeObserver?.disconnect(); observer?.disconnect();
      if (!observer) window.removeEventListener('resize', onResize);
      clearTimeout(textureTimer);
      navigation.dispose(); cameraListeners.abort();
      controls.removeEventListener('change', cameraChanged); controls.dispose();
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointerup', pointerUp);
      model.dispose(); renderer.dispose(); renderer.forceContextLoss();
      canvas.remove();
    },
    /**
     * Updates furniture visibility and refreshes the canvas's hidden-item metadata.
     *
     * @param {*} id Identifier of the affected record.
     * @param {boolean} visible Whether the furniture should remain visible in the scene.
     * @return {boolean} True if the requested furniture visibility was applied.
     */
    setFurnitureVisible(id, visible) {return handle.setFurnitureVisibilities([[id, visible]]);},
    /**
     * Applies group or single-item visibility with one scene redraw.
     * @param {!Array<!Array>} changes Furniture IDs and desired visibility.
     * @return {boolean} Whether the scene changed.
     */
    setFurnitureVisibilities(changes) {
      if (disposed || !model.setFurnitureVisibilities(changes)) return false;
      canvas.dataset.hiddenFurniture = (room.furniture || []).filter(item =>
        !model.selectables.some(mesh => mesh.userData.furnitureId === item.id && mesh.visible)).map(item => item.id).join(',');
      if (changes.some(([id, visible]) => !visible && canvas.dataset.highlightedFurniture === id)) canvas.dataset.highlightedFurniture = '';
      render();
      refreshTextures();
      return true;
    },
    /**
     * Saves the complete camera pose before entering a temporary group focus.
     * @return {?Object} Orbit and free-camera state.
     */
    captureCameraPose() {
      if (disposed) return null;
      return {position: [orbitCamera.position.x, orbitCamera.position.y, orbitCamera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z], zoom: orbitCamera.zoom, corner,
        free, freePose: free ? navigation.pose() : freePose};
    },
    /**
     * Fits the existing orbit camera to the group's geometry using the automatic front or selected corner.
     * @param {!Array<string>} ids Group member identifiers.
     * @param {number=} groupZoom Selected zoom percentage.
     * @param {string=} groupCorner Selected corner for manual framing or automatic tie-breaking.
     * @param {boolean=} faceFront Whether automatic frontal framing is enabled.
     * @return {boolean} Whether the group could be framed.
     */
    frameGroup(ids, groupZoom = 100, groupCorner = corner, faceFront = true) {
      if (disposed) return false;
      const bounds = warehouseGroupBounds(model.objects, ids);
      if (!bounds) return false;
      groupBounds = bounds;
      corner = groupCorner;
      const selected = new Set(ids);
      groupFrontDirection = faceFront ? groupCameraDirection(room.furniture.filter(item => selected.has(item.id)), corner) : null;
      setFree(false); freePose = null; cameraZoom = groupZoom;
      resize(true);
      return true;
    },
    /**
     * Restores the previous orbit or free-camera position and projection.
     * @param {?Object} pose Captured pose, or null to reset the overview.
     */
    restoreCameraPose(pose) {
      if (disposed) return;
      groupBounds = null; groupFrontDirection = null; setFree(false);
      if (!pose) {resetCamera(); return;}
      corner = pose.corner;
      cameraZoom = pose.zoom * 100;
      resize(true);
      orbitCamera.position.set(pose.position[0], pose.position[1], pose.position[2]);
      controls.target.set(pose.target[0], pose.target[1], pose.target[2]);
      controls.update(); freePose = pose.freePose;
      if (pose.free) setFree(true); else cameraChanged();
    },
    /**
     * Updates the room highlight and redraws the canvas unless disposed.
     *
     * @param {*} id Identifier of the affected record.
     */
    setHighlightedFurniture(id) {
      if (disposed) return;
      const highlighted = model.setHighlightedFurniture(id);
      canvas.dataset.highlightedFurniture = highlighted || '';
      render();
    },
    /**
     * Reprioritizes the selected furniture's textures in the live scene.
     * @param {?string} id Selected furniture identifier, or null to clear it.
     */
    setFocusedFurniture(id) {
      if (disposed || selectedFurnitureId === id) return;
      selectedFurnitureId = id;
      refreshTextures();
    },
    /**
     * Captures a free-camera pose for a same-room rerender.
     * @return {?Object} Current free pose, or null in orbit mode.
     */
    getCameraState() {return free ? navigation.pose() : null;},
    /**
     * Applies the shared zoom selector to the active projection.
     * @param {*} value Requested zoom percentage.
     * @return {boolean} Whether the zoom was accepted.
     */
    setZoom(value) {
      const next = Number(value); if (![100, 150, 200].includes(next)) return false;
      // Camera frustum stays fixed; zoom changes scene scale without stretching
      // the canvas.
      camera.zoom = next / 100; camera.updateProjectionMatrix();
      if (!free) {cameraZoom = next; controls.update();}
      cameraChanged();
      return true;
    },
  };
  return handle;
}

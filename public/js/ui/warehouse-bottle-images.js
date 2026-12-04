import {displayImageUrl} from './format.js';
import {normalizeWarehouseRenderPreferences} from '../domain/warehouse-render-preferences.js';

// Bound requests and GPU memory independently of collection size. Room-card
// previews never request textures; the interactive scene loads them progressively.
const MAX_PENDING = 2;
// Match the alpha cutoff used by the billboard material.
const BOTTLE_ALPHA_TEST = 0.45;
// Conservative upper bound for RGBA textures including mipmaps, even in unlimited mode.
const MAX_TEXTURE_BYTES = 128 * 1024 * 1024;

/**
 * Creates a closed, low-poly bottle silhouette inside its allocated slot.
 * @param {*} THREE Local Three.js module.
 * @param {number[]} size Slot envelope in metres.
 * @return {*} Lathe geometry with its base at minus half the height.
 */
export function warehouseBottleGeometry(THREE, size) {
  const [width, height] = size;
  const radius = Math.min(width / 2, height * 0.21);
  return new THREE.LatheGeometry([
    [0, -0.5], [0.85, -0.5], [1, -0.46], [1, 0.14],
    [0.92, 0.20], [0.38, 0.32], [0.32, 0.36], [0.32, 0.43],
    [0.39, 0.43], [0.39, 0.5], [0, 0.5],
  ].map(([x, y]) => new THREE.Vector2(x * radius, y * height)), 10);
}

/**
 * Removes transparent margins from a bounded texture without changing the source photo.
 * @param {*} texture Texture returned by the local image loader.
 * @param {boolean} requireAlpha Whether the image must prove that it has a transparent background.
 * @param {number} side Maximum texture edge in pixels.
 * @return {?number} Visible image aspect ratio, or null if the image cannot be used.
 */
function prepareTexture(texture, requireAlpha, side) {
  const image = texture.image;
  const width = Number(image?.naturalWidth || image?.width);
  const height = Number(image?.naturalHeight || image?.height);
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(1, side / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let left = canvas.width, top = canvas.height, right = -1, bottom = -1, transparent = 0;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const alpha = pixels[(y * canvas.width + x) * 4 + 3];
      if (alpha < 128) transparent++;
      if (alpha < BOTTLE_ALPHA_TEST * 255) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left || bottom < top || (requireAlpha && transparent < canvas.width * canvas.height * 0.01)) return null;
  const cropWidth = right - left + 1;
  const cropHeight = bottom - top + 1;
  if (cropWidth !== canvas.width || cropHeight !== canvas.height) {
    const cropped = document.createElement('canvas');
    cropped.width = cropWidth;
    cropped.height = cropHeight;
    const cropContext = cropped.getContext('2d');
    if (!cropContext) return null;
    cropContext.drawImage(canvas, left, top, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
    texture.image = cropped;
  } else {
    texture.image = canvas;
  }
  texture.needsUpdate = true;
  return cropWidth / cropHeight;
}

/**
 * Tests a ray starting at a bottle sample against an opaque axis-aligned box.
 * @param {number[]} point Sample position in metres.
 * @param {number[]} towardsCamera Unit direction toward the camera.
 * @param {{min: number[], max: number[]}} bounds World-space box bounds.
 * @param {number=} distance Maximum ray length in metres, infinite for orthographic projection.
 * @return {boolean} Whether the box lies between the sample and camera.
 */
function blocksSample(point, towardsCamera, bounds, distance = Infinity) {
  let near = 0.002, far = distance;
  if (far < near) return false;
  for (let axis = 0; axis < 3; axis++) {
    const direction = towardsCamera[axis];
    if (Math.abs(direction) < 1e-8) {
      if (point[axis] < bounds.min[axis] || point[axis] > bounds.max[axis]) return false;
      continue;
    }
    const a = (bounds.min[axis] - point[axis]) / direction;
    const b = (bounds.max[axis] - point[axis]) / direction;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (far < near) return false;
  }
  return true;
}

/**
 * Conservatively estimates furniture occlusion using several points in the
 * bottle envelope. Glass is omitted by the caller; other bottles are ranked by depth.
 * @param {*} part Physical slot descriptor.
 * @param {number[]} towardsCamera Unit direction toward the camera.
 * @param {{min: number[], max: number[]}[]} occluders Visible opaque furniture boxes.
 * @param {number[]=} position Perspective camera position, when applicable.
 * @return {boolean} Whether every sampled point is blocked.
 */
export function warehouseBottleOccluded(part, towardsCamera, occluders, position) {
  const [x, y, z] = part.center;
  const [width, height] = part.size;
  const horizontal = Math.hypot(towardsCamera[0], towardsCamera[2]) || 1;
  const dx = towardsCamera[2] / horizontal * width * 0.25;
  const dz = -towardsCamera[0] / horizontal * width * 0.25;
  const samples = [[x, y, z], [x, y + height * 0.35, z], [x, y - height * 0.35, z],
    [x + dx, y, z + dz], [x - dx, y, z - dz]];
  return samples.every(point => {
    if (!position) return occluders.some(bounds => blocksSample(point, towardsCamera, bounds));
    const delta = position.map((value, i) => value - point[i]);
    const distance = Math.hypot(...delta);
    if (distance < 0.002) return false;
    return occluders.some(bounds => blocksSample(point, delta.map(value => value / distance), bounds, distance));
  });
}

/**
 * Estimates the screen footprint of a bottle in either camera projection. A margin
 * prefetches adjacent bottles; an existing picture gets a wider retention margin.
 * @param {*} THREE Local Three.js module.
 * @param {*} part Physical slot descriptor.
 * @param {*} camera Active orthographic or perspective camera.
 * @param {number} height Viewport height in physical pixels.
 * @param {boolean} retained Whether a texture is already displayed.
 * @param {boolean} focused Whether the owning furniture is selected.
 * @param {{direction: number[], boxes: {min: number[], max: number[]}[], position?: number[]}=} occlusion Optional furniture occlusion inputs.
 * @return {?{score: number, pixels: number}} Priority and projected height, or null outside the view.
 */
export function warehouseBottlePriority(THREE, part, camera, height, retained, focused, occlusion) {
  const point = new THREE.Vector3(...part.center).project(camera);
  const perspective = camera.isPerspectiveCamera === true;
  const depth = perspective
    ? (2 * camera.near * camera.far) / (camera.far + camera.near - point.z * (camera.far - camera.near))
    : point.z * (camera.far - camera.near) / 2;
  const extent = perspective ? 2 * depth * Math.tan(camera.fov * Math.PI / 360) : camera.top - camera.bottom;
  const pixels = part.size[1] * camera.zoom * height / Math.max(0.001, extent);
  const margin = (retained ? 0.3 : 0.12) + pixels / Math.max(1, height);
  if (Math.abs(point.x) > 1 + margin || Math.abs(point.y) > 1 + margin || Math.abs(point.z) > 1) return null;
  if (occlusion && warehouseBottleOccluded(part, occlusion.direction, occlusion.boxes, occlusion.position)) return null;
  // Prioritize on-screen bottles, then selected furniture and frontmost bottles.
  // NDC depth is normalized by the far plane; convert it back to metres so
  // rotating an orthographic camera changes the priority of front rows.
  const onscreen = Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1;
  return {score: (onscreen ? 10000 : 0) + (focused ? 1000 : 0) + pixels +
    (retained ? 2 : 0) - depth * 12 - Math.hypot(point.x, point.y) * 8, pixels};
}

/**
 * Chooses a bounded texture resolution based on projected height with hysteresis.
 * @param {number} pixels Projected height in physical pixels.
 * @param {number} maxSide Configured maximum texture side.
 * @param {number=} previous Previously displayed resolution.
 * @return {number} Texture side in pixels.
 */
export function warehouseTextureSide(pixels, maxSide, previous) {
  if (previous && previous <= maxSide && pixels >= previous * 0.3 && pixels <= previous * 1.2) return previous;
  return Math.min(maxSide, pixels <= 96 ? 128 : pixels <= 192 ? 256 : pixels <= 384 ? 512 : 1024);
}

/**
 * Owns a bounded, camera-prioritized texture cache for one scene. Geometry
 * stays available when pictures are evicted. Failed candidates do not consume
 * the texture budget; late completions cannot modify a disposed scene.
 * @param {*} THREE Local Three.js module.
 * @param {*=} preferences Device-local rendering preferences.
 * @return {!Object} Registration, loading, orientation and cleanup operations.
 */
export function createWarehouseBottleImages(THREE, preferences) {
  const settings = normalizeWarehouseRenderPreferences(preferences);
  const entries = [];
  const byMesh = new Map();
  const cache = new Map();
  const failed = new Set();
  const pictured = new Map();
  let pending = 0;
  let disposed = false;
  let onChange = null;
  let rank = null;
  let clock = 0;
  let pumping = false;
  let paused = false;

  /**
   * Registers ordered local photo candidates and retains the original geometry.
   * @param {*} mesh Bottle mesh owned by the room scene.
   * @param {*} part Physical slot descriptor with cutout metadata.
   */
  function register(mesh, part) {
    const candidates = (part.cutoutPhotoCandidates?.length ? part.cutoutPhotoCandidates :
      [{path: part.cutoutPhotoPath, requireAlpha: false}]).filter(candidate =>
      typeof candidate.path === 'string' && candidate.path.startsWith('images/'));
    if (candidates.length) {
      const entry = {mesh, part, candidates, geometry: mesh.geometry, material: mesh.material};
      entries.push(entry);
      byMesh.set(mesh, entry);
    }
  }

  /**
   * Restores the original bottle geometry without changing its physical slot.
   * @param {*} entry Registered bottle.
   */
  function restore(entry) {
    const {mesh, part} = entry;
    if (!pictured.delete(mesh)) return;
    mesh.geometry.dispose();
    mesh.geometry = entry.geometry;
    mesh.material = entry.material;
    mesh.position.y = part.center[1];
    mesh.rotation.y = 0;
  }

  /**
   * Replaces the fallback geometry after a usable texture has loaded.
   * @param {*} entry Registered bottle.
   * @param {*} resource Cached image material and aspect ratio.
   * @param {string} key Cache identity.
   */
  function apply(entry, resource, key) {
    const {mesh, part} = entry;
    if (pictured.get(mesh)?.key === key) return;
    if (pictured.has(mesh)) restore(entry);
    // Fit the visible silhouette uniformly into the slot. Neither axis may
    // stretch independently, and transparent margins do not consume space.
    const height = Math.min(part.size[1], part.size[0] / resource.aspect);
    const width = height * resource.aspect;
    mesh.geometry = new THREE.PlaneGeometry(width, height);
    mesh.material = resource.material;
    mesh.position.y = part.center[1] - (part.size[1] - height) / 2;
    pictured.set(mesh, {key, side: resource.side});
  }

  /**
   * Disposes a cache entry and restores every bottle that referenced it.
   * @param {string} key Cache identity of a completed resource.
   * @return {boolean} Whether any displayed geometry changed.
   */
  function evict(key) {
    const resource = cache.get(key);
    let changed = false;
    for (const entry of entries) if (pictured.get(entry.mesh)?.key === key) {
      restore(entry); changed = true;
    }
    resource.material?.dispose(); resource.texture?.dispose();
    cache.delete(key);
    return changed;
  }

  /**
   * Loads one candidate. A bounded number of obsolete in-flight image requests
   * may finish, but cannot bypass the budget or repopulate a disposed scene.
   * @param {*} candidate Local image and transparency requirement.
   * @param {string} key Cache identity including resolution.
   * @param {*} resource Reserved cache slot.
   * @return {!Promise<void>} Completion of the optional texture request.
   */
  async function load(candidate, key, resource) {
    let texture;
    try {
      texture = await new THREE.TextureLoader().loadAsync(displayImageUrl(candidate.path, resource.side > 256 ? 'display' : 'thumb'));
      if (disposed) return;
      const aspect = prepareTexture(texture, candidate.requireAlpha, resource.side);
      if (!aspect) return;
      texture.colorSpace = THREE.SRGBColorSpace;
      resource.material = new THREE.MeshBasicMaterial({map: texture, alphaTest: BOTTLE_ALPHA_TEST, side: THREE.DoubleSide, depthWrite: true});
      resource.texture = texture;
      resource.aspect = aspect;
      texture = null;
    } catch {
      // A missing thumbnail or failed decoder must not prevent room navigation.
    } finally {
      texture?.dispose();
      pending--;
      if (!disposed) {
        resource.pending = false;
        if (!resource.material) {failed.add(key); cache.delete(key);}
        pump();
      }
    }
  }

  /** Selects the best visible images, reusing cached resources and evicting least recently used unneeded ones. */
  function pump() {
    if (disposed || !onChange || pumping || paused) return;
    pumping = true;
    let changed = false;
    try {
      const ranked = [];
      for (const entry of entries) {
        if (!entry.mesh.visible) continue;
        const previous = pictured.get(entry.mesh)?.side;
        const priority = settings.dynamic && rank ? rank(entry, Boolean(previous)) : {score: 0, pixels: settings.side};
        if (!priority) continue;
        const side = settings.dynamic && rank ? warehouseTextureSide(priority.pixels, settings.side, previous) : settings.side;
        const candidate = entry.candidates.find(candidate => !failed.has(`${side}:${candidate.requireAlpha}:${candidate.path}`));
        if (!candidate) continue;
        ranked.push({entry, candidate, side, key: `${side}:${candidate.requireAlpha}:${candidate.path}`, score: priority.score});
      }
      ranked.sort((a, b) => b.score - a.score);
      const wanted = new Map();
      let bytes = 0;
      for (const item of ranked) {
        if (!wanted.has(item.key)) {
          const cost = Math.ceil(item.side ** 2 * 4 * 4 / 3);
          if ((settings.limit && wanted.size >= settings.limit) || bytes + cost > MAX_TEXTURE_BYTES) continue;
          wanted.set(item.key, {...item, bytes: cost});
          bytes += cost;
        }
        const resource = cache.get(item.key);
        if (resource?.material) {
          resource.used = ++clock;
          if (pictured.get(item.entry.mesh)?.key !== item.key) {apply(item.entry, resource, item.key); changed = true;}
        }
      }
      for (const [key, item] of wanted) {
        if (cache.has(key) || pending >= MAX_PENDING) continue;
        // Reserve count and conservative memory before decoding. In-flight
        // slots cannot be evicted until their requests complete.
        let occupied = [...cache.values()].reduce((sum, resource) => sum + resource.bytes, 0);
        const spare = [...cache].filter(([id, resource]) => !wanted.has(id) && !resource.pending)
          .sort((a, b) => a[1].used - b[1].used);
        while (spare.length && ((settings.limit && cache.size >= settings.limit) || occupied + item.bytes > MAX_TEXTURE_BYTES)) {
          const [id, resource] = spare.shift();
          occupied -= resource.bytes;
          changed = evict(id) || changed;
        }
        if ((settings.limit && cache.size >= settings.limit) || occupied + item.bytes > MAX_TEXTURE_BYTES) continue;
        const resource = {side: item.side, bytes: item.bytes, pending: true, used: ++clock, material: null, texture: null, aspect: 0};
        cache.set(key, resource);
        pending++;
        void load(item.candidate, key, resource);
      }
    } finally {pumping = false;}
    if (changed) onChange?.();
  }

  return {
    register,
    /**
     * Loads pictures with the latest camera ranking; without ranking, uses stable room order.
     * @param {() => void} redraw Redraw callback for the mounted canvas.
     * @param {((candidate: *, visible: boolean) => ({score: number, pixels: number}|null))=} priority Current camera scoring function.
     */
    loadVisible(redraw, priority) {
      onChange = redraw;
      rank = priority || null;
      paused = false;
      pump();
    },
    /** Stops queue processing during camera movement; the next view replaces queued work. */
    pause() {if (settings.dynamic) paused = true;},
    /**
     * Updates the fallback material even while a photo covers the geometry.
     * @param {*} mesh Bottle mesh.
     * @param {*} material Current furniture highlight material.
     */
    setFallbackMaterial(mesh, material) {
      const entry = byMesh.get(mesh);
      if (entry) entry.material = material;
      if (!pictured.has(mesh)) mesh.material = material;
    },
    /**
     * Indicates whether a mesh already displays a photograph.
     * @param {*} mesh Bottle mesh.
     * @return {boolean} Whether a texture has been applied.
     */
    hasImage(mesh) {return pictured.has(mesh);},
    /**
     * Turns image planes horizontally toward the active camera.
     * @param {*} camera Room camera.
     */
    faceCamera(camera) {
      if (!pictured.size) return;
      const direction = camera.getWorldDirection(new THREE.Vector3());
      const yaw = Math.atan2(-direction.x, -direction.z);
      for (const mesh of pictured.keys()) {
        mesh.rotation.y = camera.isPerspectiveCamera
          ? Math.atan2(camera.position.x - mesh.position.x, camera.position.z - mesh.position.z) : yaw;
      }
    },
    /** Restores fallback geometry and releases every completed texture and material. */
    dispose() {
      disposed = true;
      onChange = null;
      for (const entry of entries) restore(entry);
      for (const resource of cache.values()) {resource.material?.dispose(); resource.texture?.dispose();}
      entries.length = 0;
      byMesh.clear(); pictured.clear(); cache.clear(); failed.clear();
    },
  };
}

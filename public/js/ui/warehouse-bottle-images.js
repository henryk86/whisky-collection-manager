import {displayImageUrl} from './format.js';

// Bound requests and GPU memory independently of collection size. Room-card
// previews never request textures; the interactive scene loads them progressively.
const MAX_TEXTURES = 48;
const MAX_PENDING = 2;
const MAX_TEXTURE_SIDE = 256;

/**
 * Creates a closed, low-poly bottle silhouette inside its allocated slot.
 * @param {*} THREE Local Three.js module.
 * @param {number[]} size Slot envelope in metres.
 * @return {*} Lathe geometry with its base at minus half the height.
 */
export function warehouseBottleGeometry(THREE, size) {
  const [width, height] = size;
  const radius = Math.min(width * 0.39, height * 0.21);
  return new THREE.LatheGeometry([
    [0, -0.5], [0.85, -0.5], [1, -0.46], [1, 0.14],
    [0.92, 0.20], [0.38, 0.32], [0.32, 0.36], [0.32, 0.43],
    [0.39, 0.43], [0.39, 0.5], [0, 0.5],
  ].map(([x, y]) => new THREE.Vector2(x * radius, y * height)), 10);
}

/**
 * Shrinks the decoded thumbnail before upload, preserving alpha and aspect ratio.
 * @param {*} texture Texture returned by the local image loader.
 * @param {boolean} requireAlpha Whether the image must prove that it has a transparent background.
 * @return {?number} Image aspect ratio, or null if the image cannot be used.
 */
function prepareTexture(texture, requireAlpha) {
  const image = texture.image;
  const width = Number(image?.naturalWidth || image?.width);
  const height = Number(image?.naturalHeight || image?.height);
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(1, MAX_TEXTURE_SIDE / Math.max(width, height));
  if (scale < 1 || requireAlpha) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (requireAlpha) {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      // Reject opaque rectangular photos and insignificant isolated alpha pixels.
      let transparent = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 128) transparent++;
      if (transparent < canvas.width * canvas.height * 0.01) return null;
    }
    texture.image = canvas;
    texture.needsUpdate = true;
  }
  return width / height;
}

/**
 * Owns optional cutout planes for a single scene. Failed requests retain the
 * original bottle mesh; late completions cannot modify a disposed scene.
 * @param {*} THREE Local Three.js module.
 * @return {!Object} Registration, loading, orientation and cleanup operations.
 */
export function createWarehouseBottleImages(THREE) {
  const entries = [];
  const attempts = new Map();
  const resources = [];
  const pictured = new Set();
  let pending = 0;
  let disposed = false;
  let onChange = null;

  /**
   * Registers ordered local photo candidates for a bottle.
   * @param {*} mesh Bottle mesh owned by the room scene.
   * @param {*} part Physical slot descriptor with cutout metadata.
   */
  function register(mesh, part) {
    const candidates = (part.cutoutPhotoCandidates?.length ? part.cutoutPhotoCandidates :
      [{path: part.cutoutPhotoPath, requireAlpha: false}]).filter(candidate =>
      typeof candidate.path === 'string' && candidate.path.startsWith('images/'));
    if (candidates.length) entries.push({mesh, part, candidates});
  }

  /**
   * Replaces the fallback geometry only after a usable texture has loaded.
   * @param {*} mesh Bottle mesh owned by the scene.
   * @param {*} part Slot dimensions and position in metres.
   * @param {*} material Shared cutout material for this image.
   * @param {number} aspect Original image width divided by height.
   */
  function apply(mesh, part, material, aspect) {
    const height = Math.min(part.size[1], part.size[0] / aspect);
    const geometry = new THREE.PlaneGeometry(height * aspect, height);
    mesh.geometry.dispose();
    mesh.geometry = geometry;
    mesh.material = material;
    // Keep the bottom of the picture on the shelf, even for wide cutouts.
    mesh.position.y = part.center[1] - (part.size[1] - height) / 2;
    pictured.add(mesh);
  }

  /**
   * Loads one candidate into the room cache; failed candidates permit later alternatives.
   * @param {{path: string, requireAlpha: boolean}} candidate Local image and transparency requirement.
   * @param {string} key Cache identity including the transparency requirement.
   * @return {!Promise<void>} Completion of the optional texture request.
   */
  async function load(candidate, key) {
    let texture;
    try {
      texture = await new THREE.TextureLoader().loadAsync(displayImageUrl(candidate.path, 'thumb'));
      if (disposed) return;
      const aspect = prepareTexture(texture, candidate.requireAlpha);
      if (!aspect) return;
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({
        map: texture, alphaTest: 0.45, side: THREE.DoubleSide, depthWrite: true,
      });
      resources.push({texture, material});
      texture = null; // Ownership transferred to the scene cache.
      attempts.set(key, {material, aspect});
    } catch {
      // A missing thumbnail or failed decoder must not prevent room navigation.
    } finally {
      texture?.dispose();
      if (!disposed && attempts.get(key) === 'pending') attempts.set(key, null);
      pending--;
      pump();
    }
  }

  /** Resolves visible bottles in candidate order and limits requests and cached textures. */
  function pump() {
    if (disposed || !onChange) return;
    let changed = false;
    for (const {mesh, part, candidates} of entries) {
      if (!mesh.visible || pictured.has(mesh)) continue;
      for (const candidate of candidates) {
        const key = `${candidate.requireAlpha ? 'alpha' : 'cutout'}:${candidate.path}`;
        if (attempts.has(key)) {
          const result = attempts.get(key);
          if (result === null) continue;
          if (result !== 'pending') {
            apply(mesh, part, result.material, result.aspect);
            changed = true;
          }
          break;
        }
        if (pending >= MAX_PENDING || attempts.size >= MAX_TEXTURES) break;
        attempts.set(key, 'pending');
        pending++;
        void load(candidate, key);
        break;
      }
    }
    if (changed) onChange?.();
  }

  return {
    register,
    /**
     * Loads visible cutouts after the initial scene has rendered.
     * @param {function(): void} redraw Redraw callback for the mounted canvas.
     */
    loadVisible(redraw) {
      onChange = redraw;
      pump();
    },
    /**
     * Indicates whether a mesh already displays a photograph rather than a fallback.
     * @param {*} mesh Bottle mesh.
     * @return {boolean} Whether a texture has been applied.
     */
    hasImage(mesh) {return pictured.has(mesh);},
    /**
     * Turns the image planes horizontally toward the orthographic camera while
     * keeping them upright and within the allocated bottle footprint.
     * @param {*} camera Room camera.
     */
    faceCamera(camera) {
      if (!pictured.size) return;
      const direction = camera.getWorldDirection(new THREE.Vector3());
      const yaw = Math.atan2(-direction.x, -direction.z);
      for (const mesh of pictured) mesh.rotation.y = yaw;
    },
    /** Releases all loaded textures and prevents late requests from being applied. */
    dispose() {
      disposed = true;
      onChange = null;
      for (const {texture, material} of resources) {
        material.dispose();
        texture.dispose();
      }
      resources.length = 0;
      entries.length = 0;
      pictured.clear();
      attempts.clear();
    },
  };
}

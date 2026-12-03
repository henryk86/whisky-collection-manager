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
 * @return {?number} Image aspect ratio, or null if the image cannot be used.
 */
function prepareTexture(texture) {
  const image = texture.image;
  const width = Number(image?.naturalWidth || image?.width);
  const height = Number(image?.naturalHeight || image?.height);
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(1, MAX_TEXTURE_SIDE / Math.max(width, height));
  if (scale < 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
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
  const entries = new Map();
  const attempted = new Set();
  const resources = [];
  const pictured = new Set();
  let pending = 0;
  let disposed = false;
  let onChange = null;

  /**
   * Registers a bottle whose explicitly selected cutout is a local photo.
   * @param {*} mesh Bottle mesh owned by the room scene.
   * @param {*} part Physical slot descriptor with cutout metadata.
   */
  function register(mesh, part) {
    const path = part.cutoutPhotoPath;
    if (typeof path !== 'string' || !path.startsWith('images/')) return;
    if (!entries.has(path)) entries.set(path, []);
    entries.get(path).push({mesh, part});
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
   * Loads and shares one image among all matching bottles in the current scene.
   * @param {string} path Stored relative cutout path.
   * @return {!Promise<void>} Completion of the optional texture request.
   */
  async function load(path) {
    let texture;
    try {
      texture = await new THREE.TextureLoader().loadAsync(displayImageUrl(path, 'thumb'));
      if (disposed) return;
      const aspect = prepareTexture(texture);
      if (!aspect) return;
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({
        map: texture, alphaTest: 0.45, side: THREE.DoubleSide, depthWrite: true,
      });
      resources.push({texture, material});
      texture = null; // Ownership transferred to the scene cache.
      for (const {mesh, part} of entries.get(path)) apply(mesh, part, material, aspect);
      onChange?.();
    } catch {
      // A missing thumbnail or failed decoder must not prevent room navigation.
    } finally {
      texture?.dispose();
      pending--;
      pump();
    }
  }

  /** Starts a bounded number of requests for currently visible furniture. */
  function pump() {
    if (disposed || !onChange) return;
    for (const [path, candidates] of entries) {
      if (pending >= MAX_PENDING || attempted.size >= MAX_TEXTURES) break;
      if (attempted.has(path) || !candidates.some(({mesh}) => mesh.visible)) continue;
      attempted.add(path);
      pending++;
      void load(path);
    }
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
      entries.clear();
      pictured.clear();
      attempted.clear();
    },
  };
}

import {shelfLevels} from '../../../shared/warehouse-compartments.js';
import {normalizeWarehouseRenderPreferences} from './warehouse-render-preferences.js';

/** Physical furniture geometry for the Three.js scene; measurements are metres.
 * X runs west-east, Y is height above floor, Z runs north-south.
 * No painter ordering, SVG masks or projection calculations belong here.
 */
export const WAREHOUSE_CAMERAS = Object.freeze([
  ['nw', 'Nordwest'], ['ne', 'Nordost'], ['se', 'Südost'], ['sw', 'Südwest'],
]);
/**
 * Normalizes a furniture rotation to the interval from zero to just below 360 degrees.
 *
 * @param {*} item Furniture record with an optional rotation in degrees.
 * @return {number} Normalized rotation in degrees.
 */
const rotate = item => ((Number(item.rotation) || 0) % 360 + 360) % 360;

/**
 * Computes the room-space footprint of a furniture item.
 *
 * @param {*} item Warehouse item or record being evaluated.
 * @return {!Object} Room-space width and depth, swapped for quarter-turn furniture orientations.
 */
export const furnitureFootprint = item => rotate(item) % 180 === 0
  ? {width: Number(item.width), depth: Number(item.depth)}
  : {width: Number(item.depth), depth: Number(item.width)};

/**
 * Selects the camera position and target for a furniture view.
 *
 * @param {*} item Warehouse item or record being evaluated.
 * @param {string=} previous Previously selected camera direction, retained if it faces the furniture front.
 * @return {*} Camera corner facing the furniture, retaining the previous corner when possible.
 */
export function cameraForFurniture(item, previous = 'nw') {
  const faces = {
    0: ['sw', 'se'], 90: ['nw', 'sw'],
    180: ['nw', 'ne'], 270: ['ne', 'se'],
  }[rotate(item)] || WAREHOUSE_CAMERAS.map(([id]) => id);
  if (faces.includes(previous)) return previous;
  return faces[0];
}

/**
 * Resolves the horizontal viewing direction from the selected room corner.
 *
 * @param {*} corner Room corner key, defaulting to northwest for unknown values.
 * @return {*} Two horizontal direction components along X and Z.
 */
export const cameraDirection = corner => ({
  nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1],
})[corner] || [-1, -1];

/**
 * Clamps a coordinate or dimension to the supplied bounds.
 *
 * @param {*} x Horizontal coordinate.
 * @param {*} min Minimum accepted value.
 * @param {*} max Maximum accepted value.
 * @return {number} Value within the inclusive bounds.
 */
const limit = (x, min, max) => Math.max(min, Math.min(max, x));

/**
 * World-space direction of the furniture's physical front (0=south, 90=west).
 * The footprint is axis-aligned, but front elements must rotate with it.
 *
 * @param {*} item Warehouse item or record being evaluated.
 * @return {!Object} Unit normal and tangent vectors of the rotated furniture front.
 */
export function furnitureFront(item) {
  const angle = rotate(item) * Math.PI / 180;
  const nx = -Math.sin(angle), nz = Math.cos(angle);
  return {
    normal: [Math.round(nx), Math.round(nz)],
    tangent: [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))],
  };
}


/**
 * Resolve a hit in the 3D model to the actual stored compartment. Shelf
 * heights may differ; free clearance above the last shelf is not a bay. A
 * small tolerance includes the physical top/bottom board edges.
 *
 * @param {*} furniture Furniture configuration including its dimensions.
 * @param {number} height Height in pixels.
 * @return {*} Identifier of the accessible shelf at the given height, or null outside a shelf.
 */
export function shelfIdAtHeight(furniture, height) {
  if (!furniture) return null;
  const y = Number(height);
  if (!Number.isFinite(y)) return null;
  const levels = shelfLevels(furniture);
  if (!levels.length || y < levels[0].bottom - 0.035 || y > levels.at(-1).top + 0.035) return null;
  const level = levels.find(entry => y < entry.top) || levels.at(-1);
  return level.shelf.capacity === 0 ? null : level.shelf.id;
}

/**
 * Convert known warehouse furniture types into actual solid physical pieces.
 * All primitives occupy physical space: WebGL's depth buffer handles
 * occlusion.
 *
 * @param {*} room Room model containing dimensions and furniture.
 * @param {!Object} warehouse Warehouse model being processed.
 * @param {?string=} isolatedId Identifier of furniture to isolate, or null to show the whole room.
 * @param {number=} footprintCm Minimum bottle slot side in centimetres (defaults to 10).
 * @return {!Object} Room bounds and furniture part descriptors for the 3D scene.
 */
export function warehouse3DGeometry(room, warehouse, isolatedId = null, footprintCm = undefined) {
  const spacing = normalizeWarehouseRenderPreferences({footprintCm}).footprintCm / 100;
  const objects = [];
  const assignments = warehouse.assignments || {};
  const byShelf = new Map();
  for (const bottle of warehouse.bottles || []) {
    const shelfId = assignments[bottle.id];
    if (!shelfId) continue;
    if (!byShelf.has(shelfId)) byShelf.set(shelfId, []);
    byShelf.get(shelfId).push(bottle);
  }
  for (const item of room.furniture || []) {
    if (isolatedId && isolatedId !== item.id) continue;
    const {width, depth} = furnitureFootprint(item);
    const x = Number(item.x) + width / 2;
    const z = Number(item.y) + depth / 2;
    const base = Number(item.elevation) || 0;
    const height = Number(item.itemHeight) || (item.type === 'haengeregal' ? 0.4 : 1.8);
    const shelves = item.shelves || [];
    const bayCount = Math.max(1, shelves.length);
    const levels = shelfLevels(item);
    const customised = (item.doorRanges || []).length > 0 || item.doorLeaves != null || item.glassFrame != null ||
      shelves.some(shelf => shelf.front != null || shelf.heightCm != null || shelf.doorLeaves != null || shelf.glassFrame != null);
    const t = limit(Math.min(width, depth, height) * 0.045, 0.012, 0.035);
    const upright = limit(Math.min(width, depth) * 0.065, 0.018, 0.047);
    const result = {
      id: item.id,
      name: item.name,
      type: item.type,
      parts: [],
      shelfCount: shelves.length,
    };
    /**
     * Appends one box to the furniture geometry model.
     *
     * @param {*} px Centre X in metres.
     * @param {*} py Centre Y in metres.
     * @param {*} pz Centre Z in metres.
     * @param {*} w Width in metres.
     * @param {*} h Height in metres.
     * @param {*} d Depth in metres.
     * @param {*} style Material or visual style key.
     * @param {string=} role Optional semantic role of the part.
     */
    const box = (px, py, pz, w, h, d, style, role = '') => {
      result.parts.push({center: [px, py, pz], size: [w, h, d], style, role});
    };

    /**
     * Adds a shelf board at the specified physical height.
     *
     * @param {*} level Board centre height in metres.
     * @return {void} Appends the board to the geometry model.
     */
    const board = level => box(x, level, z, width, t, depth, 'board', 'shelf-board');

    /**
     * Adds the four vertical frame posts to the furniture geometry.
     */
    const frame = () => {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        box(
          x + sx * (width - upright) / 2,
          base + height / 2,
          z + sz * (depth - upright) / 2,
          upright,
          height,
          upright,
          'frame',
          'post'
        );
      }
    };
    const top = base + height;
    const {normal: [frontX, frontZ], tangent: [sideX, sideZ]} = furnitureFront(item);
    /**
     * Adds a front-facing rectangular part at the furniture's rotated physical front.
     *
     * @param {*} offset Lateral offset from the front centre in metres.
     * @param {*} py Vertical centre in metres.
     * @param {*} faceWidth Front part width in metres.
     * @param {*} faceHeight Front part height in metres.
     * @param {*} thickness Part thickness in metres.
     * @param {*} style Material or visual style key.
     * @param {*} role Semantic role of the part.
     */
    const frontPlane = (offset, py, faceWidth, faceHeight, thickness, style,
      role) => {
      const out = Number(item.width);
      const d = Number(item.depth);
      const distance = d / 2 + thickness / 2;
      box(
        x + frontX * distance + sideX * offset,
        py,
        z + frontZ * distance + sideZ * offset,
        Math.abs(frontX) ? thickness : faceWidth,
        faceHeight,
        Math.abs(frontZ) ? thickness : faceWidth,
        style,
        role
      );
    };

    /**
     * Places actual assigned bottles in bounded rows inside an accessible bay.
     * Dimensions are illustrative because physical bottle measurements are not stored.
     * @param {*} shelf Stored compartment.
     * @param {number} bottom Compartment bottom in metres.
     * @param {number} span Compartment height in metres.
     */
    function addBottles(shelf, bottom, span) {
      if (shelf.capacity === 0) return;
      const entries = byShelf.get(shelf.id) || [];
      const innerWidth = Number(item.width) - 2 * Math.max(t, upright);
      const innerDepth = Number(item.depth) - 2 * Math.max(t, upright);
      const clearance = span - 2 * t;
      if (!entries.length || Math.min(innerWidth, innerDepth, clearance) < 0.035) return;
      // Preserve the original illustration size independently of the selected
      // minimum pitch. Reserve the full image envelope for potentially pictured
      // bottles, so progressive texture loading cannot move or overlap slots.
      let index = 0;
      let occupiedDepth = 0;
      const tolerance = 1e-9;
      while (index < entries.length) {
        const row = [];
        let rowWidth = 0;
        let rowDepth = 0;
        while (index < entries.length) {
          const bottle = entries[index];
          const small = bottle.volumeType === 'sample' || (bottle.volumeMl > 0 && bottle.volumeMl <= 100);
          const bottleHeight = Math.min(clearance, small ? 0.115 : 0.26);
          const imageWidth = Math.min(0.138, bottleHeight * 0.67, innerWidth, innerDepth);
          const pictured = bottle.cutoutPhotoCandidates?.length || bottle.cutoutPhotoPath;
          const bottleWidth = pictured ? imageWidth : Math.min(imageWidth * 0.78, bottleHeight * 0.42);
          const slotWidth = Math.min(innerWidth, Math.max(spacing, bottleWidth));
          const slotDepth = Math.min(innerDepth, Math.max(spacing, bottleWidth));
          if (rowWidth + slotWidth > innerWidth + tolerance ||
            occupiedDepth + Math.max(rowDepth, slotDepth) > innerDepth + tolerance) break;
          row.push({bottle, bottleHeight, bottleWidth, slotWidth});
          rowWidth += slotWidth;
          rowDepth = Math.max(rowDepth, slotDepth);
          index++;
        }
        if (!row.length) break;
        let offset = -rowWidth / 2;
        const forward = innerDepth / 2 - occupiedDepth - rowDepth / 2;
        for (const {bottle, bottleHeight, bottleWidth, slotWidth} of row) {
          const along = offset + slotWidth / 2;
          result.parts.push({
            center: [x + sideX * along + frontX * forward, bottom + t + bottleHeight / 2,
              z + sideZ * along + frontZ * forward],
            size: [bottleWidth, bottleHeight, bottleWidth],
            style: 'bottle', role: 'bottle', bottleId: bottle.id,
            cutoutPhotoCandidates: bottle.cutoutPhotoCandidates || [],
            cutoutPhotoPath: bottle.cutoutPhotoPath || null,
          });
          offset += slotWidth;
        }
        occupiedDepth += rowDepth;
      }
    }

    // A mixed unit uses one physical compartment per stored shelf.
    // They are ordered BOTTOM to TOP, and may independently have open,
    // wooden-door, glass-door or drawer fronts. Never paint a solid cabinet
    // body behind an explicitly open compartment.
    const individual = customised && shelves.length > 0;
    if (individual) {
      if (item.type !== 'haengeregal') frame();
      const boardLevels = [base, ...levels.map(level => level.top)];
      for (const level of boardLevels) board(Math.min(top - t / 2, level + t / 2));
      /**
       * Builds door, glass or drawer geometry for the vertical span of a furniture front.
       *
       * @param {*} front Front-facing side of the shelf or room.
       * @param {*} bottom Lower boundary of the geometry.
       * @param {*} upper Upper boundary of the geometry.
       * @param {*} leavesOverride Optional override for the number of door leaves.
       * @param {*} frameOverride Optional override for the front frame thickness.
       */
      const makeFront = (front, bottom, upper, leavesOverride,
        frameOverride) => {
        const span = upper - bottom;
        const panelH = Math.max(0.015, span - t * 1.3);
        const centreY = (bottom + upper) / 2;
        if (front === 'door' || front === 'glass') {
          const leaves = leavesOverride ?? item.doorLeaves ?? (front === 'glass' ? 1 : 2);
          const leafWidth = Number(item.width) / leaves;
          const glass = front === 'glass';
          const hasFrame = glass && (frameOverride ?? item.glassFrame) === true;
          for (let leaf = 0; leaf < leaves; leaf++) {
            const offset = (leaf - (leaves - 1) / 2) * leafWidth;
            frontPlane(
              offset,
              centreY,
              Math.max(0.015, leafWidth - t * 0.7),
              panelH,
              glass ? t * 0.6 : t * 0.8,
              glass ? 'glass' : 'door',
              glass ? 'glass-front' : 'door'
            );
            if (hasFrame) {
              const fw = Math.max(t * 0.35, 0.008);
              const edge = (leafWidth - fw) / 2;
              const topEdge = (panelH - fw) / 2;
              for (const sign of [-1, 1]) {
                frontPlane(offset + sign * edge, centreY, fw, panelH, t, 'frame', 'glass-frame');
                frontPlane(offset, centreY + sign * topEdge, Math.max(0.015, leafWidth - fw), fw, t, 'frame', 'glass-frame');
              }
            }
          }
        } else if (front === 'drawer') {
          frontPlane(0, centreY, Math.max(0.03, Number(item.width) - t * 2), panelH, t, 'drawer', 'drawer');
        }
      };
      for (const range of item.doorRanges || []) {
        const first = levels[range.from - 1], last = levels[range.to - 1];
        if (first && last) makeFront(range.front, first.bottom, last.top, range.doorLeaves, range.glassFrame);
      }
      for (const level of levels) {
        const range = (item.doorRanges || []).find(r => level.index + 1 >= r.from && level.index + 1 <= r.to);
        const front = range?.front || level.front;
        const span = level.height;
        if (!range) makeFront(front, level.bottom, level.top, level.shelf.doorLeaves, level.shelf.glassFrame);
        if (front === 'open' || front === 'glass') addBottles(level.shelf, level.bottom, span);
      }
      // A wall-mounted mixed unit has physical boards without floor legs.
      if (item.type === 'haengeregal') for (const side of [-1, 1]) {
        box(x + side * width * 0.37, base + 0.1, z - depth / 2 + t, t, 0.18, t, 'frame', 'wall-bracket');
      }
    } else if (item.type === 'regal') {
      frame();
      for (let i = 0; i <= bayCount; i++) board(base + (height - t) * i / bayCount + t / 2);

    } else if (item.type === 'haengeregal') {
      for (let i = 0; i < bayCount; i++) board(base + t / 2 + height * i / bayCount);
      for (const side of [-1, 1]) {
        const front = rotate(item);
        const bx = front === 90 || front === 270 ? x + (front === 90 ? 1 : -1) * (width / 2 - t) : x + side * width * 0.37;
        const bz = front === 0 || front === 180 ? z + (front === 0 ? -1 : 1) * (depth / 2 - t) : z + side * depth * 0.37;
        box(bx, base + t * 1.8, bz, t, limit(height * 0.24, 0.07, 0.22), t, 'frame', 'wall-bracket');
      }
    } else if (item.type === 'vitrine') {
      frame();
      for (let i = 0; i <= bayCount; i++) board(base + (height - t) * i / bayCount + t / 2);
      frontPlane(0, base + height / 2, Number(item.width), height, t * 0.7, 'glass', 'glass-front');
    } else if (item.type === 'kommode') {
      box(x, base + height / 2, z, width, height, depth, 'cabinet', 'body');
      for (let i = 0; i < bayCount; i++) frontPlane(
        0,
        base + height * (i + 0.5) / bayCount,
        Number(item.width) - t * 2,
        height / bayCount - t * 1.8,
        t,
        'drawer',
        'drawer'
      );
    } else {
      box(x, base + height / 2, z, width, height, depth, 'cabinet', 'body');
      if (item.type === 'schrank') {
        for (const side of [-1, 1]) frontPlane(
          side * Number(item.width) / 4,
          base + height / 2,
          Number(item.width) / 2 - t * 1.6,
          height - t * 1.6,
          t * 0.8,
          'door',
          'door'
        );
      }
    }
    // Optional side and rear boards are independent of shelf fronts. The
    // local left/right orientation rotates with the furniture's front.
    if (item.leftSidePanel === true || item.rightSidePanel === true) {
      for (const [side, enabled, role] of [
        [-1, item.leftSidePanel, 'left-side-panel'],
        [1, item.rightSidePanel, 'right-side-panel'],
      ]) {
        if (!enabled) continue;
        box(
          x + sideX * side * (Number(item.width) / 2 - t / 2),
          base + height / 2,
          z + sideZ * side * (Number(item.width) / 2 - t / 2),
          Math.abs(sideX) ? t : Number(item.depth),
          height,
          Math.abs(sideZ) ? t : Number(item.depth),
          'back',
          role
        );
      }
    }
    if (item.backPanel === true) {
      box(x - frontX * (Number(item.depth) / 2 - t / 2), base + height / 2,
        z - frontZ * (Number(item.depth) / 2 - t / 2),
        Math.abs(frontX) ? t : Number(item.width), height,
        Math.abs(frontZ) ? t : Number(item.width), 'back', 'back-panel');
    }
    // Legacy shelves retain their original equal-height bottle placement.
    if (!individual && ['regal', 'vitrine', 'haengeregal'].includes(item.type)) {
      shelves.forEach((shelf, i) => {
        const bayHeight = height / bayCount;
        addBottles(shelf, base + bayHeight * i, bayHeight);
      });
    }
    objects.push(result);
  }
  return {
    objects, roomWidth: Number(room.width), roomDepth: Number(room.height),
    maxHeight: Math.max(2.5, ...(room.furniture || []).map(f => (Number(f.elevation) || 0) + (Number(f.itemHeight) || 1.8))),
  };
}

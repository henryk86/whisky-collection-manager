/** Runs only in the isolated inventory scanner. Never modifies the data root. */
import {randomUUID} from 'node:crypto';
import {unusedImageIdentity} from '../storage/unused-image.js';
import fs from 'node:fs';
import path from 'node:path';
import {loadCollectionFiles} from '../storage/collection-files.js';
import {validateWarehouse, WAREHOUSE_FILE} from '../storage/warehouse-store.js';
import {DATA_DIR, ROOT, PHOTO_CACHE_DIR, BACKUP_DIR} from '../storage/paths.js';
import {imageSignatureMatches} from '../storage/photos.js';
import {fileDigest} from '../storage/restore-validation.js';
import {isReferencePhoto} from '../../shared/photo-images.js';

const deep = process.argv.includes('--deep');
const sharp = deep ? (await import('sharp')).default : null;
if (sharp) {
  sharp.cache(false);
  sharp.concurrency(1);
  sharp.block({operation: ['VipsForeignLoad']});
  sharp.unblock({operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp', 'VipsForeignLoadNsgif']});
}
const {collection} = loadCollectionFiles(DATA_DIR);
const warehouse = validateWarehouse(JSON.parse(fs.readFileSync(WAREHOUSE_FILE, 'utf8')));
const sizes = {original: 0, reference: 0, cutout: 0, adjustment: 0, document: 0, warehouse: 0, unused: 0, cache: 0, safety: 0};
const issues = [];
const files = new Map();
const live = new Set();
let checked = 0;

/** Inventories regular files without following symlinks or reading unrelated backup contents.
 * @param {string} directory Absolute directory.
 * @param {'media'|'cache'|'safety'} kind Storage scope.
 */
function walk(directory, kind) {
  if (!fs.existsSync(directory)) return;
  if (!fs.lstatSync(directory).isDirectory()) {
    issues.push({code: 'unsafe', path: path.relative(ROOT, directory)});
    return;
  }
  for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
    const file = path.join(directory, entry.name);
    const relative = path.relative(ROOT, file).split(path.sep).join('/');
    if (kind === 'safety' && !/^pre-restore-.*\.zip$/.test(entry.name)) continue;
    if (entry.isDirectory()) walk(file, kind);
    else if (!entry.isFile()) issues.push({code: 'unsafe', path: relative});
    else {
      const size = fs.lstatSync(file).size;
      if (kind === 'media') files.set(relative, size);
      else sizes[kind] += size;
    }
  }
}

/** Checks one referenced file and records its owner for navigation.
 * @param {string} relative Validated collection or warehouse media reference.
 * @param {keyof typeof sizes} kind Byte category.
 * @param {{id?:string,bottleId?:string,name:string,photoId?:string}} owner Display identity.
 * @param {{size:number,sha256:string}=} document Expected attachment facts.
 */
async function inspect(relative, kind, owner, document) {
  if (!relative) return;
  if (++checked % 25 === 0) process.send?.(checked);
  const size = files.get(relative);
  if (!live.has(relative)) sizes[kind] += size || 0;
  live.add(relative);
  let code = '';
  try {
    const file = path.join(ROOT, relative);
    if (size === undefined) code = 'missing';
    else if (document) {
      if (size !== document.size || fileDigest(file) !== document.sha256.toLowerCase()) code = 'digest';
    } else {
      const fd = fs.openSync(file, 'r');
      const header = Buffer.alloc(12);
      try {
        const length = fs.readSync(fd, header, 0, header.length, 0);
        if (!imageSignatureMatches(path.extname(file).slice(1).toLowerCase(), header.subarray(0, length))) code = 'invalid';
      } finally {fs.closeSync(fd);}
      if (!code && sharp) {
        if (size > 20 * 1024 * 1024) code = 'limit';
        else await sharp(fs.readFileSync(file), {limitInputPixels: 64 * 1024 * 1024, failOn: 'warning', pages: 1}).timeout({seconds: 12}).stats();
      }
    }
  } catch {code = 'unreadable';}
  if (code) issues.push({...owner, code, kind, path: relative});
}

for (const name of ['images', 'documents']) walk(path.join(ROOT, name), 'media');
walk(PHOTO_CACHE_DIR, 'cache');
walk(BACKUP_DIR, 'safety');
const ids = new Set();
for (const release of collection.bottlings) {
  const {name, id} = release;
  const legacy = Reflect.get(release, 'images');
  for (const image of [legacy?.bottle, legacy?.box]) await inspect(image, 'original', {id, name});
  for (const bottle of release.bottles) {
    ids.add(bottle.id);
    const owner = {id, bottleId: bottle.id, name: [name, bottle.inventoryNumber].filter(Boolean).join(' · ')};
    for (const photo of bottle.photos || []) {
      const subject = {...owner, photoId: photo.id};
      await inspect(photo.path, isReferencePhoto(photo) ? 'reference' : 'original', subject);
      await inspect(photo.cutout?.path, 'cutout', subject);
      await inspect(photo.adjustment?.path, 'adjustment', subject);
      await inspect(photo.cutout?.adjustment?.path, 'adjustment', subject);
    }
    for (const file of bottle.files || []) await inspect(file.path, 'document', owner, file);
  }
}
for (const contract of collection.caskParticipations || []) {
  for (const file of contract.files) await inspect(file.path, 'document', {name: contract.name}, file);
}
for (const room of warehouse.rooms) {
  for (const furniture of room.furniture) {
    for (const photo of furniture.photos || []) await inspect(photo.path, 'warehouse', {name: room.name});
  }
}
for (const [id, shelf] of Object.entries(warehouse.assignments)) {
  if (!ids.has(id)) issues.push({code: 'stale', name: id, path: shelf});
}
const identities = [];
for (const [file, size] of files) {
  if (live.has(file)) continue;
  sizes.unused += size;
  const identity = unusedImageIdentity(file);
  const imageId = identity ? randomUUID() : null;
  if (imageId) identities.push([imageId, identity]);
  issues.push({code: 'unused', path: file, size, ...(imageId ? {imageId} : {})});
}
const disk = fs.statfsSync(ROOT);
process.send?.({identities, checked, deep, sizes, free: disk.bavail * disk.bsize, issues, date: new Date().toISOString()});

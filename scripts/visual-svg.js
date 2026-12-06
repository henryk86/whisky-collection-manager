/** Evidence-based classification of single-level SVG edge rasterization differences. */
import {createHash} from 'node:crypto';
import {decodePNG} from './visual-png.js';

/** @typedef {{bounds: number[], digest: string}} SVGRegion */
/** @typedef {{bounds: number[], state: string, sources: string[]}} BrowserSVGRegion */

/**
 * Records the actual standalone SVG bytes served to the capture browser. SVGs
 * with external dependencies are deliberately not eligible for the exception.
 * @param {Map<string, string|null>} assets Observed resources of this capture run.
 * @param {string} url Resource URL.
 * @param {string} type Response media type.
 * @param {Buffer} bytes Response body.
 */
export function recordSVGAsset(assets, url, type, bytes) {
  const key = new URL(url);
  key.hash = '';
  if (!/^image\/svg\+xml(?:\s*;|$)/i.test(type)) {
    if (assets.has(key.href)) assets.set(key.href, null);
    return;
  }
  const markup = bytes.toString('utf8');
  // External styles, linked documents, embedded raster content, and animation
  // are not proven by a fingerprint of a single response body.
  const standalone = !/<(?:\w+:)?(?:script|style|foreignObject|image|use|animate\w*|set)\b|<\?xml-stylesheet|<!DOCTYPE|\b(?:href|src)\s*=|url\s*\(/i.test(markup);
  const digest = standalone ? createHash('sha256').update(bytes).digest('hex') : null;
  // Never certify a URL which returned different bodies during the same run.
  assets.set(key.href, assets.has(key.href) && assets.get(key.href) !== digest ? null : digest);
}

/**
 * Collects SVG source, computed paint properties, and exact element bounds
 * from the unmodified page. Covers inline SVGs, image elements and CSS
 * backgrounds, without selecting specific pages, icons or placeholders.
 * @param {string[]} origins Ephemeral local origins to normalize in evidence.
 * @param {number} width Screenshot width at device scale one.
 * @param {number} height Screenshot height, including offscreen full-page content.
 * @return {string} CDP Runtime.evaluate expression yielding browser evidence.
 */
export function svgEvidenceExpression(origins, width, height) {
  return `(()=>{
    const origins=${JSON.stringify(origins)}, width=${width}, height=${height};
    const normalize=value=>origins.reduce((text,origin)=>text.split(origin).join('http://wcm-visual-origin.invalid'),value);
    const isSVG=url=>/\\.svg(?:[?#]|$)/i.test(url)||/^data:image\\/svg\\+xml[;,]/i.test(url);
    const resolve=value=>new URL(value,document.baseURI).href;
    const urlPattern=()=>/url\\(\\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\\s*\\)/g;
    const urls=value=>[...value.matchAll(urlPattern())].map(m=>(m[1]??m[2]??m[3]).trim());
    const computedCache=new WeakMap(),styleCache=new WeakMap();
    const computed=el=>{if(!computedCache.has(el))computedCache.set(el,getComputedStyle(el));return computedCache.get(el);};
    const geometry=el=>{const r=el.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];};
    const styleOf=el=>{
      if(!styleCache.has(el)){
        const style=computed(el);
        // Include all resolved properties, not just fill/stroke. The inherited
        // color, compositing, clipping and layout context must agree as well.
        const values=Array.from(style).sort().map(key=>[key,style.getPropertyValue(key)]);
        styleCache.set(el,{style,values});
      }
      return styleCache.get(el);
    };
    const nodes=[];
    for(const el of document.querySelectorAll('body *')){
      const inline=el.localName==='svg'&&!el.parentElement?.closest('svg');
      if(!inline&&el.closest('svg'))continue;
      const r=geometry(el);
      if(r[2]<=r[0]||r[3]<=r[1]||r[2]<=0||r[3]<=0||r[0]>=width||r[1]>=height)continue;
      const style=computed(el);
      if(style.visibility!=='visible'||style.display==='none')continue;
      const img=el.localName==='img'&&el.complete&&el.naturalWidth>0&&isSVG(el.currentSrc);
      const background=urls(style.backgroundImage);
      const hasBackground=background.length>0&&background.every(isSVG);
      if(!inline&&!img&&!hasBackground)continue;
      const sources=[];
      if(img)sources.push(el.currentSrc);
      if(hasBackground)sources.push(...background.map(resolve));
      const descendants=inline?[...el.querySelectorAll('*')]:[];
      // Do not infer the contents of another document or a referenced SVG
      // subtree outside this root. Ordinary local clip paths remain eligible.
      if(descendants.some(node=>['use','image','foreignObject','script','animate','animateMotion','animateTransform','set','style'].includes(node.localName)))continue;
      const localIds=new Map();
      const subtree=[el,...descendants];
      if(inline){
        for(const node of subtree){
          if(node.id&&document.getElementById(node.id)===node&&document.querySelectorAll('#'+CSS.escape(node.id)).length===1){
            localIds.set(node.id,'local-'+localIds.size);
          }
        }
      }
      const localReference=value=>{
        if(value.startsWith('#'))return localIds.get(value.slice(1));
        try{
          const u=new URL(value,document.baseURI);
          const localDocument=[document.baseURI,location.href].some(base=>u.href.split('#')[0]===base.split('#')[0]);
          return localDocument?localIds.get(u.hash.slice(1)):undefined;
        }catch{return undefined;}
      };
      if(inline&&subtree.some(node=>{
        const s=styleOf(node).style;
        return ['fill','stroke','clip-path','mask-image','filter','marker-start','marker-mid','marker-end'].some(key=>urls(s.getPropertyValue(key)).some(url=>!localReference(url)));
      }))continue;
      // Fixture record IDs vary between the two fresh servers. Canonicalize
      // only unique, resolved references within this SVG, not unrelated IDs
      // or arbitrary strings. Their target definitions and styles are retained.
      const paintValue=value=>normalize(value.replace(urlPattern(),(match,a,b,c)=>{
        const local=localReference((a??b??c).trim());
        return local?'url(#'+local+')':match;
      }));
      const attrs=node=>[...node.attributes].map(a=>[a.name,
        a.name==='id'&&localIds.has(a.value)?localIds.get(a.value):paintValue(a.value)
      ]).sort((a,b)=>a[0].localeCompare(b[0]));
      const paintStyle=node=>styleOf(node).values.map(([key,value])=>[key,paintValue(value)]);
      const tree=node=>[node.localName,attrs(node),paintStyle(node),
        [...node.childNodes].filter(child=>child.nodeType===1||child.nodeType===3).map(child=>child.nodeType===1?tree(child):child.nodeValue)];
      const context=[];
      for(let node=el;node;node=node.parentElement){
        context.push([node.localName,geometry(node),paintStyle(node)]);
      }
      const state=JSON.stringify([attrs(el),inline?tree(el):null,context]);
      nodes.push({bounds:r,state,sources:[...new Set(sources)]});
    }
    return nodes;
  })()`;
}

/**
 * Compacts the browser evidence into stable fingerprints. Unknown or linked
 * external resources cannot certify a region.
 * @param {BrowserSVGRegion[]} regions Browser measurements.
 * @param {Map<string,string|null>} assets Observed SVG response fingerprints.
 * @return {SVGRegion[]} Proven SVG regions in stable order.
 */
export function fingerprintSVGRegions(regions, assets) {
  return regions.flatMap(({bounds, state, sources}) => {
    const hashes = sources.map(source => {
      if (/^data:image\/svg\+xml[;,]/i.test(source)) return null;
      const key = new URL(source);
      key.hash = '';
      return assets.get(key.href);
    });
    if (hashes.some(hash => !hash)) return [];
    return [{bounds, digest: createHash('sha256').update(state).update(JSON.stringify(hashes)).digest('hex')}];
  }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

/**
 * Validates capture evidence without trusting missing or malformed metadata.
 * @param {unknown} value Serialized SVG regions.
 * @return {boolean} Whether all regions have finite bounds and valid hashes.
 */
export function validSVGRegions(value) {
  return Array.isArray(value) && value.every(region => region &&
    Array.isArray(region.bounds) && region.bounds.length === 4 && region.bounds.every(Number.isFinite) &&
    region.bounds[2] > region.bounds[0] && region.bounds[3] > region.bounds[1] &&
    typeof region.digest === 'string' && /^[a-f0-9]{64}$/.test(region.digest));
}

/**
 * Tests whether a differing pixel has local edge contrast. Flat color fills
 * cannot be classified as rounding differences, even inside an SVG rectangle.
 * @param {{pixels: Buffer, width: number, height: number, channels: number}} image Decoded screenshot.
 * @param {number} x Pixel column.
 * @param {number} y Pixel row.
 * @return {boolean} A neighbor differs by at least eight RGB levels.
 */
function hasEdge(image, x, y) {
  const at = (y * image.width + x) * image.channels;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= image.width || y + dy < 0 || y + dy >= image.height) continue;
      const neighbor = ((y + dy) * image.width + x + dx) * image.channels;
      for (let c = 0; c < 3; c++) {
        if (Math.abs(image.pixels[at + c] - image.pixels[neighbor + c]) >= 8) return true;
      }
    }
  }
  return false;
}

/**
 * Accepts only an entirely SVG-edge-related difference at the smallest RGB
 * quantization step, with exactly matching source and rendering evidence. A
 * single unexplained pixel rejects this additional exception. No PNG is masked
 * or altered, and the original exact pixel comparison remains authoritative.
 * @param {Buffer} beforeBytes Original base PNG.
 * @param {Buffer} afterBytes Original candidate PNG.
 * @param {SVGRegion[]|undefined} beforeRegions Base SVG evidence.
 * @param {SVGRegion[]|undefined} afterRegions Candidate SVG evidence.
 * @return {boolean} Whether every changed pixel meets the SVG rounding rule.
 */
export function isSVGRoundingNoise(beforeBytes, afterBytes, beforeRegions, afterRegions) {
  if (!validSVGRegions(beforeRegions) || !validSVGRegions(afterRegions) || !beforeRegions?.length ||
    JSON.stringify(beforeRegions) !== JSON.stringify(afterRegions)) return false;
  const a = decodePNG(beforeBytes), b = decodePNG(afterBytes);
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) return false;
  let changed = false;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const at = (y * a.width + x) * a.channels;
      let maximum = 0;
      for (let c = 0; c < 3; c++) maximum = Math.max(maximum, Math.abs(a.pixels[at + c] - b.pixels[at + c]));
      if (a.channels === 4 && a.pixels[at + 3] !== b.pixels[at + 3]) return false;
      if (!maximum) continue;
      changed = true;
      if (maximum > 1 || !beforeRegions.some(({bounds: [left, top, right, bottom]}) =>
        x >= Math.floor(left) && x < Math.ceil(right) && y >= Math.floor(top) && y < Math.ceil(bottom)) ||
        !hasEdge(a, x, y) || !hasEdge(b, x, y)) return false;
    }
  }
  return changed;
}

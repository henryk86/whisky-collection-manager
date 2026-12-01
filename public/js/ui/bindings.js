/** @fileoverview Shared validation and normalization of template bindings. */
const attributeName = /^[a-zA-Z_:][\w:.-]*$/;
const tagName = /^(?:a|article|button|dd|div|dl|dt|h2|h3|p|section|span|strong)$/;
const booleanAttributes = new Set(['checked', 'disabled', 'hidden', 'open', 'required', 'selected', 'multiple', 'readonly', 'autofocus']);

/**
 * Validates a dynamic tag against the supported semantic element choices.
 * @param {*} value Application-selected element name.
 * @return {string} Validated tag name.
 */
export function checkedTag(value) {
  const name = String(value);
  if (!tagName.test(name)) throw new Error(`Invalid template tag: ${name}`);
  return name;
}

/**
 * Validates an attribute name, rejecting executable event attributes.
 * @param {string} name Attribute name.
 * @return {string} Validated name.
 */
export function checkedAttribute(name) {
  if (!attributeName.test(name) || /^on/i.test(name) || name.toLowerCase() === 'srcdoc') {
    throw new Error(`Invalid template attribute: ${name}`);
  }
  return name;
}

/**
 * Checks bound URL attributes, independently of the application's CSP.
 * Relative HTTP paths and local fragments are valid. Blob URLs are used for
 * downloads and photo previews; only raster image data URLs are accepted as src.
 * @param {string} name Attribute name.
 * @param {string} value Literal URL value.
 * @return {boolean} Whether the dynamic attribute can be applied safely.
 */
export function safeBoundUrl(name, value) {
  const attribute = name.toLowerCase();
  if (['srcset', 'imagesrcset', 'ping'].includes(attribute)) return false;
  if (!['href', 'xlink:href', 'src', 'action', 'formaction', 'poster', 'cite', 'background', 'data'].includes(attribute)) return true;
  let url;
  try {url = new URL(value, 'https://wcm.invalid/');}
  catch {return false;}
  if (['https:', 'http:'].includes(url.protocol)) return true;
  if (url.protocol === 'blob:') return ['href', 'src', 'poster'].includes(attribute);
  return ['src', 'poster'].includes(attribute) && /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(value);
}

/**
 * Converts an attribute map into validated literal values. Nullish values
 * omit attributes; false only omits HTML boolean attributes (ARIA retains it).
 * @param {*} value Attribute map, not an HTML string.
 * @return {Array<[string, string, boolean]>} Validated name, literal value and boolean-attribute flag.
 */
export function attributeEntries(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError('Template attributes must be a plain object');
  }
  return Object.entries(value).flatMap(([name, item]) => {
    checkedAttribute(name);
    const flag = booleanAttributes.has(name.toLowerCase());
    if (item == null || (flag && item === false)) return [];
    if (!['string', 'number', 'boolean'].includes(typeof item)) {
      throw new TypeError(`Invalid template attribute value: ${name}`);
    }
    return [[name, flag && item === true ? '' : String(item), flag && item === true]];
  });
}

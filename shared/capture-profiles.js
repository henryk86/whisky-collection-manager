/**
 * Supported field descriptors for optional quick-capture entry profiles.
 * Profiles configure existing collection fields; they never add collection schema fields.
 */
export const CAPTURE_FIELDS = Object.freeze([
  {key: 'photo', label: 'capture.photo', type: 'photo', section: 'media'},
  {key: 'distilleryId', label: 'analytics.filters.distillery', type: 'distillery', section: 'bottling'},
  {key: 'name', label: 'forms.bottling.whiskyNameRequired', type: 'text', section: 'bottling'},
  {key: 'subtitle', label: 'forms.bottling.subtitle', type: 'text', section: 'bottling'},
  {key: 'bottler', label: 'forms.bottling.bottler', type: 'text', section: 'bottling'},
  {key: 'label', label: 'forms.bottling.label', type: 'text', section: 'bottling'},
  {key: 'brand', label: 'forms.bottling.brandOrProductLine', type: 'text', section: 'bottling'},
  {key: 'bottledFor', label: 'forms.bottling.bottledFor', type: 'text', section: 'bottling'},
  {key: 'market', label: 'forms.bottling.market', type: 'text', section: 'bottling'},
  {key: 'whiskyType', label: 'forms.bottling.whiskyCategory', type: 'category', section: 'bottling'},
  {key: 'ageYears', label: 'forms.bottling.ageYears', type: 'number', section: 'bottling'},
  {key: 'abv', label: 'forms.bottling.abv', type: 'number', section: 'bottling'},
  {key: 'nominalVolumeMl', label: 'forms.bottling.nominalVolume', type: 'number', section: 'bottling'},
  {key: 'releaseYear', label: 'forms.bottling.releaseYear', type: 'number', section: 'bottling'},
  {key: 'distillationYear', label: 'forms.bottling.distillationYear', type: 'number', section: 'bottling'},
  {key: 'distillationDate', label: 'forms.bottling.distillationDate', type: 'date', section: 'bottling'},
  {key: 'bottlingYear', label: 'forms.bottling.bottlingYear', type: 'number', section: 'bottling'},
  {key: 'bottlingDate', label: 'forms.bottling.bottlingDate', type: 'date', section: 'bottling'},
  {key: 'caskType', label: 'forms.bottling.caskType', type: 'text', section: 'bottling'},
  {key: 'caskNumber', label: 'forms.bottling.caskNumber', type: 'text', section: 'bottling'},
  {key: 'limitedEditionCount', label: 'forms.bottling.limitedBottleCount', type: 'number', section: 'bottling'},
  {key: 'whiskybaseId', label: 'forms.bottling.whiskybaseId', type: 'text', section: 'bottling'},
  {key: 'whiskybaseUrl', label: 'forms.bottling.whiskybaseUrl', type: 'url', section: 'bottling'},
  {key: 'description', label: 'forms.bottling.comment', type: 'multiline', section: 'bottling'},
  {key: 'compositionComplete', label: 'forms.bottling.blendCompositionComplete', type: 'composition', section: 'bottling'},
  {key: 'coloured', label: 'bottling.properties.coloured.label', type: 'property', section: 'bottling'},
  {key: 'chillFiltered', label: 'bottling.properties.chillFiltered.label', type: 'property', section: 'bottling'},
  {key: 'caskStrength', label: 'bottling.properties.caskStrength.label', type: 'property', section: 'bottling'},
  {key: 'singleCask', label: 'bottling.properties.singleCask.label', type: 'property', section: 'bottling'},
  {key: 'coreRange', label: 'bottling.properties.coreRange.label', type: 'property', section: 'bottling'},
  {key: 'completionStatus', label: 'forms.bottle.editStatus', type: 'completion', section: 'bottling'},
  {key: 'inventoryNumber', label: 'forms.bottle.inventoryNumber', type: 'text', section: 'bottle'},
  {key: 'bottleNumber', label: 'forms.bottle.bottleNumber', type: 'text', section: 'bottle'},
  {key: 'volumeMl', label: 'forms.bottle.size', type: 'number', section: 'bottle'},
  {key: 'status', label: 'forms.bottle.statusLabel', type: 'status', section: 'bottle'},
  {key: 'purchaseDate', label: 'forms.bottle.purchaseDate', type: 'date', section: 'bottle'},
  {key: 'purchasePrice', label: 'forms.bottle.purchasePrice', type: 'number', section: 'bottle'},
  {key: 'currency', label: 'forms.bottle.currency', type: 'text', section: 'bottle'},
  {key: 'merchant', label: 'forms.bottle.seller', type: 'text', section: 'bottle'},
  {key: 'openedAt', label: 'forms.bottle.openingDate', type: 'date', section: 'bottle'},
  {key: 'emptiedAt', label: 'forms.bottle.emptyDate', type: 'date', section: 'bottle'},
  {key: 'comment', label: 'forms.bottle.personalComment', type: 'multiline', section: 'bottle'},
  {key: 'shelfId', label: 'detail.fields.storageLocation', type: 'shelf', section: 'bottle'},
]);

/** A built-in unmodifiable entry point preserves the pre-existing paired workflow. */
export const STANDARD_CAPTURE_PROFILE = Object.freeze({id: 'standard', name: 'Standard', builtIn: true});

/**
 * Creates an editable sample profile with defaults limited to physical-bottle data.
 * @param {string=} id Optional browser-generated retry-safe identity.
 * @return {Object} Unsaved sample profile definition.
 */
export function newCaptureProfile(id = crypto.randomUUID()) {
  return {
    id, name: '', target: 'sample', queuePhotos: true,
    fields: [
      {key: 'photo', required: false, defaultValue: '', remember: false},
      {key: 'bottler', required: false, defaultValue: '', remember: true},
      {key: 'distilleryId', required: false, defaultValue: '', remember: false},
      {key: 'name', required: true, defaultValue: '', remember: false},
      {key: 'subtitle', required: false, defaultValue: '', remember: false},
      {key: 'volumeMl', required: true, defaultValue: '50', remember: false},
      {key: 'abv', required: false, defaultValue: '', remember: false},
    ],
  };
}

/**
 * Validates untrusted, persisted profile configuration using a fixed field allowlist.
 * @param {unknown} input Possible profile array from an API request or disk.
 * @return {Object[]} Validated, copied custom profiles.
 * @throws {TypeError} When fields, defaults, identifiers or sizes violate the contract.
 */
export function normalizeCaptureProfiles(input) {
  if (!Array.isArray(input) || input.length > 20) throw new TypeError('Invalid quick-capture profiles');
  const ids = new Set();
  const available = new Map(CAPTURE_FIELDS.map(field => [field.key, field]));
  return input.map(profile => {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
      !/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(profile.id || '') || ids.has(profile.id) ||
      typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 80 ||
      !['sample', 'standard'].includes(profile.target) || typeof profile.queuePhotos !== 'boolean' ||
      !Array.isArray(profile.fields) || profile.fields.length < 1 || profile.fields.length > CAPTURE_FIELDS.length) {
      throw new TypeError('Invalid quick-capture profile');
    }
    ids.add(profile.id);
    const used = new Set();
    const fields = profile.fields.map(field => {
      const spec = available.get(field?.key);
      if (!spec || used.has(field.key) || typeof field.required !== 'boolean' || typeof field.remember !== 'boolean' ||
        typeof field.defaultValue !== 'string' || field.defaultValue.length > 180) throw new TypeError('Invalid quick-capture field');
      if (spec.type === 'photo' && (field.required || field.remember || field.defaultValue || field.fixed)) throw new TypeError('Invalid photo configuration');
      if (spec.type === 'number' && field.defaultValue && (!Number.isFinite(Number(field.defaultValue)) || Number(field.defaultValue) < 0)) throw new TypeError('Invalid number default');
      if (spec.type === 'status' && field.defaultValue && !['closed', 'open', 'empty'].includes(field.defaultValue)) throw new TypeError('Invalid status default');
      if (spec.type === 'property' && field.defaultValue && !['true', 'false'].includes(field.defaultValue)) throw new TypeError('Invalid property default');
      if (spec.type === 'composition' && field.defaultValue && !['true', 'false'].includes(field.defaultValue)) throw new TypeError('Invalid composition default');
      if (spec.type === 'completion' && field.defaultValue && !['complete', 'incomplete'].includes(field.defaultValue)) throw new TypeError('Invalid completion default');
      if (spec.type === 'date' && field.defaultValue && !/^\d{4}-\d{2}-\d{2}$/.test(field.defaultValue)) throw new TypeError('Invalid date default');
      if (field.fixed !== undefined && typeof field.fixed !== 'boolean') throw new TypeError('Invalid fixed field');
      if (field.fixed && !field.defaultValue.trim()) throw new TypeError('Fixed field needs a default');
      used.add(field.key);
      return {key: field.key, required: field.required, remember: field.remember, defaultValue: field.defaultValue,
        ...(field.fixed ? {fixed: true} : {})};
    });
    return {id: profile.id, name: profile.name.trim(), target: profile.target, queuePhotos: profile.queuePhotos, fields};
  });
}

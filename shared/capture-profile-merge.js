/**
 * Three-way reconciliation of one capture profile after an optimistic-write
 * conflict. The saved field IDs and their order are part of the edit, not
 * transient controls. Unrelated remote edits must not be overwritten.
 *
 * @param {Object|null} base Profile when editing started; null for a new profile.
 * @param {Object} mine Structured local draft.
 * @param {Object|null} remote Latest account profile with the same stable ID.
 * @return {{merged: Object|null, resolved?: Object, conflicts: string[]}} Safe merge or a candidate requiring an explicit choice.
 */
export function mergeCaptureProfile(base, mine, remote) {
  if (!base) return remote ? {merged: null, conflicts: ['id']} : {merged: structuredClone(mine), conflicts: []};
  if (!remote) return {merged: null, conflicts: ['deleted']};
  const conflicts = [];
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

  /** Choose one property only when neither editor changed it incompatibly. */
  const pick = (before, local, latest, path) => {
    if (same(local, latest) || same(before, latest)) return local;
    if (same(before, local)) return latest;
    conflicts.push(path);
    return local;
  };
  const merged = {
    id: mine.id,
    name: pick(base.name, mine.name, remote.name, 'name'),
    target: pick(base.target, mine.target, remote.target, 'target'),
    queuePhotos: pick(base.queuePhotos, mine.queuePhotos, remote.queuePhotos, 'queuePhotos'),
    fields: [],
  };
  const indexed = list => new Map(list.map(field => [field.key, field]));
  const old = indexed(base.fields), local = indexed(mine.fields), latest = indexed(remote.fields);
  const keys = [...new Set([...mine.fields.map(field => field.key), ...remote.fields.map(field => field.key)])];
  const fields = new Map();
  for (const key of keys) {
    const before = old.get(key), draft = local.get(key), server = latest.get(key);
    if (same(draft, server) || same(before, server)) {
      if (draft) fields.set(key, draft);
    } else if (same(before, draft)) {
      if (server) fields.set(key, server);
    } else if (!before || !draft || !server) {
      conflicts.push(`fields.${key}`);
      if (draft) fields.set(key, draft);
    } else {
      const field = {key};
      for (const property of ['required', 'remember', 'fixed', 'defaultValue']) {
        const value = pick(before[property], draft[property], server[property], `fields.${key}.${property}`);
        if (value !== undefined) field[property] = value;
      }
      fields.set(key, field);
    }
  }
  const order = list => list.map(field => field.key);
  const baseKeys = order(base.fields), mineKeys = order(mine.fields), remoteKeys = order(remote.fields);
  const reordered = keys => !same(keys.filter(key => baseKeys.includes(key)), baseKeys.filter(key => keys.includes(key)));
  const localOrderChanged = reordered(mineKeys), serverOrderChanged = reordered(remoteKeys);
  if (localOrderChanged && serverOrderChanged && !same(mineKeys.filter(key => remoteKeys.includes(key)), remoteKeys.filter(key => mineKeys.includes(key))))
    conflicts.push('fields.order');
  const preferred = localOrderChanged ? mineKeys : remoteKeys;
  for (const key of [...preferred, ...mineKeys, ...remoteKeys]) {
    const field = fields.get(key);
    if (field && !merged.fields.some(item => item.key === key)) merged.fields.push(field);
  }
  return {merged: conflicts.length ? null : merged, resolved: merged, conflicts};
}

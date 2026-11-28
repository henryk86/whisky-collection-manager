import {change} from '../storage/collection-store.js';
import {now} from '../domain/collection.js';
import {replaceCollectionTag} from '../domain/tags.js';

/**
 * Renames, merges or removes an existing label atomically across inventory and presets.
 * @param {*} input Untrusted oldName and newName (null for deletion).
 * @return {Promise<{name:string|null,bottlings:number,bottles:number}>} Persisted mutation result.
 */
export function updateTags(input) {
  return change(collection => replaceCollectionTag(collection, input?.oldName, input?.newName, now()));
}

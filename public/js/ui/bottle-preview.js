import {composeMarkup} from './render-plan.js';
import {displayImageUrl} from './format.js';
import {loadTemplates} from './templates.js';

const renderTemplate = await loadTemplates('components/bottle-preview.html');

/**
 * Shared read-only photo/facts/action layout for both physical bottles and releases.
 * @param {{name: string, photoPath: ?string, fields: Array<Array<*>>, actions: import('./render-plan.js').RenderContent, recordAttributes: import('./render-plan.js').AttributeMap, comment?: string}} options Preview facts, identity and context-specific actions.
 * @return {!import('./render-plan.js').RenderPlan} Responsive preview dialog content.
 */
export function bottlePreviewLayout({name, photoPath, fields, actions, recordAttributes, comment = ''}) {
  return renderTemplate('preview', {
    recordAttributes,
    photo: photoPath ? renderTemplate('previewPhoto', {src: displayImageUrl(photoPath, 'thumb'), alt: name}) : renderTemplate('previewPlaceholder'),
    name,
    fields: composeMarkup(fields.map(([label, value]) => renderTemplate('previewField', {
      label: String(label ?? ''), value: String(value ?? ''),
    }))),
    comment: comment ? renderTemplate('previewComment', {comment}) : '',
    actions,
  });
}

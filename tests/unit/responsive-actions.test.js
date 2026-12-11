import test from 'node:test';
import assert from 'node:assert/strict';
import {actionButton, actionLink, fileAction, exportActionGroup} from '../../public/js/ui/buttons.js';
import {downloadIcon, copyIcon, editIcon, newBottlingIcon} from '../../public/js/ui/action-icons.js';
import {composeMarkup} from '../../public/js/ui/render-plan.js';

test('responsive actions preserve the accessible name, action and explicit size', () => {
  const button = actionButton({label: 'Edit bottle', action: 'edit-bottle', icon: editIcon, responsive: true, size: 'small', disabled: true});
  assert.match(String(button.values.classes), /ds-button--responsive/);
  assert.match(String(button.values.classes), /\bsmall\b/);
  assert.deepEqual(button.values.ariaLabelAttributes, {'aria-label': 'Edit bottle'});
  assert.deepEqual(button.values.titleAttributes, {title: 'Edit bottle'});
  assert.deepEqual(button.values.dataActAttributes, {'data-act': 'edit-bottle'});
  assert.deepEqual(button.values.disabledAttributes, {disabled: true});
  assert.equal(actionButton({label: 'Save'}).values.buttonLabel, 'Save');
});

test('short mobile labels and native file inputs retain their full names', () => {
  const button = actionButton({label: 'Add bottle', icon: newBottlingIcon, mobileLabel: 'Bottle'});
  assert.deepEqual(button.values.buttonLabel.values, {label: 'Add bottle', mobileLabel: 'Bottle'});
  assert.deepEqual(button.values.ariaLabelAttributes, {'aria-label': 'Add bottle'});
  const file = fileAction({label: 'Add photos', icon: newBottlingIcon, mobileLabel: 'Photos', className: 'photo-add', attributes: {accept: 'image/*', multiple: true}});
  assert.deepEqual(file.values.attributes, {accept: 'image/*', multiple: true, 'aria-label': 'Add photos'});
});

test('export groups retain a single native action set and disabled trigger', () => {
  const actions = composeMarkup(actionLink({href: '/api/export/csv', icon: downloadIcon, label: 'CSV', attributes: {download: ''}}), actionButton({action: 'export-pdf', label: 'PDF', icon: downloadIcon}));
  const group = exportActionGroup({id: 'formats', label: 'Export', accessibleLabel: 'Export collection', actions, disabled: true});
  assert.equal(group.values.actions, actions);
  assert.equal(group.values.id, 'formats');
  assert.deepEqual(group.values.toggle.values.disabledAttributes, {disabled: true});
  assert.equal(actions.parts[0].values.tag, 'a');
  assert.deepEqual(actions.parts[0].values.typeAttributes, {href: '/api/export/csv'});
  assert.deepEqual(actions.parts[0].values.attributes, {download: ''});
  assert.match(downloadIcon.source, /M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4/);
  assert.match(copyIcon.source, /M16 8V5\.5A1\.5 1\.5 0 0 0 14\.5 4/);
});


test('only standard icon-and-text actions participate in mobile row sizing', () => {
  const options = {label: 'Save', icon: editIcon};
  const participates = plan => String(plan.values.classes).split(' ').includes('ds-action--labelled');
  for (const extra of [{}, {mobileLabel: 'Save'}, {disabled: true}, {loading: true}, {variant: 'primary'}, {variant: 'destructive'}]) {
    assert.equal(participates(actionButton({...options, ...extra})), true);
  }
  for (const extra of [{responsive: true}, {iconOnly: true}, {size: 'small'}, {size: 'large'}, {variant: 'icon'}, {variant: 'text'}, {icon: ''}, {label: ''}]) {
    assert.equal(participates(actionButton({...options, ...extra})), false);
  }
  assert.equal(participates(actionLink({...options, href: '/api/export/csv'})), true);
  const file = {label: 'Photos', icon: newBottlingIcon, className: 'photo-add', attributes: {accept: 'image/*', multiple: true}};
  assert.equal(participates(fileAction(file)), true);
  assert.equal(participates(fileAction({...file, responsive: true})), false);
});

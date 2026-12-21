import test from 'node:test';
import assert from 'node:assert/strict';
import {createEditGuard, singleEditorSave, formSnapshot} from '../../public/js/ui/edit-guard.js';
import {createTastingHistory} from '../../public/js/domain/tasting-history.js';

test('clean and reverted editors leave synchronously without a confirmation', () => {
  const history = createTastingHistory({tastedOn: '2026-12-01', title: 'Original'});
  const guard = createEditGuard({choose: () => {assert.fail('unexpected confirmation');}});
  const editor = {isDirty: () => history.isDirty, discard: () => assert.fail('unexpected discard')};
  assert.equal(guard.authorize(editor), true);
  history.record({...history.value, tastedOn: '2026-12-02', title: 'Edited'});
  assert.equal(history.isDirty, true);
  history.undo();
  assert.equal(guard.authorize(editor), true);
  history.redo();
  assert.equal(history.value.title, 'Edited');
  assert.equal(history.value.tastedOn, '2026-12-02');
});

test('guard rejects repeated navigation and never discards after a failed save', async () => {
  let choose;
  let saves = 0;
  let discards = 0;
  const guard = createEditGuard({choose: () => new Promise(resolve => {choose = resolve;})});
  const participant = {isDirty: () => true, save: async () => {saves++; return false;}, discard: () => {discards++;}};
  const first = guard.authorize(participant);
  assert.equal(guard.authorize(participant), false);
  choose('save');
  assert.equal(await first, false);
  assert.equal(saves, 1);
  assert.equal(discards, 0);
  const second = guard.authorize(participant);
  choose('discard');
  assert.equal(await second, true);
  assert.equal(discards, 1);
});

test('a direct save and an attempted leave await exactly one persistence operation', async () => {
  let resolveSave;
  let calls = 0;
  const mutation = singleEditorSave(() => {calls++; return new Promise(resolve => {resolveSave = resolve;});});
  const guard = createEditGuard({choose: () => assert.fail('pending save must not prompt')});
  const editor = {...mutation, isDirty: () => true, discard: () => assert.fail('must not discard')};
  const direct = mutation.save();
  const leaving = guard.authorize(editor);
  assert.equal(mutation.save(), direct);
  await Promise.resolve();
  assert.equal(calls, 1);
  resolveSave(true);
  assert.equal(await leaving, true);
  assert.equal(await direct, true);
  assert.equal(mutation.pending(), null);
});

test('a draft without a meaningful save action offers only continue and discard', async () => {
  let discarded = false;
  const guard = createEditGuard({choose: async (_title, _message, options) => {
    assert.deepEqual(options.map(option => option.id), ['cancel', 'discard']);
    return 'discard';
  }});
  assert.equal(await guard.authorize({isDirty: () => true, canSave: () => false, save: async () => assert.fail('cannot save'), discard: () => {discarded = true;}}), true);
  assert.equal(discarded, true);
});

test('programmatic form initialization never asks to discard an untouched editor', async () => {
  const {formParticipant} = await import('../../public/js/ui/edit-guard.js');
  const previousFormData = globalThis.FormData;
  class MockFormData {
    constructor(form) {this.form = form;}

    entries() {return Object.entries(this.form.values)[Symbol.iterator]();}
  }
  globalThis.FormData = MockFormData;
  try {
    const listeners = new Map();
    const form = {
      values: {kind: 'bottles', expected: '2'},
      dataset: {},
      addEventListener(name, callback) {
        if (!listeners.has(name)) listeners.set(name, []);
        listeners.get(name).push(callback);
      },
      querySelectorAll: () => [],
    };
    const emit = (name, target = {}) => {
      for (const listener of listeners.get(name) || []) listener({target});
    };
    const snapshot = formSnapshot(form);
    const participant = formParticipant(form, snapshot, async () => true, () => null);
    // Opening the dialog can asynchronously initialize values without input events.
    form.values.expected = '4';
    assert.equal(participant.isDirty(), false);
    emit('click', {closest: () => ({getAttribute: () => 'close-modal'})});
    assert.equal(participant.isDirty(), false, 'closing must not mark the draft as edited');
    // Focusing the field begins an edit from its fully initialized state.
    emit('focusin');
    form.values.expected = '5';
    emit('input');
    assert.equal(participant.isDirty(), true);
    form.values.expected = '4';
    emit('input');
    assert.equal(participant.isDirty(), false, 'reverting a user edit is clean');
  } finally {
    globalThis.FormData = previousFormData;
  }
});

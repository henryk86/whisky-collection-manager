import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from './support.js';
import {requestJson} from '../helpers/server.js';

const sample = {id: '11111111-1111-4111-8111-111111111111', name: 'Original', target: 'sample', queuePhotos: true,
  fields: [{key: 'name', required: true, remember: false, defaultValue: ''},
    {key: 'volumeMl', required: true, remember: false, defaultValue: '50'}]};

async function write(base, profiles, revision) {
  const response = await fetch(`${base}/api/quick-capture/profiles`, {
    method: 'PUT', headers: {'Content-Type': 'application/json', 'If-Match': revision},
    body: JSON.stringify({profiles}),
  });
  assert.equal(response.status, 200);
  return response.json();
}

test('browser: profile editor guards structural changes, reversals, cancel, discard and guarded save', async () => {
  await session(async ({page, open, base}) => {
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    const form = page.locator('#quick-capture-profile-form');
    await form.waitFor();
    await page.locator('[name="profileName"]').fill('Draft remains');
    await page.keyboard.press('Escape');
    await page.locator('[data-choice="cancel"]').click();
    assert.equal(await page.locator('[name="profileName"]').inputValue(), 'Draft remains');
    await page.locator('[data-field-key="name"] [data-act="quick-capture-field-up"]').click();
    await page.keyboard.press('Escape');
    await page.locator('[data-choice="discard"]').click();
    await form.waitFor({state: 'detached'});
    assert.deepEqual((await requestJson(base, '/api/quick-capture/profiles')).data.profiles, []);
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-new"]').click();
    await form.waitFor();
    await page.locator('[name="profileName"]').fill('Guarded profile');
    await page.keyboard.press('Escape');
    await page.locator('[data-choice="save"]').click();
    await form.waitFor({state: 'detached'});
    const profiles = (await requestJson(base, '/api/quick-capture/profiles')).data.profiles;
    assert.deepEqual(profiles.map(profile => profile.name), ['Guarded profile']);
  });
});

test('browser: profile conflicts preserve drafts, require explicit override and merge unrelated remote settings', async () => {
  await session(async ({page, open, base}) => {
    const initial = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [sample], initial.editRevision);
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-edit-one"]').click();
    const form = page.locator('#quick-capture-profile-form');
    await form.waitFor();
    await page.locator('[name="profileName"]').fill('Local name');
    const current = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [{...sample, name: 'Remote name', queuePhotos: false}], current.editRevision);
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-choice="cancel"]').click();
    assert.equal(await page.locator('[name="profileName"]').inputValue(), 'Local name');
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-choice="save"]').click();
    await form.waitFor({state: 'detached'});
    const saved = (await requestJson(base, '/api/quick-capture/profiles')).data.profiles[0];
    assert.equal(saved.name, 'Local name');
    assert.equal(saved.queuePhotos, false, 'unrelated server changes remain intact');
  });
});

test('browser: deleting the edited profile remotely requires a deliberate decision', async () => {
  await session(async ({page, open, base}) => {
    const initial = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [sample], initial.editRevision);
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-edit-one"]').click();
    const form = page.locator('#quick-capture-profile-form');
    await form.waitFor();
    await page.locator('[name="profileName"]').fill('Keep local draft');
    const current = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [], current.editRevision);
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-choice="cancel"]').click();
    assert.equal(await page.locator('[name="profileName"]').inputValue(), 'Keep local draft');
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-choice="save"]').click();
    await form.waitFor({state: 'detached'});
    assert.equal((await requestJson(base, '/api/quick-capture/profiles')).data.profiles[0].name, 'Keep local draft');
  });
});

test('browser: external edits to another profile merge without overriding either profile', async () => {
  await session(async ({page, open, base}) => {
    const other = {...sample, id: '22222222-2222-4222-8222-222222222222', name: 'Other profile'};
    const initial = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [sample, other], initial.editRevision);
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-edit-one"]').first().click();
    const form = page.locator('#quick-capture-profile-form');
    await form.waitFor();
    await page.locator('[name="profileName"]').fill('Changed locally');
    const current = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [sample, {...other, name: 'Changed elsewhere'}], current.editRevision);
    await form.locator('button[type="submit"]').click();
    await form.waitFor({state: 'detached'});
    const after = (await requestJson(base, '/api/quick-capture/profiles')).data.profiles;
    assert.equal(after.find(profile => profile.id === sample.id).name, 'Changed locally');
    assert.equal(after.find(profile => profile.id === other.id).name, 'Changed elsewhere');
  });
});

test('browser: server-version choice resets the active editor without a page reload', async () => {
  await session(async ({page, open, base}) => {
    const initial = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [sample], initial.editRevision);
    await open({query: '?view=quick-capture'});
    await page.locator('[data-act="quick-capture-profile-manage"]').click();
    await page.locator('[data-act="quick-capture-profile-edit-one"]').click();
    const form = page.locator('#quick-capture-profile-form');
    await form.waitFor();
    await page.locator('[name="profileName"]').fill('Unsaved version');
    const current = (await requestJson(base, '/api/quick-capture/profiles')).data;
    await write(base, [{...sample, name: 'Server version'}], current.editRevision);
    await form.locator('button[type="submit"]').click();
    await page.locator('[data-choice="discard"]').click();
    assert.equal(await page.locator('[name="profileName"]').inputValue(), 'Server version');
    await page.keyboard.press('Escape');
    await form.waitFor({state: 'detached'});
    assert.equal((await requestJson(base, '/api/quick-capture/profiles')).data.profiles[0].name, 'Server version');
  });
});

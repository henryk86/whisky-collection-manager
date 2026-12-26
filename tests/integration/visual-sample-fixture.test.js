import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer, requestJson} from '../helpers/server.js';
import {visualFeatureFixtures} from '../../scripts/visual-extended-fixtures.js';

test('sample provider creates closed and open samples beside a standard bottle', async () => {
  const server = await startTestServer();
  try {
    await visualFeatureFixtures(server.base)['collection-samples']();
    const {data} = await requestJson(server.base, '/api/collection');
    const bottles = data.bottlings.flatMap(bottling => bottling.bottles.map(({status, volumeType}) => `${bottling.name}: ${volumeType} ${status}`));
    assert.deepEqual(bottles.sort(), [
      'Visual sample mixed: sample closed', 'Visual sample mixed: sample open',
      'Visual sample mixed: standard closed', 'Visual sample only: sample closed',
    ]);
  } finally {await server.stop();}
});

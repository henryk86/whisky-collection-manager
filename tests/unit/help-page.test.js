import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRoute, routeUrl} from '../../public/js/navigation/routes.js';
import {MAIN_PAGES} from '../../public/js/navigation/pages.js';

test(
  'help route and drawer destination work on direct navigation and reload',
  () => {
    assert.deepEqual(parseRoute('?view=help'), {page: 'help', selected: null});
    assert.equal(routeUrl('help'), '/?view=help');
    assert.ok(MAIN_PAGES.some(item => item.id === 'help' && item.action === 'goto-help' && item.url === '/?view=help'));
  }
);

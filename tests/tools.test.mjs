import test from 'node:test';
import assert from 'node:assert/strict';
import { newTool, groupByHolder, toolWarnings, describeChange, holderName } from '../www/js/tools.js';

const engineers = [{ id: 'e1', name: 'John' }, { id: 'e2', name: 'Ciara' }];

test('tools are grouped by who has them, HQ first, retired last', () => {
  const tools = [
    newTool({ name: 'Jetter B', holder: 'van:e2' }), newTool({ name: 'Camera', holder: 'warehouse' }),
    newTool({ name: 'Jetter A', holder: 'van:e1' }), newTool({ name: 'Old rods', status: 'retired', holder: 'van:e1' }),
  ];
  assert.deepEqual(groupByHolder(tools, engineers).map((g) => g.name), ['HQ / warehouse', 'John', 'Ciara', 'Retired']);
  assert.equal(holderName('van:gone', engineers), 'A former engineer');
});

test('tools needing attention, and history lines', () => {
  const t = [newTool({ name: 'A', serviceDue: '2026-12-10' }), newTool({ name: 'B', status: 'repair' }), newTool({ name: 'C', serviceDue: '2027-06-01' }), newTool({ name: 'D', status: 'retired', serviceDue: '2026-01-01' })];
  assert.deepEqual(toolWarnings(t, new Date('2026-12-01')).map((x) => x.name), ['A', 'B']);
  const v1 = newTool({ name: 'Jetter', holder: 'warehouse' });
  const v2 = { ...v1, holder: 'van:e1' };
  const v3 = { ...v2, status: 'repair', notes: 'hose leaking' };
  assert.equal(describeChange(null, v1, engineers), 'Added, with HQ / warehouse');
  assert.equal(describeChange(v1, v2, engineers), 'Moved to John');
  assert.equal(describeChange(v2, v3, engineers), 'Marked needs repair, note: hose leaking');
  assert.equal(describeChange(v3, { ...v3, lastJobRef: 'SD-1', lastUsedAt: 'x' }, engineers), 'Used on job SD-1');
});

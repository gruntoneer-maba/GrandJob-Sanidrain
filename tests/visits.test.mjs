import test from 'node:test';
import assert from 'node:assert/strict';
import { addInterval, dueState, dueText, afterVisit, reminderPlan, newContract, dueCount, sortByDue, reminderId } from '../www/js/contracts.js';
import { customerFromJob, matchCustomer, fillFromCustomer, searchCustomers, newCustomer, newSite } from '../www/js/customers.js';

test('repeat visit dates: weeks, days and months (month ends kept)', () => {
  assert.equal(addInterval('2026-12-01', 6, 'weeks'), '2027-01-12');
  assert.equal(addInterval('2026-12-30', 3, 'days'), '2027-01-02');
  assert.equal(addInterval('2026-01-31', 1, 'months'), '2026-02-28');
  assert.equal(addInterval('2026-11-15', 3, 'months'), '2027-02-15');
});

test('what is due, and moving on after a visit', () => {
  const now = new Date('2026-12-01T10:00:00');
  const c = newContract({ nextDue: '2026-11-28', every: 6, unit: 'weeks' });
  assert.equal(dueState(c, now), 'overdue');
  assert.equal(dueText(c, now), 'Overdue by 3 days');
  assert.equal(dueState({ ...c, nextDue: '2026-12-01' }, now), 'today');
  assert.equal(dueText({ ...c, nextDue: '2026-12-05' }, now), 'Due in 4 days');
  assert.equal(dueState({ ...c, nextDue: '2027-01-30' }, now), 'later');
  assert.equal(dueState({ ...c, status: 'paused' }, now), '');
  const next = afterVisit(c, '2026-12-01T11:30:00Z', 'job1');
  assert.equal(next.nextDue, '2027-01-12');
  assert.equal(next.visits, 1);
  assert.equal(next.lastJobId, 'job1');
  const list = [c, { ...c, id: 'x', nextDue: '2027-03-01' }, { ...c, id: 'y', engineerId: 'e2', nextDue: '2026-12-02' }];
  assert.equal(dueCount(list, now), 2);
  assert.equal(dueCount(list, now, 'e1'), 1, 'another engineer’s visit is not counted');
  assert.deepEqual(sortByDue(list).map((x) => x.nextDue), ['2026-11-28', '2026-12-02', '2027-03-01']);
});

test('reminders: 8 am on the due day, only this engineer’s, overdue ones flagged', () => {
  const now = new Date('2026-12-01T10:00:00');
  const plan = reminderPlan([
    newContract({ id: 'a', name: 'Bait check', customerName: 'Tesco', siteAddress: '1 Main St\nDublin', nextDue: '2026-12-10' }),
    newContract({ id: 'b', nextDue: '2026-11-20' }),
    newContract({ id: 'c', nextDue: '2026-12-10', engineerId: 'e2' }),
    newContract({ id: 'd', nextDue: '2027-09-10' }),
  ], { now, engineerId: 'e1' });
  assert.deepEqual(plan.map((p) => p.contractId), ['a', 'b']);
  assert.equal(plan[0].at.getHours(), 8);
  assert.equal(plan[0].body, 'Tesco, 1 Main St');
  assert.equal(plan[1].at, null, 'already overdue: no future alarm');
  assert.equal(reminderId('a'), reminderId('a'));
  assert.ok(reminderId('a') > 0 && reminderId('a') < 2 ** 31);
});

test('customers are saved from signed jobs and matched next time', () => {
  const job = { customerName: 'Mary Byrne', customerPhone: '+353 87 123 4567', customerEmail: '', siteAddress: '12 Oak Road\nDublin 15', siteContact: 'Tom', clientId: 'own' };
  const r1 = customerFromJob([], job);
  assert.ok(r1.created);
  assert.equal(r1.customer.sites.length, 1);
  const list = [r1.customer];
  // same customer, phone written differently, a second site
  const r2 = customerFromJob(list, { customerName: 'M Byrne', customerPhone: '087 123 4567', siteAddress: '4 Elm Court, Lucan' });
  assert.ok(!r2.created);
  assert.equal(r2.customer.id, r1.customer.id);
  assert.equal(r2.customer.sites.length, 2);
  assert.equal(r2.customer.name, 'Mary Byrne', 'saved details are not overwritten');
  // same site again: no duplicate
  assert.equal(customerFromJob([r2.customer], { customerName: 'Mary Byrne', siteAddress: '12 Oak Road, Dublin 15' }).customer.sites.length, 2);
  assert.equal(matchCustomer(list, { customerName: 'Someone else', siteAddress: '12 Oak Road' }), null);
  const fill = fillFromCustomer(r1.customer, r1.customer.sites[0]);
  assert.equal(fill.siteAddress, '12 Oak Road\nDublin 15');
  assert.equal(fill.siteContact, 'Tom');
  assert.equal(customerFromJob([], { customerName: '', siteAddress: '' }), null);
  const c2 = newCustomer({ name: 'Tesco Blanchardstown', sites: [newSite({ address: 'Blanchardstown Centre' })] });
  assert.deepEqual(searchCustomers([r1.customer, c2], 'blanch').map((c) => c.name), ['Tesco Blanchardstown']);
  assert.deepEqual(searchCustomers([r1.customer, c2], 'oak').map((c) => c.name), ['Mary Byrne']);
});

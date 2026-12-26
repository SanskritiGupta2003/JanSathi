const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

// Run with: node --test JanSathi.test.cjs
// Exercise the actual standalone script without opening browser storage.
const html = fs.readFileSync(path.join(__dirname, 'JanSathi.html'), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
const context = {
  document: {
    getElementById: () => ({}),
    querySelectorAll: () => []
  },
  indexedDB: { open: () => ({}) },
  crypto: webcrypto,
  setInterval: () => {},
  Blob,
  Date
};
vm.createContext(context);
vm.runInContext(script, context);
const app = vm.runInContext(
  '({dateAt, days, state, recordChecklist, plannerEntries, matchingTimeline, timelineEntries, matchingEvidence})',
  context
);

test('calendar differences include past and future dates', () => {
  assert.equal(app.days(app.dateAt(-2)), -2);
  assert.equal(app.days(app.dateAt()), 0);
  assert.equal(app.days(app.dateAt(3)), 3);
});

test('deadline status handles boundaries and resolved records', () => {
  assert.equal(app.state({ status: 'Pending', deadline: app.dateAt(-1) }), 'overdue');
  assert.equal(app.state({ status: 'Pending', deadline: app.dateAt(3) }), 'due');
  assert.equal(app.state({ status: 'Pending', deadline: app.dateAt(4) }), 'pending');
  assert.equal(app.state({ status: 'Resolved', deadline: app.dateAt(-1) }), 'resolved');
});

test('planner includes open actions within its horizon', () => {
  const records = [
    { id: 'a', title: 'Water', status: 'Pending', deadline: app.dateAt(-1), next: app.dateAt(2) },
    { id: 'b', title: 'Road', status: 'Resolved', deadline: app.dateAt(1) },
    { id: 'c', title: 'Light', status: 'Pending', deadline: app.dateAt(9) }
  ];
  const entries = app.plannerEntries(records);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].kind, 'Response deadline');
  assert.equal(entries[1].kind, 'Follow-up');
});

test('timeline filters include both date boundaries', () => {
  const events = [
    { name: 'Follow-up recorded', detail: 'Called office', date: app.dateAt(-2) },
    { name: 'Department response', detail: 'Office replied', date: app.dateAt(-1) },
    { name: 'Follow-up recorded', detail: 'Office called', date: app.dateAt() }
  ];
  const matches = app.matchingTimeline(events, 'follow', 'office', app.dateAt(-2), app.dateAt());
  assert.equal(matches.length, 2);
  const output = app.timelineEntries(events, 'all', 'new');
  assert.ok(output.indexOf('Office called') < output.indexOf('Called office'));
});

test('evidence search preserves original download indices', () => {
  const record = { files: [
    { name: 'receipt.pdf', type: 'Submission receipt' },
    { name: 'proof.jpg', type: 'Resolution proof' }
  ] };
  const matches = app.matchingEvidence(record, 'PROOF', 'Resolution proof');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].index, 1);
});

test('planner filters action types and excludes past dates when requested', () => {
  const records = [{
    id: 'a',
    title: 'Water',
    status: 'Pending',
    deadline: app.dateAt(-1),
    next: app.dateAt(2)
  }];
  const followups = app.plannerEntries(records, 14, {
    kind: 'Follow-up',
    includePast: false
  });
  assert.equal(followups.length, 1);
  assert.equal(followups[0].kind, 'Follow-up');
  assert.equal(app.plannerEntries(records, 7, { includePast: false }).length, 1);
});

test('planner horizon expands without including resolved records', () => {
  const records = [
    { id: 'a', title: 'Light', status: 'Pending', deadline: app.dateAt(12) },
    { id: 'b', title: 'Road', status: 'Resolved', deadline: app.dateAt(10) }
  ];
  assert.equal(app.plannerEntries(records, 7).length, 0);
  assert.equal(app.plannerEntries(records, 14).length, 1);
  assert.equal(app.plannerEntries(records, 30)[0].id, 'a');
});

test('checklist distinguishes scheduled follow-ups and missing receipts', () => {
  const record = {
    ref: 'GRV-1', deadline: app.dateAt(4), next: app.dateAt(2),
    status: 'Pending', files: [], events: []
  };
  const items = app.recordChecklist(record);
  assert.equal(items.length, 4);
  assert.equal(items.filter(item => item.done).length, 3);
  assert.equal(items.find(item => item.target === 'evidencevault').done, false);
});

test('resolved records require a separate resolution proof checklist item', () => {
  const record = {
    ref: 'GRV-2', deadline: app.dateAt(-1), status: 'Resolved',
    files: [{ type: 'Resolution proof' }],
    events: [{ name: 'Follow-up recorded' }]
  };
  const items = app.recordChecklist(record);
  assert.equal(items.length, 5);
  assert.equal(items[4].done, true);
  assert.equal(items[3].done, true);
});

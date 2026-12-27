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
  TextEncoder,
  Blob,
  btoa,
  atob,
  Date
};
vm.createContext(context);
vm.runInContext(script, context);
const app = vm.runInContext(
  '({relatedRecords, linkComplaints, unlinkComplaints, normalizeSavedView, addSavedView, planBulkFollowup, applyBulkFollowup, calendarDate, calendarEscape, calendarFold, calendarActions, calendarFile, dateAt, days, state, calendarDistance, analyticsSummary, analyticsReport, analyticsCSV, parseCSV, prepareCSVImport, importDate, resolveAppearance, departmentGroup, departmentStats, departmentMembers, dashboardData, dashboardSubset, reportEvidence, reportCSV, reportCSVCell, reportDocument, parseLocation, hasCoordinates, distanceMeters, nearbyMatches, areaStatistics, mapPoints, notificationCandidates, notificationDistance, encodeBackup, decodeBackup, mergeBackup, backupDate, recordChecklist, plannerEntries, matchingTimeline, timelineEntries, matchingEvidence})',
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

test('backup round trip preserves attachment contents and history', async () => {
  const original = {
    id: 'old', title: 'Water', ref: 'GRV-1', department: 'Water Board',
    submitted: app.dateAt(-4), deadline: app.dateAt(2), status: 'Pending',
    portal: 'https://pgportal.gov.in/', events: [
      { date: app.dateAt(-4), name: 'Submission recorded', detail: 'GRV-1' }
    ],
    files: [{
      name: 'receipt.txt', type: 'Submission receipt',
      blob: new Blob(['Mock receipt'], { type: 'text/plain' }), attachedAt: app.dateAt(-4)
    }]
  };
  const backup = await app.encodeBackup([original], []);
  const restored = app.decodeBackup(backup).records[0];
  assert.equal(restored.ref, original.ref);
  assert.notEqual(restored.id, original.id);
  assert.equal(restored.events[0].name, 'Submission recorded');
  assert.equal(await restored.files[0].blob.text(), 'Mock receipt');
  assert.equal(restored.files[0].attachedAt, original.files[0].attachedAt);
});

test('merge skips duplicate references without mutating existing records', () => {
  const existing = [{ ref: 'GRV-1', department: 'Water Board' }];
  const incoming = [
    { ref: 'grv-1', department: ' water board ' },
    { ref: 'GRV-2', department: 'Water Board' },
    { ref: 'GRV-2', department: 'Water Board' }
  ];
  const result = app.mergeBackup(existing, incoming);
  assert.equal(result.added, 1);
  assert.equal(result.skipped, 2);
  assert.equal(existing.length, 1);
  assert.equal(result.records.length, 2);
});

test('backup rejects unsupported formats and invalid calendar dates', () => {
  assert.throws(() => app.decodeBackup({ format: 'other' }));
  assert.throws(() => app.backupDate('2026-02-30'));
  assert.equal(app.backupDate('', true), '');
});

test('backup rejects unsupported attachment types', () => {
  const data = {
    format: 'jansathi-workspace', version: 1, reminders: [],
    records: [{
      title: 'Road', ref: 'GRV-3', department: 'Works',
      submitted: app.dateAt(-1), deadline: app.dateAt(2),
      events: [], files: [{ name: 'file', type: 'Unknown', mime: 'text/plain', data: '' }]
    }]
  };
  assert.throws(() => app.decodeBackup(data));
});

test('analytics filters submission dates inclusively and counts current status', () => {
  const records = [
    { submitted: app.dateAt(-5), deadline: app.dateAt(-1), status: 'Pending', category: 'Water', events: [] },
    { submitted: app.dateAt(-2), deadline: app.dateAt(2), status: 'Pending', category: 'Road', events: [] },
    { submitted: app.dateAt(), deadline: app.dateAt(5), status: 'Pending', category: 'Water', events: [] }
  ];
  const summary = app.analyticsSummary(records, app.dateAt(-5), app.dateAt(-2));
  assert.equal(summary.total, 2);
  assert.equal(summary.statuses.overdue, 1);
  assert.equal(summary.statuses.due, 1);
  assert.equal(summary.categories.length, 2);
});

test('analytics averages only valid recorded resolution durations', () => {
  const records = [
    { submitted: app.dateAt(-10), deadline: app.dateAt(-4), resolvedDate: app.dateAt(-5), status: 'Resolved', events: [] },
    { submitted: app.dateAt(-8), deadline: app.dateAt(-2), status: 'Resolved', events: [] },
    { submitted: app.dateAt(-4), deadline: app.dateAt(1), status: 'Pending', events: [] }
  ];
  const summary = app.analyticsSummary(records);
  assert.equal(summary.averageDays, 5);
  assert.equal(summary.durationSample, 1);
  assert.equal(summary.resolutionRate, 67);
  assert.ok(app.analyticsReport(summary, { from: '', to: '' }).includes('Average resolution: 5 days'));
});

test('analytics handles empty data and rejects inverted date ranges', () => {
  const empty = app.analyticsSummary([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.averageDays, null);
  assert.equal(empty.resolutionRate, 0);
  assert.throws(() => app.analyticsSummary([], app.dateAt(), app.dateAt(-1)));
});

test('analytics uses recorded resolution events when a date is absent', () => {
  const summary = app.analyticsSummary([{
    submitted: app.dateAt(-6), deadline: app.dateAt(-2), status: 'Resolved',
    events: [{ name: 'Resolved', date: app.dateAt(-3) }]
  }]);
  assert.equal(summary.averageDays, 3);
  assert.equal(summary.categories[0].name, 'Uncategorized');
});

test('department performance tracks resolution and overdue records separately', () => {
  const summary = app.analyticsSummary([
    { department: 'Water', submitted: app.dateAt(-10), resolvedDate: app.dateAt(-6), status: 'Resolved', events: [] },
    { department: 'Water', submitted: app.dateAt(-8), deadline: app.dateAt(-1), status: 'Pending', events: [] },
    { department: 'Roads', submitted: app.dateAt(-2), deadline: app.dateAt(5), status: 'Pending', events: [] }
  ]);
  const water = summary.departments.find(row => row.name === 'Water');
  assert.equal(water.count, 2);
  assert.equal(water.rate, 50);
  assert.equal(water.overdue, 1);
  assert.equal(water.averageDays, 4);
  assert.equal(water.durationSample, 1);
  assert.ok(app.analyticsReport(summary, {}).includes('Department performance'));
});

test('monthly performance follows submission cohorts and respects filters', () => {
  const records = [
    { submitted: '2026-01-01', resolvedDate: '2026-01-04', status: 'Resolved', events: [] },
    { submitted: '2026-02-01', deadline: '2026-03-01', status: 'Pending', events: [] },
    { submitted: '2026-02-02', resolvedDate: '2026-02-04', status: 'Resolved', events: [] }
  ];
  const summary = app.analyticsSummary(records, '2026-02-01', '2026-02-28');
  assert.equal(summary.monthlyPerformance.length, 1);
  assert.equal(summary.monthlyPerformance[0].name, '2026-02');
  assert.equal(summary.monthlyPerformance[0].rate, 50);
  assert.equal(summary.monthlyPerformance[0].averageDays, 2);
  assert.equal(summary.departments[0].name, 'Unassigned');
});

test('CSV exports quoted department names and missing duration values', () => {
  const summary = app.analyticsSummary([
    { department: 'Water, "North"', submitted: app.dateAt(), deadline: app.dateAt(5), status: 'Pending', events: [] }
  ]);
  const csv = app.analyticsCSV(summary);
  assert.ok(csv.includes('"Water, ""North"""'));
  assert.ok(csv.includes('"Duration sample"'));
  assert.ok(csv.includes('"0","","0"'));
});

test('notification candidates include deadline and follow-up phases but exclude closed records', () => {
  const today = '2026-12-27';
  const rows = app.notificationCandidates([
    { id: 'a', title: 'Water', status: 'Pending', deadline: '2026-12-26', next: '2026-12-27' },
    { id: 'b', title: 'Road', status: 'Pending', deadline: '2026-12-30', next: '2026-12-31' },
    { id: 'c', title: 'Light', status: 'Resolved', deadline: '2026-12-26' }
  ], today);
  assert.equal(rows.length, 3);
  assert.ok(rows[0].title.includes('overdue'));
  assert.ok(rows[1].title.includes('today'));
  assert.ok(rows[2].title.includes('approaching'));
  assert.notEqual(rows[0].key, rows[1].key);
});

test('notification keys are stable per date and change on a new day', () => {
  const records = [{ id: 'a', title: 'Water', status: 'Pending', deadline: '2026-12-27' }];
  const first = app.notificationCandidates(records, '2026-12-27')[0];
  assert.equal(first.key, app.notificationCandidates(records, '2026-12-27')[0].key);
  assert.notEqual(first.key, app.notificationCandidates(records, '2026-12-28')[0].key);
  assert.equal(app.notificationDistance('invalid', '2026-12-27'), null);
});

test('PWA manifest declares standalone launch and both icon sizes', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'jansathi.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './JanSathi.html');
  for (const icon of manifest.icons) {
    const png = fs.readFileSync(path.join(__dirname, icon.src));
    assert.equal(png.readUInt32BE(16), Number(icon.sizes.split('x')[0]));
    assert.equal(png.readUInt32BE(20), Number(icon.sizes.split('x')[1]));
  }
});

test('PWA shell matches only application resources within its scope', () => {
  const handlers = {};
  const worker = fs.readFileSync(path.join(__dirname, 'jansathi-sw.js'), 'utf8');
  const scope = 'https://example.test/app/';
  const sandbox = { URL, self: { registration: { scope }, addEventListener: (name, fn) => handlers[name] = fn } };
  vm.createContext(sandbox);
  vm.runInContext(worker, sandbox);
  const match = vm.runInContext('shellPath', sandbox);
  assert.equal(match(scope + 'JanSathi.html?grievance=123', scope), scope + 'JanSathi.html');
  assert.equal(match(scope, scope), scope + 'JanSathi.html');
  assert.equal(match('https://other.test/JanSathi.html', scope), null);
  assert.equal(match(scope + 'unrelated', scope), null);
  assert.ok(handlers.install && handlers.activate && handlers.fetch && handlers.periodicsync);
});

test('location accepts optional areas and validates coordinate pairs', () => {
  assert.equal(app.parseLocation({}), null);
  assert.equal(app.parseLocation({ area: ' North ' }).area, 'North');
  assert.equal(app.parseLocation({ lat: '23.2', lon: '77.4' }).lat, 23.2);
  assert.throws(() => app.parseLocation({ lat: '91', lon: '1' }));
  assert.throws(() => app.parseLocation({ lat: '23' }));
});

test('nearby matches use geographic distance and exclude resolved or self records', () => {
  const point = { lat: 23.26, lon: 77.41 };
  const records = [
    { id: 'a', category: 'Water', status: 'Pending', location: point },
    { id: 'b', category: 'Water', status: 'Pending', location: { lat: 23.261, lon: 77.41 } },
    { id: 'c', status: 'Resolved', location: point },
    { id: 'd', status: 'Pending', location: { lat: 24, lon: 77.41 } }
  ];
  const matches = app.nearbyMatches(records, point, 'Water', 'a');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].record.id, 'b');
  assert.ok(matches[0].distance > 100 && matches[0].distance < 120);
  assert.equal(matches[0].sameCategory, true);
});

test('area statistics group case-insensitively and map omits unlocated records', () => {
  const records = [
    { id: 'a', location: { area: 'North', lat: 23, lon: 77 }, status: 'Resolved' },
    { id: 'b', location: { area: 'north' }, status: 'Pending', deadline: app.dateAt(-1) },
    { id: 'c', status: 'Pending', deadline: app.dateAt(5) }
  ];
  const north = app.areaStatistics(records).find(row => row.area === 'North');
  assert.equal(north.total, 2);
  assert.equal(north.resolved, 1);
  assert.equal(north.overdue, 1);
  assert.equal(app.mapPoints(records).length, 1);
});

test('report evidence index includes metadata and handles empty attachments', () => {
  const rows = app.reportEvidence([{ ref: 'R1', title: 'Water', files: [
    { name: 'receipt.txt', type: 'Submission receipt', attachedAt: '2026-12-01', blob: new Blob(['abc']) }
  ] }, { ref: 'R2', files: [] }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].bytes, 3);
  assert.equal(rows[0].number, 1);
});
test('report CSV escapes quotes and prefixes formula-like values', () => {
  assert.equal(app.reportCSVCell('=1+1'), '"' + String.fromCharCode(39) + '=1+1"');
  assert.equal(app.reportCSVCell('a,"b"'), '"a,""b""' + '"');
  const csv = app.reportCSV([{ ref: 'R1', title: 'Water', files: [
    { name: 'note.txt', type: 'Resolution proof', blob: new Blob(['x']) }
  ] }], 'evidence');
  assert.ok(csv.includes('"note.txt"'));
  assert.ok(csv.includes('\r\n'));
});
test('printable report escapes complaint text and keeps attachments indexed per record', () => {
  const report = app.reportDocument([
    { title: '<Water>', ref: 'R1', department: 'Water', submitted: app.dateAt(-2),
      deadline: app.dateAt(), status: 'Pending', events: [], files: [{ name: 'one.txt', type: 'Receipt', blob: new Blob(['x']) }] },
    { title: '<Water>', ref: 'R1', department: 'Other', submitted: app.dateAt(-2),
      deadline: app.dateAt(), status: 'Pending', events: [], files: [] }
  ]);
  assert.ok(report.includes('&lt;Water&gt;'));
  assert.ok(report.includes('Evidence attachment index'));
  assert.equal((report.match(/one.txt/g) || []).length, 1);
});

test('dashboard metrics distinguish pending from overdue and calculate resolution share', () => {
  const records = [
    { submitted: '2026-01-01', deadline: app.dateAt(-2), status: 'Pending' },
    { submitted: '2026-01-02', deadline: app.dateAt(2), status: 'Pending' },
    { submitted: '2026-02-01', deadline: app.dateAt(5), status: 'Resolved' }
  ];
  const data = app.dashboardData(records);
  assert.equal(data.counts.total, 3);
  assert.equal(data.counts.pending, 2);
  assert.equal(data.counts.overdue, 1);
  assert.equal(data.rate, 33);
  assert.equal(data.buckets.due, 1);
  assert.equal(data.months.length, 2);
  assert.equal(app.dashboardSubset(records, {}, { kind: 'month', value: '2026-01' }).length, 2);
  assert.equal(app.dashboardSubset(records, {}, { kind: 'overdue' }).length, 1);
});
test('dashboard respects inclusive date filters and empty periods', () => {
  const records = [{ submitted: '2026-01-01', deadline: app.dateAt(5), status: 'Pending' }];
  assert.equal(app.dashboardData(records, { from: '2026-01-01', to: '2026-01-01' }).counts.total, 1);
  assert.equal(app.dashboardData(records, { from: '2026-02-01' }).rate, 0);
  assert.throws(() => app.dashboardData(records, { from: '2026-02-01', to: '2026-01-01' }));
});

test('department grouping recognizes sectors and supports explicit overrides', () => {
  assert.equal(app.departmentGroup({ department: 'District Education Office' }), 'Education');
  assert.equal(app.departmentGroup({ department: 'Municipal Electricity' }), 'Electricity');
  assert.equal(app.departmentGroup({ department: 'Water Board' }), 'Water');
  assert.equal(app.departmentGroup({ department: 'Public Works', title: 'Road pothole' }), 'Roads');
  assert.equal(app.departmentGroup({ department: 'Public Works', title: 'Building repair' }), 'Other');
  assert.equal(app.departmentGroup({ department: 'Water Board', sector: 'Roads' }), 'Roads');
  assert.equal(app.departmentGroup({ department: 'शिक्षा विभाग' }), 'Education');
});
test('department statistics include zero groups and calculate resolution rates', () => {
  const records = [
    { department: 'Water Board', submitted: '2026-01-01', status: 'Resolved' },
    { department: 'Water Board', submitted: '2026-01-02', status: 'Pending', deadline: app.dateAt(-1) },
    { department: 'Roads', submitted: '2026-02-01', status: 'Pending', deadline: app.dateAt(5) }
  ];
  const stats = app.departmentStats(records, { from: '2026-01-01', to: '2026-01-31' });
  const water = stats.find(row => row.name === 'Water');
  assert.equal(water.total, 2);
  assert.equal(water.rate, 50);
  assert.equal(water.overdue, 1);
  assert.equal(stats.find(row => row.name === 'Education').total, 0);
  assert.equal(app.departmentMembers(records, 'Water', { to: '2026-01-01' }).length, 1);
  assert.throws(() => app.departmentStats(records, { from: '2026-02-01', to: '2026-01-01' }));
});

test('appearance respects explicit choices and system preference', () => {
  assert.equal(app.resolveAppearance('system', true), 'dark');
  assert.equal(app.resolveAppearance('system', false), 'light');
  assert.equal(app.resolveAppearance('contrast', false), 'contrast');
  assert.equal(app.resolveAppearance('light', true), 'light');
  assert.equal(app.resolveAppearance('invalid', true), 'dark');
});

test('CSV parser handles quoted commas, line breaks, BOM and escaped quotes', () => {
  const rows = app.parseCSV('\uFEFFtitle,description\r\n"Water, supply","Line 1\nLine ""2"""\r\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], 'Water, supply');
  assert.equal(rows[1][1], 'Line 1\nLine "2"');
  assert.throws(() => app.parseCSV('a,b\n"unfinished'));
  assert.throws(() => app.parseCSV('a,b\n"closed"x,2'));
});
test('CSV preview identifies duplicates and invalid dates without changing existing data', () => {
  const existing = [{ ref: 'R1', department: 'Water' }];
  const csv = 'title,reference,department,submitted,deadline\n' +
    'Existing,R1,Water,2026-01-01,2026-01-03\n' +
    'New,R2,Water,2026-01-01,2026-01-03\n' +
    'Duplicate,r2,water,2026-01-01,2026-01-03\n' +
    'Invalid,R3,Water,2026-02-30,2026-03-04';
  const rows = app.prepareCSVImport(csv, existing, '2026-12-27');
  assert.equal(rows[0].state, 'duplicate');
  assert.equal(rows[1].state, 'ready');
  assert.equal(rows[2].state, 'duplicate');
  assert.equal(rows[3].state, 'invalid');
  assert.equal(existing.length, 1);
});
test('CSV preview rejects missing headers and backwards deadlines', () => {
  assert.throws(() => app.prepareCSVImport('title,reference\nTest,R1', []));
  const rows = app.prepareCSVImport('title,reference,department,submitted,deadline\n' +
    'Test,R1,Water,2026-02-01,2026-01-01', [], '2026-12-27');
  assert.equal(rows[0].state, 'invalid');
});


test('calendar export filters open actions and includes all-day end dates', () => {
  const rows = app.calendarActions([
    { id: '1', title: 'Water, supply', ref: 'R1', status: 'Pending', deadline: '2026-12-31', next: '2026-12-30' },
    { id: '2', status: 'Resolved', deadline: '2026-12-30' }
  ], '2026-12-31', '2026-12-31');
  assert.equal(rows.length, 1);
  const file = app.calendarFile(rows, new Date('2026-12-01T00:00:00Z'));
  assert.ok(file.includes('DTEND;VALUE=DATE:20270101'));
  assert.ok(file.includes('Water\\, supply'));
  assert.ok(file.includes('DTSTAMP:20261201T000000Z'));
  assert.throws(() => app.calendarActions([], '2026-12-31', '2026-12-01'));
});
test('calendar lines fold by UTF-8 bytes and escape multiline text', () => {
  const folded = app.calendarFold('SUMMARY:' + 'ह'.repeat(60));
  for (const line of folded.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(app.calendarEscape('a;b,c\nx'), 'a\\;b\\,c\\nx');
});


test('bulk follow-up planning skips closed and unchanged records', () => {
  const items = [
    { id: 'a', status: 'Pending', events: [], next: '2026-12-28' },
    { id: 'b', status: 'Resolved', events: [] },
    { id: 'c', status: 'Pending', events: [], next: '2026-12-30' }
  ];
  const plan = app.planBulkFollowup(items, ['a', 'b', 'c'], '2026-12-30', '2026-12-27');
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.skipped.length, 2);
  const result = app.applyBulkFollowup(items, plan, '2026-12-27');
  assert.equal(result[0].next, '2026-12-30');
  assert.equal(result[0].events.length, 1);
  assert.equal(items[0].next, '2026-12-28');
  assert.throws(() => app.planBulkFollowup(items, ['a'], '2026-12-26', '2026-12-27'));
});
test('bulk application preserves records changed after preview', () => {
  const items = [{ id: 'a', status: 'Pending', events: [], next: '' }];
  const plan = app.planBulkFollowup(items, ['a'], '2026-12-30', '2026-12-27');
  const changed = [{ ...items[0], next: '2026-12-29' }];
  assert.equal(app.applyBulkFollowup(changed, plan)[0].next, '2026-12-29');
});


test('saved views normalize names and reject duplicates or invalid filters', () => {
  const input = { name: ' Water ', query: ' leak ', status: 'overdue', sort: 'deadline' };
  const views = app.addSavedView([], input);
  assert.equal(views[0].name, 'Water');
  assert.equal(views[0].query, 'leak');
  assert.throws(() => app.addSavedView(views, { ...input, name: 'water' }));
  assert.throws(() => app.normalizeSavedView({ ...input, status: 'unknown' }));
});
test('saved views enforce the view count limit without mutating the input', () => {
  const views = Array.from({ length: 12 }, (_, i) => ({ name: 'View ' + i }));
  assert.throws(() => app.addSavedView(views, { name: 'Extra', status: 'all', sort: 'recent' }));
  assert.equal(views.length, 12);
});

test('related complaints link symmetrically with independent timelines', () => {
  const records = [{ id: 'a', ref: 'A', events: [] }, { id: 'b', ref: 'B', events: [] }];
  const linked = app.linkComplaints(records, 'a', 'b', 'Same outage', '2026-12-27');
  assert.equal(app.relatedRecords(linked, 'a')[0].id, 'b');
  assert.equal(app.relatedRecords(linked, 'b')[0].id, 'a');
  assert.equal(linked[0].events[0].name, 'Related complaint linked');
  assert.equal(records[0].events.length, 0);
  assert.throws(() => app.linkComplaints(linked, 'a', 'b', 'Again'));
  const unlinked = app.unlinkComplaints(linked, 'a', 'b', '2026-12-27');
  assert.equal(app.relatedRecords(unlinked, 'a').length, 0);
  assert.equal(unlinked[1].events.length, 2);
});
test('backup restore remaps related IDs and merge connects to existing duplicates', async () => {
  const records = ['a', 'b'].map(id => ({
    id, title: id, ref: id, department: 'Water', submitted: app.dateAt(-2),
    deadline: app.dateAt(2), status: 'Pending', events: [], files: [],
    relatedIds: [id === 'a' ? 'b' : 'a']
  }));
  const decoded = app.decodeBackup(await app.encodeBackup(records, []));
  assert.equal(decoded.records[0].relatedIds[0], decoded.records[1].id);
  const existing = [{ ...records[1], id: 'existing-b', relatedIds: [] }];
  const merged = app.mergeBackup(existing, decoded.records);
  assert.equal(merged.added, 1);
  assert.equal(app.relatedRecords(merged.records, merged.records[0].id)[0].id, 'existing-b');
});

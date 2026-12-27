const SHELL_PREFIX = 'jansathi-shell-';
const SHELL_CACHE = SHELL_PREFIX + 'e70cd00a9fbe';
// The build creates a new cache version whenever the application shell changes.
const SHELL_FILES = ['./JanSathi.html', './jansathi.webmanifest', './jansathi-192.png', './jansathi-512.png'];
function shellPath(url, scope) {
  const target = new URL(url);
  const base = new URL(scope);
  if (target.origin !== base.origin) return null;
  const paths = SHELL_FILES.map(file => new URL(file, base).pathname);
  if (target.pathname === base.pathname || target.pathname === new URL('./index.html', base).pathname) {
    return new URL('./JanSathi.html', base).href;
  }
  const index = paths.indexOf(target.pathname);
  return index < 0 ? null : new URL(SHELL_FILES[index], base).href;
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_FILES.map(file => new Request(new URL(file, self.registration.scope), { cache: 'reload' })));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(SHELL_PREFIX) && key !== SHELL_CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'jansathi-activate-update') event.waitUntil(self.skipWaiting());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const path = shellPath(event.request.url, self.registration.scope);
  if (!path) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    return await cache.match(path) || fetch(event.request);
  })());
});

// Shared by the page and service worker. Dates are local calendar dates.
function notificationDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')].join('-');
}
function notificationDistance(date, today) {
  const difference = Date.parse(date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z');
  return Number.isFinite(difference) ? Math.round(difference / 86400000) : null;
}
function notificationCandidates(items, today = notificationDay()) {
  const result = [];
  for (const record of items) {
    if (record.status === 'Resolved') continue;
    for (const [kind, date] of [['deadline', record.deadline], ['followup', record.next]]) {
      if (!date) continue;
      const remaining = notificationDistance(date, today);
      if (remaining === null || remaining > 3) continue;
      const phase = remaining < 0 ? 'overdue' : remaining === 0 ? 'today' : 'upcoming';
      const message = kind === 'followup'
        ? (remaining < 0 ? 'Follow-up is overdue' : remaining === 0 ? 'Follow-up is due today' : 'Follow-up is approaching')
        : (remaining < 0 ? 'Response deadline is overdue' : remaining === 0 ? 'Response due today' : 'Response deadline is approaching');
      result.push({ key: [record.id, kind, date, phase, today].join('|'),
        id: record.id, title: message, body: record.title + ' · ' + date });
    }
  }
  return result;
}

// Browser-managed periodic sync is opportunistic. A server push service is not used.
function openWorkspace() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('JanSathiWorkspace', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function readWorkspace(database, key) {
  return new Promise((resolve, reject) => {
    const request = database.transaction('workspace').objectStore('workspace').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function writeWorkspace(database, key, value) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('workspace', 'readwrite');
    transaction.objectStore('workspace').put(value, key);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}
async function deliverReminders() {
  const database = await openWorkspace();
  try {
    const settings = await readWorkspace(database, 'notificationSettings');
    if (!settings || !settings.enabled) return;
    const workspace = await readWorkspace(database, 'data');
    if (!workspace) return;
    const delivered = new Set(await readWorkspace(database, 'notificationDelivery') || []);
    for (const item of notificationCandidates(workspace.records || [])) {
      if (delivered.has(item.key)) continue;
      try {
        await self.registration.showNotification(item.title, {
          body: item.body, tag: item.key, data: { recordId: item.id }
        });
        delivered.add(item.key);
      } catch (error) {
        // Permission may have been revoked since the previous check.
      }
    }
    await writeWorkspace(database, 'notificationDelivery', [...delivered].slice(-500));
  } finally {
    database.close();
  }
}
let deliveryQueue = Promise.resolve();
function scheduleDelivery() {
  deliveryQueue = deliveryQueue.catch(() => {}).then(deliverReminders);
  return deliveryQueue;
}


self.addEventListener('message', event => {
  if (event.data && event.data.type === 'jansathi-check') event.waitUntil(scheduleDelivery());
});
self.addEventListener('periodicsync', event => {
  if (event.tag === 'jansathi-reminders') event.waitUntil(scheduleDelivery());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.recordId;
  event.waitUntil((async () => {
    const database = await openWorkspace();
    const settings = await readWorkspace(database, 'notificationSettings');
    database.close();
    const fallback = new URL('JanSathi.html', self.registration.scope);
    const candidate = new URL(settings && settings.appUrl || fallback.href, fallback);
    const url = candidate.origin === fallback.origin ? candidate : fallback;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === url.origin &&
      new URL(client.url).pathname === url.pathname);
    if (existing) {
      existing.postMessage({ type: 'jansathi-open', id });
      return existing.focus();
    }
    if (id) url.searchParams.set('grievance', id);
    return self.clients.openWindow(url.href);
  })());
});

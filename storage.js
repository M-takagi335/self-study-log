function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('self-study-log', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('works', { keyPath: 'id' });
      db.createObjectStore('state');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

let database;
export async function transact(names, mode, use) {
  database ??= openDatabase().catch(error => {
    database = undefined;
    throw error;
  });
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(names, mode);
    let result;
    const fail = error => {
      reject(error);
      transaction.abort();
    };
    const read = (request, next) => {
      request.onsuccess = () => {
        try { next(request.result); } catch (error) { fail(error); }
      };
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error || new Error('保存が中断されました。'));
    try {
      use(name => transaction.objectStore(name), read, value => { result = value; });
    } catch (error) {
      fail(error);
    }
  });
}

// Store JPEG bytes instead of file-backed Blobs, whose IndexedDB handling varies by Safari version.
function restorePhotos(record) {
  if (!record) return record;
  const restored = { ...record };
  for (const key of ['startPhoto', 'endPhoto']) {
    if (restored[key] instanceof ArrayBuffer) restored[key] = new Blob([restored[key]], { type: 'image/jpeg' });
  }
  return restored;
}

export async function get(store, key) {
  const value = await transact([store], 'readonly', (table, read, done) => {
    read(table(store).get(key), done);
  });
  return store === 'works' || (store === 'state' && key === 'session') ? restorePhotos(value) : value;
}
export const put = (store, value, key) => transact([store], 'readwrite', table => {
  if (key === undefined) table(store).put(value);
  else table(store).put(value, key);
});
export async function allWorks() {
  const records = await transact(['works'], 'readonly', (table, read, done) => {
    read(table('works').getAll(), done);
  });
  return records.map(restorePhotos);
}
export const remove = (store, key) => transact([store], 'readwrite', table => {
  table(store).delete(key);
});

function ensureSession(current, expected) {
  if (current?.id !== expected?.id) throw new Error('記録の状態が変更されました。ホームで確認してください。');
}
export async function startSession(session) {
  const startPhoto = await session.startPhoto.arrayBuffer();
  return transact(['state'], 'readwrite', (table, read) => {
    const state = table('state');
    read(state.get('session'), current => {
      ensureSession(current, undefined);
      state.add({ ...session, startPhoto }, 'session');
    });
  });
}
export function cancelSession(session) {
  return transact(['state'], 'readwrite', (table, read) => {
    const state = table('state');
    read(state.get('session'), current => {
      ensureSession(current, session);
      state.delete('session');
    });
  });
}
export async function finishSession(work, settings) {
  const [startPhoto, endPhoto] = await Promise.all([work.startPhoto.arrayBuffer(), work.endPhoto.arrayBuffer()]);
  return transact(['state', 'works'], 'readwrite', (table, read) => {
    const state = table('state');
    read(state.get('session'), current => {
      ensureSession(current, work);
      table('works').add({ ...work, startPhoto, endPhoto });
      state.put(settings, 'settings');
      state.delete('session');
    });
  });
}
export function updateWork(id, changes, preferences) {
  return transact(['state', 'works'], 'readwrite', (table, read) => {
    const works = table('works');
    read(works.get(id), current => {
      if (!current) throw new Error('作品が削除されました。コレクションを確認してください。');
      works.put({ ...current, ...changes });
      const state = table('state');
      read(state.get('settings'), settings => state.put({ ...settings, ...preferences }, 'settings'));
    });
  });
}

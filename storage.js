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

export const get = (store, key) => transact([store], 'readonly', (table, read, done) => {
  read(table(store).get(key), done);
});
export const put = (store, value, key) => transact([store], 'readwrite', table => {
  if (key === undefined) table(store).put(value);
  else table(store).put(value, key);
});
export const allWorks = () => transact(['works'], 'readonly', (table, read, done) => {
  read(table('works').getAll(), done);
});
export const remove = (store, key) => transact([store], 'readwrite', table => {
  table(store).delete(key);
});

function ensureSession(current, expected) {
  if (current?.id !== expected?.id) throw new Error('自習の状態が変更されました。ホームで確認してください。');
}
export function startSession(session) {
  return transact(['state'], 'readwrite', (table, read) => {
    const state = table('state');
    read(state.get('session'), current => {
      ensureSession(current, undefined);
      state.add(session, 'session');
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
export function finishSession(work, settings) {
  return transact(['state', 'works'], 'readwrite', (table, read) => {
    const state = table('state');
    read(state.get('session'), current => {
      ensureSession(current, work);
      table('works').add(work);
      state.put(settings, 'settings');
      state.delete('session');
    });
  });
}
export function updateWork(work, settings) {
  return transact(['state', 'works'], 'readwrite', (table, read) => {
    const works = table('works');
    read(works.get(work.id), current => {
      if (!current) throw new Error('作品が削除されました。コレクションを確認してください。');
      works.put(work);
      table('state').put(settings, 'settings');
    });
  });
}

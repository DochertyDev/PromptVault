import { useState, useEffect, useRef } from 'react';

const DB_NAME = 'PromptVaultDB';
const STORE_NAME = 'promptvault_store';
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
  });
}

async function readDatabase<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(key);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || request.error);
      transaction.onerror = () => reject(transaction.error || request.error);
    });
  } finally {
    db.close();
  }
}

// Compare the exact stored snapshots, not the in-memory defaults (sample prompts
// have per-tab timestamps). A failed primary write also changes the backup token.
type Snapshot = {
  primary: string | undefined;
  available: boolean;
  backup: string | null | undefined;
};
type Problem = 'conflict' | 'error' | null;

function readBackup(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

async function snapshot(key: string): Promise<Snapshot> {
  try {
    const primary = JSON.stringify(await readDatabase(key));
    return { primary, available: true, backup: readBackup(key) };
  } catch {
    return { primary: undefined, available: false, backup: readBackup(key) };
  }
}

function restore<T>(source: Snapshot, initial: T): T {
  const { primary, backup } = source;
  if (backup) {
    try {
      const parsed = JSON.parse(backup);
      // A pending backup belongs only to the primary it was based on.
      if (parsed?.pending === true) {
        if (primary === undefined || parsed.base === primary) return parsed.value;
      } else if (primary === undefined) return parsed;
    } catch {
      console.warn('Unable to parse vault backup');
    }
  }
  return primary === undefined ? initial : JSON.parse(primary);
}

// Web Locks cover both stores, including the gap after a transaction aborts.
// Without them we can still compare and put inside IndexedDB, but cannot
// safely perform a separate localStorage write.
async function withLock<T>(key: string, run: (locked: boolean) => Promise<T>): Promise<T> {
  const locks = window.navigator?.locks;
  return locks ? locks.request('PromptVault:' + key, () => run(true)) : run(false);
}

async function compareAndPut<T>(key: string, expected: Snapshot, value: T) {
  const db = await openDatabase();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);
      let matched = false;
      request.onsuccess = () => {
        try {
          if (!expected.available || JSON.stringify(request.result) !== expected.primary ||
              readBackup(key) !== expected.backup) return;
          store.put(value, key);
          matched = true;
        } catch {
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(matched);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function commit<T>(key: string, expected: Snapshot, value: T) {
  return withLock(key, async locked => {
    const primary = JSON.stringify(value);
    try {
      if (!await compareAndPut(key, expected, value)) return null;
    } catch (error) {
      if (!locked || expected.backup === undefined) throw error;
      const latest = await snapshot(key);
      if (latest.available !== expected.available || latest.primary !== expected.primary ||
          latest.backup !== expected.backup) return null;
      const previous = !latest.available && latest.backup && JSON.parse(latest.backup);
      const base = latest.available ? latest.primary :
        previous?.pending ? previous.base : latest.backup ?? undefined;
      const backup = JSON.stringify({ pending: true, base, value });
      window.localStorage.setItem(key, backup);
      return { ...latest, backup };
    }
    let backup = expected.backup;
    if (locked) {
      try {
        window.localStorage.setItem(key, primary);
        backup = primary;
      } catch (error) {
        console.warn('Unable to update vault backup', error);
      }
    }
    return { primary, available: true, backup };
  });
}

function useIndexedDB<T>(key: string, initialValue: T) {
  type State = { key: string; value: T; source?: Snapshot; problem: Problem };
  const [state, setState] = useState<State>({ key, value: initialValue, problem: null });
  const current = useRef(state);
  const writes = useRef(Promise.resolve());
  const generation = useRef(0);

  function publish(next: State) {
    current.current = next;
    setState(next);
  }

  async function reload() {
    const id = ++generation.current;
    try {
      const source = await withLock(key, () => snapshot(key)).catch(() => snapshot(key));
      if (generation.current === id) publish({ key, value: restore(source, initialValue), source, problem: null });
    } catch {
      if (generation.current === id) publish({ ...current.current, problem: 'error' });
    }
  }

  useEffect(() => {
    publish({ key, value: initialValue, problem: null });
    void reload();
    return () => { generation.current++; };
  }, [key]);

  function setValue(update: T | ((val: T) => T)): Promise<boolean> {
    if (state.key !== key || !state.source || state.problem) return Promise.resolve(false);
    const id = generation.current;
    const stale = current.current !== state;
    const write = writes.current.then(async () => {
      const before = current.current;
      if (id !== generation.current || before.key !== key || !before.source || before.problem) return false;
      // A replacement computed by an older render cannot use a newer baseline.
      if (stale || (!(update instanceof Function) && before !== state)) {
        publish({ ...before, problem: 'conflict' });
        return false;
      }
      try {
        const value = update instanceof Function ? update(before.value) : update;
        const source = await commit(key, before.source, value);
        if (id !== generation.current) return false;
        publish(source ? { key, value, source, problem: null } : { ...before, problem: 'conflict' });
        return !!source;
      } catch (error) {
        console.warn('Unable to save vault', error);
        if (id === generation.current) publish({ ...before, problem: 'error' });
        return false;
      }
    });
    writes.current = write.then(() => {});
    return write;
  }

  return [state.value, setValue, state.key === key && !!state.source, state.problem, reload] as const;
}

export default useIndexedDB;

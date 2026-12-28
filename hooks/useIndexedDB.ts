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

// Keep legacy arrays readable. A separate counter advances in the same transaction
// even when an edit returns the collection to its previous contents.
const revisionKey = (key: string) => key + ':revision';
type Snapshot = {
  primary: string | undefined;
  revision: number | undefined;
  backup: string | null | undefined;
};
type Problem = 'pending' | 'primary' | 'conflict' | 'error' | 'unverified' | null;

function readBackup(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

async function snapshot(key: string): Promise<Snapshot> {
  let db: IDBDatabase | undefined;
  try {
    db = await openDatabase();
    const tx = db.transaction(STORE_NAME, 'readonly');
    return await new Promise<Snapshot>((resolve, reject) => {
      const store = tx.objectStore(STORE_NAME);
      const data = store.get(key);
      const revision = store.get(revisionKey(key));
      tx.oncomplete = () => resolve({
        primary: JSON.stringify(data.result), revision: revision.result ?? 0, backup: readBackup(key),
      });
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    return { primary: undefined, revision: undefined, backup: readBackup(key) };
  } finally {
    db?.close();
  }
}

type Recovery<T> = { value: T; problem: Problem; alternative?: T };

function restore<T extends unknown[]>({ primary, revision, backup }: Snapshot, initial: T): Recovery<T> {
  const stored = primary === undefined ? undefined : JSON.parse(primary);
  const valid = revision !== undefined && Number.isSafeInteger(revision) && revision >= 0 &&
    revision < Number.MAX_SAFE_INTEGER && (primary === undefined ? revision === 0 : Array.isArray(stored));
  // Never substitute starter content for inaccessible or damaged user data.
  const readonly: Recovery<T> = { value: Array.isArray(stored) ? stored : [], problem: 'unverified' } as Recovery<T>;
  if (backup === undefined) return readonly;
  if (backup === null) {
    if (!valid) return readonly;
    return stored === undefined ? { value: initial, problem: null } : { value: stored, problem: 'primary' };
  }

  let parsed;
  try {
    parsed = JSON.parse(backup);
  } catch {
    return readonly;
  }
  if (Array.isArray(parsed)) {
    if (primary === undefined) return { value: parsed as T, problem: valid ? 'pending' : 'unverified' };
    if (!valid) return readonly;
    if (JSON.stringify(parsed) === primary) return { value: stored, problem: null };
    // Legacy plain arrays have no ordering until the first versioned commit.
    if (revision === 0) return { ...readonly, alternative: parsed as T };
    return { value: stored, problem: 'primary' };
  }
  if (parsed?.pending !== true || !Array.isArray(parsed.value) ||
      (parsed.base !== undefined && typeof parsed.base !== 'string') ||
      (parsed.revision !== undefined && (!Number.isSafeInteger(parsed.revision) || parsed.revision < 0))) {
    return readonly;
  }
  const baseRevision = parsed.revision ?? 0;
  if (valid && baseRevision === revision && parsed.base === primary) {
    return { value: parsed.value, problem: 'pending' };
  }
  // A later durable commit supersedes even a pending edit with identical base contents.
  if (valid && revision > baseRevision) return { value: stored, problem: 'primary' };
  // Missing base, divergent history or unavailable primary. Preserve both copies.
  return primary === undefined ? { value: parsed.value, problem: 'unverified' } :
    { ...readonly, alternative: parsed.value };
}

// Acquire collection locks in one order so overlapping imports cannot deadlock.
async function withLocks<T>(keys: string[], run: (locked: boolean) => Promise<T>): Promise<T> {
  const locks = window.navigator?.locks;
  if (!locks) return run(false);
  if (new Set(keys).size !== keys.length) throw new Error('Duplicate collection');
  keys.sort();
  const next = (i: number): Promise<T> => i === keys.length ? run(true) :
    locks.request('PromptVault:' + keys[i], () => next(i + 1));
  return next(0);
}

type Write = {
  key: string;
  expected: Snapshot;
  value: unknown;
  finish: (source: Snapshot | null, problem: Problem, offerExport?: boolean) => void;
};

function matches(expected: Snapshot, actual: Snapshot) {
  return expected.revision === actual.revision && expected.primary === actual.primary &&
    expected.backup === actual.backup;
}

async function compareAndPut(writes: Write[]) {
  const db = await openDatabase();
  try {
    return await new Promise<Write | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const reads = writes.map(write => ({
        write, data: store.get(write.key), revision: store.get(revisionKey(write.key)),
      }));
      let conflict: Write | undefined;
      // All reads have completed when the final request succeeds. Validate every
      // dependency before issuing any puts, while this transaction is still active.
      reads[reads.length - 1].revision.onsuccess = () => {
        for (const { write, data, revision } of reads) {
          const backup = readBackup(write.key);
          if (backup === undefined) {
            tx.abort();
            return;
          }
          if (!matches(write.expected, {
            primary: JSON.stringify(data.result), revision: revision.result ?? 0, backup,
          })) {
            conflict = write;
            return;
          }
        }
        try {
          for (const { key, expected, value } of writes) {
            store.put(value, key);
            store.put(expected.revision! + 1, revisionKey(key));
          }
        } catch {
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(conflict);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function commit(writes: Write[], locked: boolean) {
  try {
    const conflict = await compareAndPut(writes);
    if (conflict) {
      conflict.finish(null, 'conflict');
      return false;
    }
  } catch (error) {
    // localStorage cannot atomically replace multiple collections.
    if (!locked || writes.length !== 1) throw error;
    const { key, expected, value, finish } = writes[0];
    const actual = await snapshot(key);
    if (actual.revision === undefined || actual.backup === undefined) throw error;
    if (!matches(expected, actual)) {
      finish(null, 'conflict');
      return false;
    }
    const backup = JSON.stringify({
      pending: true, base: expected.primary, revision: expected.revision, token: crypto.randomUUID(), value,
    });
    window.localStorage.setItem(key, backup);
    finish({ ...expected, backup }, 'pending');
    return true;
  }

  for (const { key, expected, value, finish } of writes) {
    const primary = JSON.stringify(value);
    let backup = expected.backup;
    if (locked) {
      try {
        window.localStorage.setItem(key, primary);
        backup = primary;
      } catch (error) {
        console.warn('Unable to update vault backup', error);
      }
    }
    finish({ primary, revision: expected.revision! + 1, backup }, backup === primary ? null : 'primary');
  }
  return true;
}

type Change = { queue: { current: Promise<void> }; prepare: () => Write | undefined };

export function commitTogether(...changes: Change[]): Promise<boolean> {
  const saved = Promise.all(changes.map(change => change.queue.current)).then(async () => {
    const writes: Write[] = [];
    for (const change of changes) {
      const write = change.prepare();
      if (!write) return false;
      writes.push(write);
    }
    try {
      return await withLocks(writes.map(write => write.key), locked => commit(writes, locked));
    } catch (error) {
      console.warn('Unable to save vault', error);
      writes[0].finish(null, 'error', writes.length === 1);
      return false;
    }
  });
  for (const change of changes) change.queue.current = saved.then(() => {});
  return saved;
}

function useIndexedDB<T extends unknown[]>(key: string, initialValue: T) {
  type State = Recovery<T> & { key: string; source?: Snapshot };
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
    const source = await withLocks([key], () => snapshot(key)).catch(() => snapshot(key));
    if (generation.current !== id) return;
    publish({ key, source, ...restore(source, initialValue) });
  }

  useEffect(() => {
    publish({ key, value: initialValue, problem: null });
    void reload();
    return () => { generation.current++; };
  }, [key]);

  function stage(update: T | ((val: T) => T)): Change {
    const id = generation.current;
    const stale = current.current !== state;
    function prepare(): Write | undefined {
      const before = current.current;
      if (id !== generation.current || before.key !== key || !before.source ||
          (before.problem && before.problem !== 'pending' && before.problem !== 'primary')) return;
      if (stale || (!(update instanceof Function) && before !== state)) {
        publish({ ...before, problem: 'conflict' });
        return;
      }
      try {
        const value = update instanceof Function ? update(before.value) : update;
        return {
          key, expected: before.source, value,
          finish(source, problem, offerExport) {
            if (id === generation.current) publish(source ? { key, value, source, problem } :
              { ...before, problem, alternative: offerExport ? value : undefined });
          },
        };
      } catch {
        publish({ ...before, problem: 'error' });
      }
    }
    return { queue: writes, prepare };
  }

  const setValue = (update: T | ((val: T) => T)) => commitTogether(stage(update));
  return [state.value, setValue, state.key === key && !!state.source, state.problem, reload, stage,
    { problem: state.problem, reload, retry: () => setValue(state.value), alternative: state.alternative }] as const;
}

export default useIndexedDB;

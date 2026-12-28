import { useState, useEffect, useRef, useMemo } from 'react';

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
      tx.oncomplete = () => {
        try {
          resolve({ primary: JSON.stringify(data.result), revision: revision.result ?? 0, backup: readBackup(key) });
        } catch (error) {
          reject(error);
        }
      };
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    return { primary: undefined, revision: undefined, backup: readBackup(key) };
  } finally {
    db?.close();
  }
}

type Recovery<T> = { value: T; problem: Problem; alternative?: T };

// Validate the fields consumed by the views. Broken links are still readable
// records and must survive recovery even when the referenced collection is lost.
function readable(key: string, rows: unknown): rows is unknown[] {
  const text = (value: unknown) => typeof value === 'string';
  const optional = (value: unknown) => value === undefined || text(value);
  const flag = (value: unknown) => value === undefined || typeof value === 'boolean';
  return Array.isArray(rows) && rows.every(row => {
    if (!key.startsWith('pv_')) return true;
    if (!row || !text(row.id) || !row.id) return false;
    switch (key) {
      case 'pv_categories': return text(row.name) && optional(row.icon);
      case 'pv_prompts':
        return text(row.title) && text(row.content) && text(row.categoryId) &&
          Array.isArray(row.tags) && row.tags.every(text) && flag(row.isFavorite) && flag(row.isTemplate) &&
          Number.isFinite(row.createdAt) && Number.isFinite(row.updatedAt);
      case 'pv_workflows':
        return text(row.name) && optional(row.description) &&
          Number.isFinite(row.createdAt) && Number.isFinite(row.updatedAt);
      case 'pv_workflow_steps':
        return text(row.workflowId) && text(row.promptId) && Number.isFinite(row.order) &&
          optional(row.titleOverride) && optional(row.notes);
      default: return false;
    }
  });
}

function restore<T extends unknown[]>(key: string, { primary, revision, backup }: Snapshot, initial: T): Recovery<T> {
  const stored = primary === undefined ? undefined : JSON.parse(primary);
  const primaryReadable = readable(key, stored);
  const valid = revision !== undefined && Number.isSafeInteger(revision) && revision >= 0 &&
    revision < Number.MAX_SAFE_INTEGER && (primary === undefined ? revision === 0 : primaryReadable);
  // Only a verified absence of both records permits starter content.
  const readonly: Recovery<T> = { value: (primaryReadable ? stored : []) as T, problem: 'unverified' };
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
  const rows = parsed?.pending === true ? parsed.value : parsed;
  if (!readable(key, rows)) return readonly;
  const uncertain: Recovery<T> = primaryReadable ? { ...readonly, alternative: rows as T } :
    { value: rows as T, problem: 'unverified' };
  if (!valid) return uncertain;
  if (Array.isArray(parsed)) {
    if (primary === undefined) return { value: parsed as T, problem: 'pending' };
    if (JSON.stringify(parsed) === primary) return { value: stored, problem: null };
    // Legacy arrays have no ordering until the first versioned commit.
    return revision === 0 ? uncertain : { value: stored, problem: 'primary' };
  }
  if ((parsed.base !== undefined && typeof parsed.base !== 'string') ||
      (parsed.revision !== undefined && (!Number.isSafeInteger(parsed.revision) || parsed.revision < 0))) {
    return uncertain;
  }
  const baseRevision = parsed.revision ?? 0;
  if (baseRevision === revision && parsed.base === primary) {
    return { value: parsed.value, problem: 'pending' };
  }
  // A later durable commit supersedes even a pending edit with identical base contents.
  return revision > baseRevision ? { value: stored, problem: 'primary' } : uncertain;
}

export type RecoveryFile = { label: string; data: string; extension: 'json' | 'txt' };

function recoveryFiles<T extends unknown[]>(key: string, state: Recovery<T> & { source?: Snapshot }) {
  const files: RecoveryFile[] = [];
  if (!state.source) return files;
  if (!state.problem) {
    if (state.source.primary !== undefined) files.push({ label: 'Visible JSON', data: state.source.primary, extension: 'json' });
    return files;
  }
  const { primary, backup } = state.source;
  const visible = JSON.stringify(state.value);
  function add(label: string, data: string) {
    if (!files.some(file => file.data === data)) files.push({ label, data, extension: 'json' });
  }
  // An empty placeholder for unreadable data is not a recovered collection.
  if (primary === visible || (backup != null && state.value.length)) add('Visible JSON', visible);
  if (primary !== undefined) add('Primary JSON', primary);
  if (backup != null) {
    try {
      const parsed = JSON.parse(backup);
      if (parsed?.pending === true && readable(key, parsed.value)) {
        add('Backup JSON', JSON.stringify(parsed.value));
      } else {
        add('Backup JSON', JSON.stringify(parsed));
      }
    } catch {
      files.push({ label: 'Raw backup text', data: backup, extension: 'txt' });
    }
  }
  if (state.problem === 'error' && state.alternative) add('Unsaved JSON', JSON.stringify(state.alternative));
  return files;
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
  checkOnly: boolean;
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
          for (const { key, expected, value, checkOnly } of writes) {
            if (checkOnly) continue;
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

async function commit(changes: Write[], locked: boolean) {
  // A referenced collection participates in the comparison without being rewritten.
  const writes = changes.filter(change => !change.checkOnly);
  try {
    const conflict = await compareAndPut(changes);
    if (conflict) {
      conflict.finish(null, 'conflict');
      return false;
    }
  } catch (error) {
    // localStorage cannot atomically replace multiple collections.
    if (!locked || writes.length !== 1) throw error;
    const { key, expected, value, finish } = writes[0];
    for (const change of changes) {
      const actual = await snapshot(change.key);
      if (actual.revision === undefined || actual.backup === undefined) throw error;
      if (!matches(change.expected, actual)) {
        change.finish(null, 'conflict');
        return false;
      }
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
      for (const write of writes) {
        if (!write.checkOnly) write.finish(null, 'error', true);
      }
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
    publish({ key, source, ...restore(key, source, initialValue) });
  }

  useEffect(() => {
    publish({ key, value: initialValue, problem: null });
    void reload();
    return () => { generation.current++; };
  }, [key]);

  function stage(update: T | ((val: T) => T), checkOnly = false): Change {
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
          key, expected: before.source, value, checkOnly,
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

  const files = useMemo(() => recoveryFiles(key, state), [key, state]);
  const setValue = (update: T | ((val: T) => T)) => commitTogether(stage(update));
  return [state.value, setValue, state.key === key && !!state.source, state.problem, reload, stage,
    { problem: state.problem, reload, retry: () => setValue(state.value), alternative: state.alternative,
      guard: () => stage(state.value, true), files }] as const;
}

export default useIndexedDB;

import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { saveSessionFile } from '#file-operations';
import { LocalSessionStore } from '#store';

import type { SessionData, SessionEvent } from '@coremcp/core';

const HOUR = 3_600_000;

const sessionData: SessionData = {
  id: 'session',
  userId: 'user',
  protocolVersion: '2025-11-25',
  clientInfo: { name: 'test-client', version: '1.0.0' },
  serverInfo: { name: 'test-server', version: '1.0.0' },
  capabilities: { client: {}, server: {} },
  tools: [],
  prompts: [],
  resources: [],
  resourceTemplates: [],
  subscriptions: [],
  events: [],
};

/** folders of the test that is running */
const folders = { parent: '', store: '' };

/**
 * creates an event
 * @param id how the test refers to it
 * @param occurredAt when it happened
 * @returns what a server would store
 */
function createEvent(id: string, occurredAt = Date.now()): SessionEvent {
  return { id, type: 'channel-started', channelId: 'channel', occurredAt };
}

/**
 * creates a store, which acts like one of another process
 * @param sessionTimeout optional time after which inactive sessions expire
 * @returns one that shares the folder with the others
 */
function createStore(sessionTimeout?: number): LocalSessionStore {
  return new LocalSessionStore({
    storeDirectory: folders.store,
    sessionTimeout,
  });
}

/**
 * reduces events to what tells them apart
 * @param events events in any order
 * @returns their ids in the same order
 */
function getIds(events?: SessionEvent[]): string[] | undefined {
  return events?.map(({ id }) => id);
}

describe('cl:LocalSessionStore', () => {
  beforeEach(async () => {
    folders.parent = await mkdtemp(join(tmpdir(), 'session-local-'));
    folders.store = join(folders.parent, 'sessions');
  });

  afterEach(async () => rm(folders.parent, { recursive: true, force: true }));

  describe('mt:set', () => {
    it('should store a session in a readable file', async () => {
      const store = createStore();

      await store.set(sessionData);

      const file = await readFile(join(folders.store, 'session.json'), 'utf8');
      expect(file).toContain('\n  "id": "session"');
      expect(await store.get('session')).toEqual(sessionData);
    });

    it('should use a folder in the working directory by default', async () => {
      vi.spyOn(process, 'cwd').mockReturnValue(folders.parent);

      await new LocalSessionStore().set(sessionData);
      vi.restoreAllMocks();

      expect(await readdir(resolve(folders.parent, 'sessions'))).toEqual([
        'session.json',
      ]);
    });

    it('should keep events that somebody else has stored', async () => {
      const store = createStore();
      await store.set({ ...sessionData, events: [createEvent('1')] });

      await store.set({
        ...sessionData,
        userId: 'changed',
        events: [createEvent('2')],
      });

      const stored = await store.get('session');
      expect(stored?.userId).toBe('changed');
      expect(getIds(stored?.events)).toEqual(['1', '2']);
    });

    it('should delete expired sessions and nothing else', async () => {
      const longAgo = Date.now() - HOUR;
      const store = createStore();
      await store.set({
        ...sessionData,
        id: 'expired',
        events: [createEvent('1', longAgo)],
      });
      await store.set({
        ...sessionData,
        id: 'active',
        events: [createEvent('1')],
      });
      await writeFile(join(folders.store, 'notes.txt'), '');
      await writeFile(join(folders.store, '%.json'), '');
      await writeFile(join(folders.store, 'config.json'), '{}');
      await mkdir(join(folders.store, 'backup.json'));
      for (const filename of await readdir(folders.store)) {
        await utimes(join(folders.store, filename), longAgo, longAgo / 1000);
      }

      await createStore(1000).set(sessionData);

      expect((await readdir(folders.store)).toSorted()).toEqual([
        '%.json',
        'active.json',
        'backup.json',
        'config.json',
        'notes.txt',
        'session.json',
      ]);
    });
  });

  describe('mt:get', () => {
    it('should return null without a session id', async () => {
      expect(await createStore().get()).toBeNull();
    });

    it('should return null for a session that does not exist', async () => {
      expect(await createStore().get('unknown')).toBeNull();
      expect(await createStore().get('long'.repeat(100))).toBeNull();
    });

    it('should return null for a corrupted file', async () => {
      await mkdir(folders.store);
      await writeFile(join(folders.store, 'session.json'), '{');

      expect(await createStore().get('session')).toBeNull();
    });

    it('should report a file that cannot be read', async () => {
      await mkdir(join(folders.store, 'session.json'), { recursive: true });

      await expect(createStore().get('session')).rejects.toThrow('EISDIR');
    });

    it('should delete a session once it has expired', async () => {
      const events = [createEvent('1', Date.now() - HOUR)];
      await createStore().set({ ...sessionData, events });

      const stored = await createStore(1000).get('session');

      expect(stored).toBeNull();
      expect(await readdir(folders.store)).toEqual([]);
    });

    it('should return a session within the timeout', async () => {
      const store = createStore(HOUR);
      await store.set({ ...sessionData, events: [createEvent('1')] });

      expect(await store.get('session')).not.toBeNull();
    });
  });

  describe('mt:drop', () => {
    it('should delete a session', async () => {
      const store = createStore();
      await store.set(sessionData);

      await store.drop('session');

      expect(await store.get('session')).toBeNull();
    });

    it('should accept a session that does not exist', async () => {
      await expect(createStore().drop('unknown')).resolves.toBeUndefined();
    });
  });

  describe('session ids', () => {
    it('should never leave the directory', async () => {
      const secretPath = join(folders.parent, 'secret.json');
      await writeFile(secretPath, JSON.stringify(sessionData));
      const store = createStore();
      await store.set(sessionData);

      const stored = await store.get('../secret');
      await store.drop('../secret');

      expect(stored).toBeNull();
      expect(await readFile(secretPath, 'utf8')).toContain('session');
    });

    it('should accept any id', async () => {
      const id = 'user@example.com/1: ä.json';
      const store = createStore();

      await store.set({ ...sessionData, id });

      expect(await store.get(id)).toMatchObject({ id });
    });
  });

  describe('mt:pushEvents', () => {
    it('should store events once', async () => {
      const store = createStore();
      await store.set({ ...sessionData, events: [createEvent('1')] });

      const added = await store.pushEvents('session', [
        createEvent('1'),
        createEvent('2'),
      ]);
      const addedAgain = await store.pushEvents('session', [createEvent('2')]);

      expect(getIds(added)).toEqual(['2']);
      expect(addedAgain).toEqual([]);
      expect(getIds((await store.get('session'))?.events)).toEqual(['1', '2']);
    });

    it('should ignore events of a session that does not exist', async () => {
      const store = createStore();

      expect(await store.pushEvents('unknown', [createEvent('1')])).toEqual([]);
      expect(await store.get('unknown')).toBeNull();
    });

    it('should lose nothing when a lot happens at once', async () => {
      const ids = Array.from({ length: 30 }, (_, index) => String(index));
      const stores = [createStore(HOUR), createStore(HOUR)];
      await stores[0]!.set(sessionData);

      await Promise.all(
        ids.map(async (id, index) => {
          const store = stores[index % 2]!;
          await store.pushEvents('session', [createEvent(id)]);
          await store.set(sessionData);
          expect(await store.get('session')).not.toBeNull();
        }),
      );

      const stored = await stores[0]!.get('session');
      expect(getIds(stored?.events)?.toSorted()).toEqual(ids.toSorted());
      expect(await readdir(folders.store)).toEqual(['session.json']);
    });
  });

  describe('mt:pullEvents', () => {
    it('should return what was stored after an event', async () => {
      const store = createStore();
      await store.set(sessionData);
      await store.pushEvents('session', [createEvent('1')]);
      await store.pushEvents('session', [createEvent('2', 0)]);

      expect(getIds(await store.pullEvents('session', '1'))).toEqual(['2']);
      expect(getIds(await store.pullEvents('session', '2'))).toEqual([]);
      expect(getIds(await store.pullEvents('session', ''))).toEqual(['1', '2']);
      expect(await store.pullEvents('unknown', '')).toEqual([]);
    });
  });

  describe('mt:subscribe', () => {
    it('should tell listeners once about events of this and other processes', async () => {
      const listener = vi.fn<(event: SessionEvent) => void>();
      const store = createStore();
      store.subscribe('session', listener);

      await store.set({ ...sessionData, events: [createEvent('1')] });
      await store.pushEvents('session', [createEvent('2')]);
      await createStore().pushEvents('session', [createEvent('3')]);
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(3));
      await createStore().set({ ...sessionData, events: [createEvent('4')] });
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(4));

      const ids = listener.mock.calls.map(([{ id }]) => id);
      expect(ids).toEqual(['1', '2', '3', '4']);
    });

    it('should tell listeners about an event that was stored late', async () => {
      const listener = vi.fn<(event: SessionEvent) => void>();
      await createStore().set(sessionData);
      const recordedAt = Date.now() - 1000;
      createStore().subscribe('session', listener);

      await saveSessionFile(folders.store, {
        ...sessionData,
        events: [{ ...createEvent('1'), recordedAt }],
      });

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce());
    });

    it('should tell the others when a listener fails or leaves', async () => {
      const store = createStore();
      const left = vi.fn();
      const listener = vi.fn();
      const unsubscribe = store.subscribe('session', left);
      store.subscribe('session', () => {
        throw new Error('failed');
      });
      const unsubscribeListener = store.subscribe('session', listener);

      unsubscribe();
      await store.set({ ...sessionData, events: [createEvent('1')] });
      unsubscribeListener();
      await store.pushEvents('session', [createEvent('2')]);

      expect(left).not.toHaveBeenCalled();
      expect(listener).toHaveBeenCalledOnce();
    });

    it('should watch again after everybody left', async () => {
      const store = createStore();
      store.subscribe('session', vi.fn())();
      const listener = vi.fn();
      store.subscribe('session', listener);
      await createStore().set(sessionData);

      await createStore().pushEvents('session', [createEvent('1')]);

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce());
    });

    it('should work without watching when the directory is not available', async () => {
      await writeFile(folders.store, 'a file is in the way');
      const store = createStore();

      expect(() => store.subscribe('session', vi.fn())()).not.toThrow();
    });
  });
});

describe('fn:saveSessionFile', () => {
  it('should leave nothing behind when it fails', async () => {
    const failing = await mkdtemp(join(tmpdir(), 'session-local-'));
    await mkdir(join(failing, 'session.json'));

    await expect(
      saveSessionFile(failing, { ...sessionData, events: [] }),
    ).rejects.toThrow();
    const files = await readdir(failing);
    await rm(failing, { recursive: true });

    expect(files).toEqual(['session.json']);
  });
});

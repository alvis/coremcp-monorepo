import { describe, expect, it, vi } from 'vitest';

import { Session } from '#session/index';
import { MemorySessionStore } from '#session/store/adapters/memory';

import type { Log } from '#logging';
import type { EventHook, SessionData } from '#session/index';

const sessionData: SessionData = {
  id: 'session',
  userId: null,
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

const notification = { method: 'notifications/tools/list_changed' };

/**
 * opens the stored session, as every server does that a client reaches
 * @param store where the servers meet
 * @returns the session and a listener that hears about its events
 */
async function openSession(store: MemorySessionStore): Promise<{
  session: Session;
  listener: ReturnType<typeof vi.fn<EventHook>>;
}> {
  const data = (await store.get(sessionData.id))!;
  const session = new Session(data, { store });
  const listener = vi.fn<EventHook>();
  session.addListener(listener);
  session.watchStore();

  return { session, listener };
}

/**
 * creates a store that has the session above
 * @returns where servers can find it
 */
async function createStore(): Promise<MemorySessionStore> {
  const store = new MemorySessionStore();
  await store.set(sessionData);

  return store;
}

describe('cl:Session / storage', () => {
  it('should tell listeners about every event once', async () => {
    const { session, listener } = await openSession(await createStore());

    await session.notify(notification);
    await session.notify(notification);
    await session.sync();

    expect(listener).toHaveBeenCalledTimes(2);
    expect(session.events).toHaveLength(2);
  });

  it('should tell listeners once about events of another server', async () => {
    const store = await createStore();
    const { session } = await openSession(store);
    const { session: otherSession, listener } = await openSession(store);

    await session.notify(notification);
    await otherSession.sync();

    expect(listener).toHaveBeenCalledOnce();
    expect(otherSession.events).toEqual([
      expect.objectContaining({ id: session.events[0]!.id }),
    ]);
  });

  it('should read events of another server from a store that cannot tell', async () => {
    const store = await createStore();
    store.capabilities.push = false;
    const { session } = await openSession(store);
    const { session: otherSession, listener } = await openSession(store);

    await session.notify(notification);
    const heardEarly = listener.mock.calls.length;
    await otherSession.sync();
    const nextEvents = await otherSession.sync();

    expect(heardEarly).toBe(0);
    expect(listener).toHaveBeenCalledOnce();
    expect(nextEvents).toEqual([]);
  });

  it('should read an event that was stored late', async () => {
    const store = await createStore();
    store.capabilities.push = false;
    const { session, listener } = await openSession(store);
    await session.notify(notification);
    await session.sync();
    listener.mockClear();

    await store.pushEvents(sessionData.id, [
      {
        id: 'late',
        type: 'channel-started',
        channelId: 'channel',
        occurredAt: Date.now() - 60_000,
      },
    ]);
    await session.sync();

    expect(listener).toHaveBeenCalledOnce();
    // a client that continues after the last event must not miss this one
    expect(session.events.at(-1)).toMatchObject({ id: 'late' });
  });

  it('should hear nothing from the store after it stops watching', async () => {
    const store = await createStore();
    const { session } = await openSession(store);
    const { session: otherSession, listener } = await openSession(store);

    otherSession.unwatchStore();
    await session.notify(notification);

    expect(listener).not.toHaveBeenCalled();
  });

  it('should store an event when a listener fails', async () => {
    const store = await createStore();
    const log = vi.fn<Log>();
    const session = new Session(sessionData, { store, log });
    const listener = vi.fn<EventHook>();
    session.addListener(() => {
      throw new Error('failed');
    });
    session.addListener(listener);

    await session.notify(notification);

    expect(listener).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
    expect((await store.get(sessionData.id))?.events).toHaveLength(1);
  });

  it('should save an event later when the store fails', async () => {
    const store = await createStore();
    const { session } = await openSession(store);
    vi.spyOn(store, 'pushEvents').mockRejectedValueOnce(new Error('failed'));

    await expect(session.notify(notification)).rejects.toThrow('failed');
    await session.sync();

    expect((await store.get(sessionData.id))?.events).toHaveLength(1);
  });

  it('should keep events of another server when it is saved', async () => {
    const store = await createStore();
    const { session } = await openSession(store);
    const { session: otherSession } = await openSession(store);
    otherSession.unwatchStore();

    await session.notify(notification);
    await otherSession.save();

    expect((await store.get(sessionData.id))?.events).toHaveLength(1);
  });

  it('should tell others about an event that was saved with the session', async () => {
    const store = await createStore();
    const listener = vi.fn<EventHook>();
    store.subscribe(sessionData.id, listener);
    const { session } = await openSession(store);

    await session.addEvent({ type: 'channel-started' }, { skipSave: true });
    await session.save();
    await session.sync();

    expect(listener).toHaveBeenCalledOnce();
  });
});

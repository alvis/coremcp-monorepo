import { JSONRPC_VERSION } from '@coremcp/protocol';

import { SessionCatalog } from './catalog';
import { createSessionEvent, recordEvent } from './event-manager';
import { initializeFromEvents } from './initializer';
import {
  cancelTracking,
  endTracking,
  startTracking,
  updateRequestFromEvent,
} from './request-manager';
import { subscribeResource, unsubscribeResource } from './resource-manager';
import { createFailureHandler } from './sync';

import type {
  JsonifibleValue,
  JsonRpcMessage,
  JsonRpcRequestEnvelope,
  McpLogLevel,
  RequestId,
} from '@coremcp/protocol';

import type {
  ActiveRequestEntry,
  EventHook,
  SessionContext,
  SessionData,
  SessionEvent,
  SessionEventInput,
  SessionRequest,
  SessionTimestamps,
} from './types';

/** rfc 5424 severity ordering for mcp log levels (lower value = more severe) */
const LOG_LEVEL_SEVERITY: Record<McpLogLevel, number> = {
  emergency: 0,
  alert: 1,
  critical: 2,
  error: 3,
  warning: 4,
  notice: 5,
  info: 6,
  debug: 7,
};

/**
 * manages an mcp session with message tracking, request handling and resource management
 */
export class Session extends SessionCatalog {
  /** unique session identifier */
  #id: string;
  /** user associated with this session */
  #user: string | null;
  /** negotiated mcp protocol version */
  #protocolVersion: string;
  /** client application information received during initialization */
  #clientInfo: SessionData['clientInfo'];
  /** server application information sent during initialization */
  #serverInfo: SessionData['serverInfo'];
  /** negotiated capabilities between client and server */
  #capabilities: SessionData['capabilities'];
  /** optional usage instructions for the server */
  #instructions: string | undefined;
  /** subscribed resource URIs */
  #subscriptions: Set<string>;
  /** last event read from the store, new ones are read from there */
  #lastPulledEventId: string | null = null;
  #events: SessionEvent[] = [];
  /** tells events that are known from new ones, as a store returns both */
  readonly #eventIds = new Set<string>();
  /** events the store does not have yet */
  #unsavedEvents: SessionEvent[] = [];
  /** ends the subscription to events that others add to the store */
  #unsubscribe?: () => void;
  /** activity timestamps for first and last session activity */
  #timestamps: SessionTimestamps = { first: null, last: null };
  #requests = new Map<RequestId, SessionRequest>();
  /** active request controllers for cancellation - maps request ID to abort controller */
  #activeRequests = new Map<RequestId, ActiveRequestEntry>();
  /** minimum log level threshold set by client via logging/setLevel (runtime-only, not persisted) */
  #logLevel: McpLogLevel | null = null;
  /** runtime event listeners for live notification forwarding */
  #listeners = new Set<EventHook>();
  #store?: SessionContext['store'];
  /** handles a failure of work that nobody waits for */
  readonly #reportFailure: (error: unknown) => void;
  #hooks?: SessionContext['hooks'];

  /** persists session state to store */
  public save: () => Promise<void>;

  /**
   * creates new mcp session with unique identifier
   * @param data session configuration parameters
   * @param context session context including store
   */
  constructor(data: SessionData, context: SessionContext) {
    super(data);

    this.#store = context.store;
    this.#reportFailure = createFailureHandler(data.id, context.log);
    this.save = async () => context.store?.set(this.toJSON());
    this.#hooks = context.hooks;
    this.#id = data.id;
    this.#user = data.userId;
    this.#protocolVersion = data.protocolVersion;
    this.#clientInfo = data.clientInfo;
    this.#serverInfo = data.serverInfo;
    this.#capabilities = data.capabilities;
    this.#instructions = data.instructions;
    this.#subscriptions = new Set(data.subscriptions);

    const init = initializeFromEvents(data);
    this.#events = init.events;
    this.#timestamps = { first: init.firstActivity, last: init.lastActivity };
    this.#lastPulledEventId = init.lastPulledEventId;

    for (const event of init.events) {
      this.#eventIds.add(event.id);
      updateRequestFromEvent(this.#requests, event);
    }
  }

  /** gets the session identifier */
  public get id(): string {
    return this.#id;
  }

  /** gets the user ID associated with this session */
  public get userId(): string | null {
    return this.#user;
  }

  /** gets the negotiated protocol version */
  public get protocolVersion(): string {
    return this.#protocolVersion;
  }

  /** gets the client application information */
  public get clientInfo(): SessionData['clientInfo'] {
    return this.#clientInfo;
  }

  /** gets the server application information */
  public get serverInfo(): SessionData['serverInfo'] {
    return this.#serverInfo;
  }

  /** gets the negotiated capabilities */
  public get capabilities(): SessionData['capabilities'] {
    return this.#capabilities;
  }

  /** gets the optional usage instructions for the server */
  public get instructions(): string | undefined {
    return this.#instructions;
  }

  /**
   * gets all subscribed resource URIs
   * @returns array of subscribed resource URIs
   */
  public get subscriptions(): string[] {
    return [...this.#subscriptions];
  }

  /** gets the minimum log level threshold set by client */
  public get logLevel(): McpLogLevel | null {
    return this.#logLevel;
  }

  /**
   * sets the minimum log level threshold for notifications/message filtering
   * @param level mcp log level threshold
   */
  public set logLevel(level: McpLogLevel | null) {
    this.#logLevel = level;
  }

  /** gets the event history for this session */
  public get events(): SessionEvent[] {
    return [...this.#events];
  }

  /** timestamp of first activity in milliseconds, null for no activity */
  public get firstActivity(): number | null {
    return this.#timestamps.first;
  }

  /** timestamp of last activity in milliseconds, null for no activity */
  public get lastActivity(): number | null {
    return this.#timestamps.last;
  }

  /** gets all requests in this session */
  public get requests(): Record<RequestId, SessionRequest> {
    return Object.fromEntries(this.#requests);
  }

  /** gets the active requests map */
  public get activeRequests(): ReadonlyMap<RequestId, ActiveRequestEntry> {
    return this.#activeRequests;
  }

  /** tells whether a client waits for an answer or listens for events */
  public get isInUse(): boolean {
    return this.#activeRequests.size > 0 || this.#listeners.size > 0;
  }

  /**
   * registers a runtime listener that fires on every new event
   * @param callback function invoked with each session event
   * @returns unsubscribe function that removes the listener
   */
  public addListener(callback: EventHook): () => void {
    this.#listeners.add(callback);

    return () => {
      this.#listeners.delete(callback);
    };
  }

  /**
   * sends a log notification to the client, filtered by the configured log level threshold
   * @param level severity level of the log message
   * @param data log message content (string or structured object)
   * @param logger optional name of the component generating the log
   */
  public async sendLog(
    level: McpLogLevel,
    data: JsonifibleValue,
    logger?: string,
  ): Promise<void> {
    const threshold = this.#logLevel;

    if (
      threshold !== null &&
      LOG_LEVEL_SEVERITY[level] > LOG_LEVEL_SEVERITY[threshold]
    ) {
      return;
    }

    const params: {
      level: McpLogLevel;
      data: JsonifibleValue;
      logger?: string;
    } = { level, data };

    if (logger !== undefined) {
      params.logger = logger;
    }

    await this.notify({ method: 'notifications/message', params });
  }

  /**
   * sends a server-initiated notification to the client via listener fan-out
   * @param data json-rpc message data without the jsonrpc version field
   * @param options optional configuration for notification delivery
   * @param options.channelId when provided, scopes the notification to a specific channel
   */
  public async notify(
    data: Omit<JsonRpcMessage, 'jsonrpc'>,
    options?: { channelId?: string },
  ): Promise<void> {
    const message = { jsonrpc: JSONRPC_VERSION, ...data } as JsonRpcMessage;
    await this.addEvent({
      type: 'server-message',
      channelId: options?.channelId,
      message,
    });
  }

  /**
   * retrieves a request by its identifier
   * @param id request identifier to lookup
   * @returns the session request object
   * @throws {Error} when request with specified id is not found or was removed
   */
  public getRequest(id: RequestId): SessionRequest {
    const request = this.#requests.get(id);
    if (!request) {
      throw new Error(
        `Request not found: ${id}. Verify the request ID exists and hasn't been cleaned up. Use session.requests to list all available requests.`,
      );
    }

    return request;
  }

  /**
   * subscribes to a resource URI
   * @param uri resource URI to subscribe to
   */
  public subscribeResource(uri: string): void {
    subscribeResource(this.#subscriptions, uri, this.#hooks?.onSubscribe);
    this.#timestamps.last = Date.now();
    this.save().catch(this.#reportFailure);
  }

  /**
   * unsubscribes from a resource URI
   * @param uri resource URI to unsubscribe from
   */
  public unsubscribeResource(uri: string): void {
    const hook = this.#hooks?.onUnsubscribe;
    if (!unsubscribeResource(this.#subscriptions, uri, hook)) {
      return;
    }

    this.#timestamps.last = Date.now();
    this.save().catch(this.#reportFailure);
  }

  /**
   * adds an event to the session history
   * @param partial session event data with optional id, channelId and timestamp
   * @param options additional options for event handling
   * @param options.skipSave whether to skip automatic saving after adding the event
   */
  public async addEvent(
    partial: SessionEventInput,
    options?: { skipSave?: boolean },
  ): Promise<void> {
    const event = createSessionEvent(partial, partial.channelId ?? '');
    if (this.#record(event) && this.#store) {
      this.#unsavedEvents.push(event);
    }

    if (!options?.skipSave) {
      await this.sync();
    }
  }

  /**
   * adds events that come from the store, except those the session has already
   * @param events events as the store returned them
   * @returns events that are new to the session
   */
  public receiveEvents(events: SessionEvent[]): SessionEvent[] {
    return events.filter((event) => this.#record(event));
  }

  /**
   * synchronizes session events with the store
   * @returns array of new events retrieved from the store
   */
  public async sync(): Promise<SessionEvent[]> {
    const pulledEvents =
      (await this.#store?.pullEvents(
        this.#id,
        // an unknown id makes the store return every event
        this.#lastPulledEventId ?? '',
      )) ?? [];
    this.#lastPulledEventId =
      pulledEvents.at(-1)?.id ?? this.#lastPulledEventId;
    const newEvents = this.receiveEvents(pulledEvents);

    const savedEvents = new Set(this.#unsavedEvents);
    if (savedEvents.size > 0) {
      await this.#store?.pushEvents(this.#id, [...savedEvents]);
      this.#unsavedEvents = this.#unsavedEvents.filter(
        (event) => !savedEvents.has(event),
      );
    }

    return newEvents;
  }

  /** follows the events that others add to the store, if it can tell */
  public watchStore(): void {
    if (this.#store?.capabilities.push) {
      this.#unsubscribe ??= this.#store.subscribe(this.#id, (event) => {
        this.receiveEvents([event]);
      });
    }
  }

  /** stops following the store, once the session is no longer in use */
  public unwatchStore(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  /**
   * starts tracking a request by creating and storing an abort controller
   * @param id request identifier
   * @param request json-rpc request envelope
   * @returns the abort controller for the request
   */
  public startRequest(
    id: RequestId,
    request: JsonRpcRequestEnvelope,
  ): AbortController {
    return startTracking(this.#activeRequests, id, request);
  }

  /**
   * ends tracking of a request and removes its abort controller
   * @param id request identifier
   * @returns true if the request was being tracked, false otherwise
   */
  public endRequest(id: RequestId): boolean {
    return endTracking(this.#activeRequests, id);
  }

  /**
   * cancels a request by aborting its controller if it exists
   * @param id request identifier
   */
  public cancelRequest(id: RequestId): void {
    if (cancelTracking(this.#activeRequests, id)) {
      this.addEvent({ type: 'abort' }).catch(this.#reportFailure);
    }
  }

  /**
   * exports all current session state as a json-compatible object
   * @returns session state object suitable for json serialization
   */
  public toJSON(): SessionData {
    return {
      id: this.#id,
      userId: this.#user,
      protocolVersion: this.#protocolVersion,
      clientInfo: this.#clientInfo,
      serverInfo: this.#serverInfo,
      capabilities: this.#capabilities,
      ...(this.#instructions !== undefined && {
        instructions: this.#instructions,
      }),
      tools: [...this.tools],
      prompts: [...this.prompts],
      resources: [...this.resources],
      resourceTemplates: [...this.resourceTemplates],
      subscriptions: [...this.#subscriptions],
      events: [...this.#events],
    };
  }

  /**
   * adds an event unless the session has it already
   * @param event event to add
   * @returns whether the event is new
   */
  #record(event: SessionEvent): boolean {
    if (this.#eventIds.has(event.id)) {
      return false;
    }

    this.#eventIds.add(event.id);
    recordEvent(event, {
      events: this.#events,
      requests: this.#requests,
      timestamps: this.#timestamps,
    });

    // a listener that fails must keep neither the others nor the store from
    // hearing about the event
    for (const listener of [this.#hooks?.onEvent, ...this.#listeners]) {
      try {
        listener?.(event);
      } catch (error) {
        this.#reportFailure(error);
      }
    }

    return true;
  }

  /**
   * updates activity timestamp and sends a notification
   * @param method the notification method to send
   */
  protected notifyListChanged(method: string): void {
    this.#timestamps.last = Date.now();
    this.save().catch(this.#reportFailure);
    this.notify({ method }).catch(this.#reportFailure);
  }
}

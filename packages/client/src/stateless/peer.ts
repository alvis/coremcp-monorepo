/**
 * server that is talked to without a session
 *
 * callers state requests the way they do within a session. what no longer
 * exists without one is translated here, so they need not know the difference.
 * @module
 */

import { jsonifyError } from '@coremcp/core';
import {
  JsonRpcError,
  MCP_ERROR_CODES,
  META_KEYS,
  STATELESS_PROTOCOL_VERSIONS,
} from '@coremcp/protocol';

import { AuthorizationRequiredError } from '#connector/error';
import { completeRequest } from '#stateless/input';
import { createRequestMetadata } from '#stateless/metadata';
import { SubscriptionStream } from '#stateless/subscription';

import type { Log } from '@coremcp/core';
import type {
  DiscoverResult,
  Implementation,
  InitializeResult,
  JsonRpcResultData,
  McpLogLevel,
  McpServerNotification,
  RequestId,
  ServerCapabilities,
  SubscriptionFilter,
} from '@coremcp/protocol';

import type { OutgoingRequest } from '#stateless/input';
import type { ClientIdentity } from '#stateless/metadata';
import type { PendingExchange } from '#stateless/subscription';

import type { OnNotification, OnRequest } from '#types';

/** what talking to a server without a session depends on */
export interface StatelessPeerContext extends ClientIdentity {
  /** label of the server, used when it doesn't introduce itself */
  name: string;
  /** sends a request, giving it an id */
  send: <T>(request: OutgoingRequest) => PendingExchange<T>;
  /** gives up on a request that is still in flight */
  cancel: (id: RequestId, reason?: string) => Promise<void>;
  /** answers a request made by the server */
  onRequest: OnRequest;
  /** receives notifications from the server */
  onNotification?: OnNotification;
  /** optional logger for debugging */
  log?: Log;
}

/** translates between callers and a server without a session */
export class StatelessPeer {
  readonly #context: StatelessPeerContext;
  readonly #subscription: SubscriptionStream;
  /** severity of log messages to ask for, none until a caller wants them */
  #logLevel?: McpLogLevel;

  /**
   * prepares talking to a server without contacting it
   * @param context how to reach the server and who is asking
   */
  constructor(context: StatelessPeerContext) {
    this.#context = context;
    this.#subscription = new SubscriptionStream({
      listen: (notifications) =>
        this.#send<unknown>({
          method: 'subscriptions/listen',
          params: { notifications },
        }),
      cancel: async (id) => context.cancel(id, 'subscription replaced'),
      onReopen: (filter) => this.#reportMissedChanges(filter),
      log: context.log,
    });
  }

  /**
   * asks the server what it supports
   * @returns what the server reports, in the form a session would open with
   * @throws {JsonRpcError} when the server offers no version this client speaks without a session
   */
  public async discover(): Promise<InitializeResult> {
    const result = await this.#send<DiscoverResult>({
      method: 'server/discover',
    }).result;

    const protocolVersion = STATELESS_PROTOCOL_VERSIONS.find((version) =>
      result.supportedVersions.includes(version),
    );

    if (!protocolVersion) {
      throw new JsonRpcError({
        code: MCP_ERROR_CODES.UNSUPPORTED_PROTOCOL_VERSION,
        message: `${this.#context.name} supports none of the protocol versions of this client`,
        data: { supported: result.supportedVersions },
      });
    }

    return {
      protocolVersion,
      capabilities: result.capabilities,
      serverInfo: (result._meta?.[META_KEYS.SERVER_INFO] ?? {
        name: this.#context.name,
        version: 'unknown',
      }) as Implementation,
      ...(result.instructions && { instructions: result.instructions }),
    };
  }

  /**
   * starts listening for changes to the lists the server announces changes of
   * @param capabilities capabilities reported by the server
   */
  public async watchLists(capabilities: ServerCapabilities): Promise<void> {
    const { log, onNotification } = this.#context;

    if (!onNotification) {
      return;
    }

    try {
      await this.#subscription.update((filter) => ({
        ...filter,
        promptsListChanged: capabilities.prompts?.listChanged,
        resourcesListChanged: capabilities.resources?.listChanged,
        toolsListChanged: capabilities.tools?.listChanged,
      }));
    } catch (error) {
      if (error instanceof AuthorizationRequiredError) {
        return; // the stream opens once the user has authorized
      }

      log?.('warn', 'Changes to lists will not be noticed', {
        error: jsonifyError(error),
      });
    }
  }

  /**
   * sends a request in the form the server expects without a session
   * @param request request as a caller within a session states it
   * @returns final result of the request
   * @throws {JsonRpcError} when the request only makes sense within a session
   */
  public async sendRequest(
    request: OutgoingRequest,
  ): Promise<JsonRpcResultData> {
    const { method, params } = request;

    switch (method) {
      case 'logging/setLevel':
        this.#logLevel = params?.level as McpLogLevel;

        return {};
      case 'ping':
        await this.discover();

        return {};
      case 'resources/subscribe':
        await this.#subscribe(params?.uri as string);

        return {};
      case 'resources/unsubscribe':
        await this.#unsubscribe(params?.uri as string);

        return {};
      default:
        if (method.startsWith('tasks/') || params?.task) {
          throw new JsonRpcError({
            code: MCP_ERROR_CODES.METHOD_NOT_FOUND,
            message: 'Tasks need a session, which this server does not keep',
          });
        }

        return completeRequest(request, {
          exchange: async (attempt) =>
            this.#send<JsonRpcResultData>(attempt).result,
          onRequest: this.#context.onRequest,
        });
    }
  }

  /**
   * passes on a notification from the server
   * @param notification notification received from the server
   * @returns true when nobody else needs to see it
   */
  public receive(notification: McpServerNotification): boolean {
    return this.#subscription.receive(notification);
  }

  /** opens the stream that had to wait until the user authorized */
  public resume(): void {
    void this.#subscription.resume();
  }

  /** stops listening to the server */
  public close(): void {
    this.#subscription.close();
  }

  /**
   * sends one request with the metadata of this client
   * @template T the expected result type
   * @param request request without metadata
   * @returns id and pending result of the request
   */
  #send<T>(request: OutgoingRequest): PendingExchange<T> {
    const { method, params } = request;

    return this.#context.send<T>({
      method,
      params: {
        ...params,
        _meta: {
          ...params?._meta,
          ...createRequestMetadata(this.#context, this.#logLevel),
        },
      },
    });
  }

  /**
   * starts listening for updates of a resource
   * @param uri identifies the resource
   * @throws {Error} when the server doesn't announce updates of the resource
   */
  async #subscribe(uri: string): Promise<void> {
    const accepted = await this.#subscription.update((filter) => ({
      ...filter,
      resourceSubscriptions: [
        ...(filter.resourceSubscriptions ?? []).filter((item) => item !== uri),
        uri,
      ],
    }));

    if (accepted.resourceSubscriptions?.includes(uri)) {
      return;
    }

    await this.#unsubscribe(uri);

    throw new Error(
      `${this.#context.name} does not announce updates of ${uri}`,
    );
  }

  /**
   * stops listening for updates of a resource
   * @param uri identifies the resource
   */
  async #unsubscribe(uri: string): Promise<void> {
    await this.#subscription.update((filter) => ({
      ...filter,
      resourceSubscriptions: filter.resourceSubscriptions?.filter(
        (item) => item !== uri,
      ),
    }));
  }

  /**
   * announces every watched item as changed after the stream was down
   * @param filter notifications wanted from the server
   */
  #reportMissedChanges(filter: SubscriptionFilter): void {
    const notifications: McpServerNotification[] = [
      ...(filter.promptsListChanged
        ? [{ method: 'notifications/prompts/list_changed' as const }]
        : []),
      ...(filter.resourcesListChanged
        ? [{ method: 'notifications/resources/list_changed' as const }]
        : []),
      ...(filter.toolsListChanged
        ? [{ method: 'notifications/tools/list_changed' as const }]
        : []),
      ...(filter.resourceSubscriptions ?? []).map((uri) => ({
        method: 'notifications/resources/updated' as const,
        params: { uri },
      })),
    ];

    for (const notification of notifications) {
      void this.#context.onNotification?.(notification);
    }
  }
}

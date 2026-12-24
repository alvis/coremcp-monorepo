import { jsonifyError } from '@coremcp/core';
import { JSONRPC_VERSION } from '@coremcp/protocol';

import { handleConnectionError } from '#connector/error';
import { describeStatus } from '#connector/lifecycle';
import { ServerLink } from '#connector/link';
import { complete, getPrompt, listPrompts } from '#connector/prompts';
import {
  listResources,
  listResourceTemplates,
  readResource,
  subscribeToResource,
  unsubscribeFromResource,
} from '#connector/resources';
import { callTool, listTools, ping, setLogLevel } from '#connector/tools';
import {
  cancel,
  status,
  onClose,
  onMessage,
  connect,
  disconnect,
  resume,
  send,
} from '#constants';

import type { Log } from '@coremcp/core';
import type {
  CancelTaskResult,
  CallToolResult,
  CompleteResult,
  CreateTaskResult,
  GetTaskPayloadResult,
  GetPromptResult,
  GetTaskResult,
  InitializeResult,
  JsonifibleObject,
  JsonRpcMessage,
  JsonRpcNotificationData,
  JsonRpcRequestEnvelope,
  ListTasksResult,
  McpLogLevel,
  Prompt,
  PromptReference,
  ReadResourceResult,
  RequestId,
  Resource,
  ResourceTemplate,
  ResourceTemplateReference,
  TaskMetadata,
  Tool,
} from '@coremcp/protocol';

import type {
  ConnectorInfo,
  McpConnectorParams,
  OnConnect,
  ProtocolMode,
  Status,
  StatusInfo,
} from '#types';

// transport packages import the connector types from here
export type * from '#types';

/** manages connection to a single mcp server */
export abstract class McpConnector {
  /** label identifying this server in logs and lookups */
  #name: string;
  /** starts a new conversation with the server */
  readonly #createLink: (protocol?: ProtocolMode) => ServerLink;
  /** conversation over the current or upcoming connection */
  #link: ServerLink;
  /** connection being opened or already open */
  #connection?: Promise<InitializeResult>;
  /** what the server reported about itself when connecting */
  #server: InitializeResult | null = null;
  /** optional logger for debugging */
  #log?: Log;
  /** callback when connection is established */
  #onConnect?: OnConnect;

  protected [status]: Status = 'disconnected';

  /**
   * creates a new client server instance
   * @param params configuration object for the connector
   * @param params.name label identifying this server in logs and lookups
   * @param params.clientInfo client implementation details
   * @param params.capabilities client supported capabilities
   * @param params.protocol optional generation of the protocol to speak
   * @param params.discoveryTimeout optional patience before trying an older protocol
   * @param params.sessionStore optional session store for persistence
   * @param params.log optional logger for debugging
   * @param params.onRequest optional handler for server-to-client requests
   * @param params.onNotification optional handler for server notifications
   */
  constructor(params: McpConnectorParams) {
    this.#name = params.name;
    this.#log = params.log;
    this.#onConnect = params.onConnect;
    this.#createLink = (protocol = params.protocol) =>
      new ServerLink(
        { ...params, protocol },
        {
          send: async (message) => this[send](message),
          cancel: async (id, reason) => this[cancel](id, reason),
        },
      );
    this.#link = this.#createLink();
  }

  /** unified connector information */
  public get info(): ConnectorInfo {
    return {
      name: this.#name,
      serverInfo: this.#server?.serverInfo ?? null,
      capabilities: this.#server?.capabilities ?? null,
      protocolVersion: this.#server?.protocolVersion ?? null,
      isConnected: this[status] === 'connected',
      log: this.#log,
    };
  }

  /** gets current transport status information */
  public get status(): StatusInfo {
    return describeStatus(this[status], this.constructor.name);
  }

  /**
   * cleanup method called when using 'using' declarations
   * note: signal listener cleanup is disabled as client may run in browser environments
   */
  public [Symbol.dispose](): void {
    // Signal listener cleanup intentionally disabled for browser compatibility
  }

  /**
   * establishes connection to the server and agrees on a protocol version
   * @returns what the server reported about itself
   */
  public async connect(): Promise<InitializeResult> {
    if (this.#connection && this[status] !== 'disconnected') {
      this.#log?.(
        'warn',
        'Another active connection is on the way, ignoring connect request',
      );

      return this.#connection;
    }

    this.#connection = this.#open();

    return this.#connection;
  }

  /** disconnects from the server and cleans up resources */
  public async disconnect(): Promise<void> {
    if (this[status] === 'disconnected') {
      this.#log?.(
        'warn',
        `${this.#name} is not connected, ignoring stop request`,
      );

      return;
    }

    if (this[status] === 'connecting') {
      this.#link.close(
        new Error('Disconnection initiated while connection was in progress'),
      );
    }

    this.#log?.('debug', `Disconnecting ${this.#name}`);
    await this[disconnect]();
    this.#link.close(new Error(`Disconnected from ${this.#name}`));
    this.#server = null;
    this[status] = 'disconnected';
    this.#log?.('info', `Disconnected ${this.#name} successfully`);
  }

  /**
   * sends a request to the server and waits for response
   * @template T the expected response type
   * @param request json-rpc request object
   * @returns promise resolving to response result
   * @throws {Error} if not connected or request fails
   */
  public async sendRequest<T = unknown>(
    request: Pick<JsonRpcRequestEnvelope, 'method' | 'params'>,
  ): Promise<T> {
    if (this[status] !== 'connected') {
      throw new Error(`Cannot send request to ${this.#name}: not connected`);
    }

    return this.#link.request<T>(request);
  }

  /**
   * requests autocompletion for prompt or resource arguments
   * @param ref reference to the prompt or resource template
   * @param argument argument to autocomplete
   * @param argument.name name of the argument to complete
   * @param argument.value partial value to complete from
   * @returns completion suggestions
   */
  public async complete(
    ref: PromptReference | ResourceTemplateReference,
    argument: { name: string; value: string },
  ): Promise<CompleteResult> {
    return complete(this.sendRequest.bind(this), ref, argument);
  }

  /**
   * retrieves a specific prompt by name with optional arguments
   * @param name name of the prompt to retrieve
   * @param args optional arguments to pass to the prompt
   * @returns prompt content and metadata
   */
  public async getPrompt(
    name: string,
    args?: Record<string, string>,
  ): Promise<GetPromptResult> {
    return getPrompt(this.sendRequest.bind(this), name, args);
  }

  /**
   * lists all prompts available from this server
   * @returns array of all available prompts
   */
  public async listPrompts(): Promise<Prompt[]> {
    return listPrompts(this.sendRequest.bind(this));
  }

  /**
   * reads the content of a specific resource by uri
   * @param uri unique identifier for the resource
   * @returns resource content and metadata
   */
  public async readResource(uri: string): Promise<ReadResourceResult> {
    return readResource(this.sendRequest.bind(this), uri);
  }

  /**
   * lists all resources available from this server
   * @returns array of all available resources
   */
  public async listResources(): Promise<Resource[]> {
    return listResources(this.sendRequest.bind(this));
  }

  /**
   * lists all resource templates available from this server
   * @returns array of all available resource templates
   */
  public async listResourceTemplates(): Promise<ResourceTemplate[]> {
    return listResourceTemplates(this.sendRequest.bind(this));
  }

  /**
   * lists all tools available from this server
   * @returns array of all available tools
   */
  public async listTools(): Promise<Tool[]> {
    return listTools(this.sendRequest.bind(this));
  }

  /**
   * sets the logging level for this server
   * @param level desired log level (error, warn, info, debug)
   */
  public async setLogLevel(level: McpLogLevel): Promise<void> {
    await setLogLevel(this.sendRequest.bind(this), level);
  }

  /**
   * calls a tool on this server
   * @param name name of the tool to invoke
   * @param args optional arguments to pass to the tool
   * @param task optional metadata asking the server to run the call as a task
   * @returns tool execution result
   */
  public async callTool(
    name: string,
    args?: JsonifibleObject,
    task?: TaskMetadata,
  ): Promise<CallToolResult | CreateTaskResult> {
    return callTool(this.sendRequest.bind(this), {
      name,
      arguments: args,
      ...(task && { task }),
    });
  }

  /**
   * retrieves the current state of a task
   * @param taskId unique identifier for the task
   * @returns task state reported by the server
   */
  public async getTask(taskId: string): Promise<GetTaskResult> {
    return this.sendRequest<GetTaskResult>({
      method: 'tasks/get',
      params: { taskId },
    });
  }

  /**
   * retrieves the final payload of a completed task
   * @param taskId unique identifier for the task
   * @returns task payload reported by the server
   */
  public async getTaskResult(taskId: string): Promise<GetTaskPayloadResult> {
    return this.sendRequest<GetTaskPayloadResult>({
      method: 'tasks/result',
      params: { taskId },
    });
  }

  /**
   * lists tasks available on this server
   * @returns paginated task list
   */
  public async listTasks(): Promise<ListTasksResult> {
    return this.sendRequest<ListTasksResult>({
      method: 'tasks/list',
      params: undefined,
    });
  }

  /**
   * cancels a task on this server
   * @param taskId unique identifier for the task to cancel
   * @returns updated task state
   */
  public async cancelTask(taskId: string): Promise<CancelTaskResult> {
    return this.sendRequest<CancelTaskResult>({
      method: 'tasks/cancel',
      params: { taskId },
    });
  }

  /**
   * subscribes to updates for a specific resource
   * @param uri unique identifier for the resource to subscribe to
   */
  public async subscribeToResource(uri: string): Promise<void> {
    await subscribeToResource(this.sendRequest.bind(this), uri);
  }

  /**
   * unsubscribes from resource updates
   * @param uri unique identifier for the resource to unsubscribe from
   */
  public async unsubscribeFromResource(uri: string): Promise<void> {
    await unsubscribeFromResource(this.sendRequest.bind(this), uri);
  }

  /** sends a ping request to check server health */
  public async ping(): Promise<void> {
    await ping(this.sendRequest.bind(this));
  }

  /**
   * sends a notification to the server without expecting a response
   * @param method notification method name
   * @param params json-rpc notification object
   * @throws {Error} if not connected
   */
  public async sendNotification(
    method: `notifications/${string}`,
    params?: JsonRpcNotificationData,
  ): Promise<void> {
    if (this[status] !== 'connected') {
      throw new Error(
        `Cannot send notification to ${this.#name}: not connected`,
      );
    }

    await this.#link.notify(method, params);
  }

  /**
   * opens the transport and introduces the client to the server
   * @returns what the server reported about itself
   */
  async #open(): Promise<InitializeResult> {
    try {
      this.#log?.('debug', `Connecting to ${this.#name}`);
      this[status] = 'connecting';

      const { link, server } = await this.#introduce();

      this.#server = server;
      this[status] = 'connected';
      this.#log?.('info', `Successfully connected to ${this.#name}`);
      this.#onConnect?.();

      // best effort: suppress rejections from post-disconnect transport errors
      void link.start(server).catch(() => undefined);

      return server;
    } catch (exception) {
      await this[disconnect]().catch((error: unknown) => {
        this.#log?.('warn', `Failed to clean up after ${this.#name}`, {
          error: jsonifyError(error),
        });
      });
      handleConnectionError(exception, {
        log: this.#log,
        name: this.#name,
        onDisconnect: () => {
          this[status] = 'disconnected';
        },
      });
    }
  }

  /**
   * opens the transport and agrees on a protocol version over it
   * @param protocol generation of the protocol to speak instead of the configured one
   * @returns conversation with the server and what the server reported about itself
   */
  async #introduce(
    protocol?: ProtocolMode,
  ): Promise<{ link: ServerLink; server: InitializeResult }> {
    const link = this.#createLink(protocol);
    this.#link = link;
    await this[connect]();

    try {
      return { link, server: await link.open() };
    } catch (exception) {
      if (!link.canRetryWithSession) {
        throw exception;
      }
    }

    // some servers exit when the first message doesn't open a session
    this.#log?.('debug', `${this.#name} went away, trying a session instead`);
    this[status] = 'connecting';

    return this.#introduce('session');
  }

  /**
   * handles incoming messages from the server
   * @param message json-rpc message received from server
   */
  protected async [onMessage](message: JsonRpcMessage): Promise<void> {
    await this.#link.receive(message);
  }

  /**
   * handles a transport that closed without being asked to
   * @param reason passed to every request still waiting for an answer
   */
  protected [onClose](reason: Error): void {
    this.#link.lose(reason);
    this[status] = 'disconnected';
  }

  /** picks up what had to wait until the user authorized */
  protected [resume](): void {
    this.#link.resume();
  }

  /**
   * tells the server that a request is no longer needed
   * @param id id of the request to give up on
   * @param reason optional explanation for the server
   */
  protected async [cancel](id: RequestId, reason?: string): Promise<void> {
    await this[send]({
      jsonrpc: JSONRPC_VERSION,
      method: 'notifications/cancelled',
      params: { requestId: id, reason },
    });
  }

  protected abstract [connect](): Promise<void>;
  protected abstract [disconnect](): Promise<void>;
  protected abstract [send](message: JsonRpcMessage): Promise<void>;
}

export { AuthorizationRequiredError } from '#connector/error';

export {
  cancel,
  status,
  onClose,
  onMessage,
  connect,
  disconnect,
  resume,
  send,
} from '#constants';

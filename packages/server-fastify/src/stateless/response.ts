/**
 * response to a single request, as json or as a stream
 * @module
 */

import { MCP_ERROR_CODES } from '@coremcp/protocol';

import { HTTP_BAD_REQUEST, HTTP_NOT_FOUND, HTTP_OK } from '#constants/http';
import { MS_PER_SECOND } from '#constants/time';

import type { OutgoingHttpHeaders } from 'node:http';

import type { JsonRpcMessage } from '@coremcp/protocol';
import type { FastifyReply } from 'fastify';

/** seconds between two signs of life on a stream, below usual proxy timeouts */
const KEEP_ALIVE_INTERVAL = 15;

/** status of responses the protocol defines one for, others are sent with 200 */
const ERROR_STATUS: Readonly<Record<number, number>> = {
  [MCP_ERROR_CODES.METHOD_NOT_FOUND]: HTTP_NOT_FOUND,
  [MCP_ERROR_CODES.HEADER_MISMATCH]: HTTP_BAD_REQUEST,
  [MCP_ERROR_CODES.MISSING_CLIENT_CAPABILITY]: HTTP_BAD_REQUEST,
  [MCP_ERROR_CODES.UNSUPPORTED_PROTOCOL_VERSION]: HTTP_BAD_REQUEST,
};

/**
 * sends the messages about one request
 *
 * the first message decides on the form of the response. a request answered
 * right away gets plain json, and with it a meaningful status. a
 * notification ahead of the response opens a stream.
 */
export class RequestResponse {
  #reply: FastifyReply;
  #acceptsStream: boolean;
  #closing: AbortSignal;
  #isStreaming = false;
  #keepAlive?: NodeJS.Timeout;
  #controller = new AbortController();

  /**
   * creates the response to one request
   * @param reply fastify reply to respond with
   * @param conditions what the form of the response depends on
   * @param conditions.acceptsStream whether the client can read a stream
   * @param conditions.closing aborted once the http server stops taking requests
   */
  constructor(
    reply: FastifyReply,
    {
      acceptsStream,
      closing,
    }: { acceptsStream: boolean; closing: AbortSignal },
  ) {
    this.#reply = reply;
    this.#acceptsStream = acceptsStream;
    this.#closing = closing;

    // closing the connection is how a client cancels its request
    if (reply.raw.destroyed) {
      this.#controller.abort();
    } else {
      reply.raw.once('close', () => this.#handleClose());
    }
  }

  /** aborted when the client closes the connection before the end */
  public get signal(): AbortSignal {
    return this.#controller.signal;
  }

  /**
   * sends a message about the request
   * @param message notification or the final response
   */
  public async write(message: JsonRpcMessage): Promise<void> {
    if (message.id === undefined) {
      this.#notify(message);
    } else {
      await this.#respond(message);
    }
  }

  /** cancels the request when the connection closes before its response */
  #handleClose(): void {
    clearInterval(this.#keepAlive);

    if (!this.#reply.raw.writableEnded) {
      this.#controller.abort();
    }
  }

  /**
   * sends a notification, unless the client can only read a single object
   * @param message notification to send
   */
  #notify(message: JsonRpcMessage): void {
    if (!this.#acceptsStream) {
      return;
    }

    this.#openStream();
    this.#writeEvent(message);
  }

  /**
   * sends the final response and ends the exchange
   * @param message response to send
   */
  async #respond(message: JsonRpcMessage): Promise<void> {
    if (!this.#isStreaming) {
      const status = message.error && ERROR_STATUS[message.error.code];

      void this.#reply.code(status ?? HTTP_OK).send(message);

      return;
    }

    clearInterval(this.#keepAlive);
    this.#writeEvent(message);

    // nothing ends a connection that is gone already
    if (this.#reply.raw.destroyed) {
      return;
    }

    await new Promise<void>((resolve) => {
      this.#reply.raw.once('close', resolve);
      this.#reply.raw.end(resolve);
    });

    // kept alive, the connection would delay the shutdown
    if (this.#closing.aborted) {
      this.#reply.request.socket.end();
    }
  }

  /** turns the response into a stream, if it is not one already */
  #openStream(): void {
    if (this.#isStreaming || this.#reply.raw.destroyed) {
      return;
    }

    this.#isStreaming = true;
    this.#reply.hijack();
    this.#reply.raw.writeHead(HTTP_OK, {
      // taking over the connection skips headers set so far, such as cors
      ...(this.#reply.getHeaders() as OutgoingHttpHeaders),
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      'connection': 'keep-alive',
      // tells proxies such as nginx not to hold events back
      'x-accel-buffering': 'no',
    });
    this.#keepAlive = setInterval(
      () => this.#writeRaw(':\n\n'),
      KEEP_ALIVE_INTERVAL * MS_PER_SECOND,
    ).unref();
  }

  /**
   * writes a message to the stream
   * @param message message to write
   */
  #writeEvent(message: JsonRpcMessage): void {
    this.#writeRaw(`data: ${JSON.stringify(message)}\n\n`);
  }

  /**
   * writes to the stream while the connection is open
   * @param text text in the format of server-sent events
   */
  #writeRaw(text: string): void {
    const { writable, destroyed } = this.#reply.raw;

    if (writable && !destroyed) {
      this.#reply.raw.write(text);
    }
  }
}

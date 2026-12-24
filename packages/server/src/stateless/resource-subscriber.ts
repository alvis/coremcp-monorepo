/**
 * asks the server's handlers about the resources a stream reports on
 * @module
 */

import { jsonifyError } from '@coremcp/core';

import type { Log } from '@coremcp/core';
import type { RequestId } from '@coremcp/protocol';

import type { RequestContext, ServerRequestHandler } from '#types';

/** what asking the handlers depends on */
export interface ResourceSubscriberContext {
  /** id of the request that opened the stream */
  id: RequestId;
  /** handlers deciding about each resource */
  handlers: Pick<ServerRequestHandler, 'subscribe' | 'unsubscribe'>;
  /** creates what a handler gets to know about the request */
  createContext: (abort: AbortSignal) => RequestContext;
  /** optional logger */
  log?: Log;
}

/** subscribes to resources for as long as a stream is open */
export class ResourceSubscriber {
  readonly #context: ResourceSubscriberContext;
  readonly #subscribed: string[] = [];

  /**
   * prepares subscribing without contacting any handler
   * @param context handlers to ask, and on whose behalf
   */
  constructor(context: ResourceSubscriberContext) {
    this.#context = context;
  }

  /**
   * subscribes to every resource the handlers agree to
   * @param uris resources the client asked for
   * @param signal aborted when nobody waits for the outcome any more
   * @returns resources the client may hear about
   */
  public async subscribe(
    uris: string[],
    signal: AbortSignal,
  ): Promise<string[]> {
    const { id, handlers, createContext, log } = this.#context;
    const context = createContext(signal);

    await Promise.all(
      [...new Set(uris)].map(async (uri) => {
        try {
          await handlers.subscribe({ uri }, context);
          this.#subscribed.push(uri);
        } catch (exception) {
          log?.('info', `refused to subscribe to ${uri}`, {
            id,
            error: jsonifyError(exception),
          });
        }
      }),
    );

    return this.#subscribed;
  }

  /** lets go of every resource, which the client can't cancel any more */
  public async release(): Promise<void> {
    const { id, handlers, createContext, log } = this.#context;
    const context = createContext(new AbortController().signal);

    await Promise.all(
      this.#subscribed.map(async (uri) => {
        try {
          await handlers.unsubscribe({ uri }, context);
        } catch (exception) {
          log?.('error', `failed to unsubscribe from ${uri}`, {
            id,
            error: jsonifyError(exception),
          });
        }
      }),
    );
  }
}

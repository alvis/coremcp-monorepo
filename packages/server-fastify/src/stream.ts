/**
 * end of a response that was written to the connection directly
 * @module
 */

import type { FastifyReply } from 'fastify';

/**
 * ends a stream, and its connection too when the server is stopping
 * @param reply hijacked fastify reply that carries the stream
 * @param closing aborted once the http server stops taking requests
 */
export async function endStream(
  reply: FastifyReply,
  closing: AbortSignal,
): Promise<void> {
  // nothing ends a connection that is gone already
  if (reply.raw.destroyed) {
    return;
  }

  await new Promise<void>((resolve) => {
    reply.raw.once('close', resolve);
    reply.raw.end(resolve);
  });

  // kept alive, the connection would delay the shutdown
  if (closing.aborted) {
    reply.request.socket.end();
  }
}

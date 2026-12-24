import { REQUEST_HEADERS } from '@coremcp/protocol';

import { HTTP_OK } from '#constants/http';

import type { FastifyInstance, FastifyRequest } from 'fastify';

/** headers any client may send */
const ALLOWED_HEADERS = [
  'Content-Type',
  'Accept',
  'Mcp-Session-Id',
  'Mcp-Protocol-Version',
  'Mcp-Method',
  'Mcp-Name',
  'Authorization',
];

/** name of a header carrying a tool parameter */
const PARAMETER_HEADER = new RegExp(
  `^${REQUEST_HEADERS.PARAMETER_PREFIX}[\\w!#$%&'*+.^\`|~-]+$`,
  'i',
);

/**
 * finds the tool parameters a browser wants to send as headers
 *
 * their names depend on the tools, so they cannot be listed in advance.
 * @param request preflight request naming the headers
 * @returns headers carrying tool parameters
 */
function getParameterHeaders(request: FastifyRequest): string[] {
  const requested = request.headers['access-control-request-headers'] ?? '';

  return requested
    .split(',')
    .map((header) => header.trim())
    .filter((header) => PARAMETER_HEADER.test(header));
}

/**
 * configures cors headers for cross-origin mcp requests
 * @param server the fastify server instance to configure
 */
export function setupCORS(server: FastifyInstance): void {
  server.addHook('preHandler', async (request, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    reply.header(
      'Access-Control-Allow-Headers',
      [...ALLOWED_HEADERS, ...getParameterHeaders(request)].join(', '),
    );

    if (request.method === 'OPTIONS') {
      reply.code(HTTP_OK).send();
    }
  });
}

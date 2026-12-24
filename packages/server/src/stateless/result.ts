/**
 * fields every result carries since mcp 2026-07-28
 * @module
 */

import { JsonRpcError, MCP_ERROR_CODES, META_KEYS } from '@coremcp/protocol';

import type {
  CacheHint,
  ClientCapabilities,
  Implementation,
  InputRequest,
  InputRequiredResult,
  JsonRpcResultData,
} from '@coremcp/protocol';

/** hint for results that must be fetched again and never shared */
const NO_CACHE: CacheHint = { ttlMs: 0, cacheScope: 'private' };

/** methods whose results describe the server and follow its caching hint */
const CATALOG_METHODS: ReadonlySet<string> = new Set([
  'server/discover',
  'tools/list',
  'prompts/list',
  'resources/list',
  'resources/templates/list',
]);

/** methods that may answer with a request for more input */
const INPUT_METHODS: ReadonlySet<string> = new Set([
  'tools/call',
  'prompts/get',
  'resources/read',
]);

/** who answers, for whom, and how long catalog results stay fresh */
export interface ResultContext {
  /** method the result answers */
  method: string;
  /** capabilities the client offered for the request */
  clientCapabilities: ClientCapabilities;
  /** name and version of this server */
  serverInfo: Implementation;
  /** caching hint for results that describe the server */
  cacheHint?: CacheHint;
}

/**
 * tells results that ask for more input from finished ones
 * @param result result returned by a handler
 * @returns whether the client has to repeat its request with more input
 */
export function isInputRequired(
  result: JsonRpcResultData,
): result is InputRequiredResult {
  return result.resultType === 'input_required';
}

/**
 * adds the fields a client expects on every result
 *
 * whatever the handler set itself is kept, so a handler can give its own
 * caching hint.
 * @param result result returned by a handler
 * @param context who answers and for whom
 * @returns result ready to be sent
 * @throws {JsonRpcError} when the client cannot provide the input a handler asks for
 */
export function finalizeResult(
  result: JsonRpcResultData,
  context: ResultContext,
): JsonRpcResultData {
  const { method, serverInfo, cacheHint = NO_CACHE } = context;
  const _meta = { [META_KEYS.SERVER_INFO]: serverInfo, ...result._meta };

  if (isInputRequired(result)) {
    assertInputRequest(result, context);

    return { ...result, _meta };
  }

  return {
    resultType: 'complete',
    ...(CATALOG_METHODS.has(method) && cacheHint),
    ...(method === 'resources/read' && NO_CACHE),
    ...result,
    _meta,
  };
}

/**
 * asserts that a client can act on a request for more input
 * @param result request for input returned by a handler
 * @param context who answers and for whom
 */
function assertInputRequest(
  result: InputRequiredResult,
  context: ResultContext,
): void {
  const { method, clientCapabilities } = context;

  if (!INPUT_METHODS.has(method)) {
    throw new Error(`${method} cannot ask the client for input`);
  }

  if (!result.inputRequests && result.requestState === undefined) {
    throw new Error('A request for input needs inputRequests or requestState');
  }

  const missing = Object.values(result.inputRequests ?? {})
    .map((request) => findMissingCapability(request, clientCapabilities))
    .filter((capability) => capability !== undefined);

  if (missing.length > 0) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.MISSING_CLIENT_CAPABILITY,
      message: 'Client does not support the input this request needs',
      data: { requiredCapabilities: mergeCapabilities(missing) },
    });
  }
}

/**
 * finds the capability a client lacks to answer an input request
 * @param request input the server wants
 * @param capabilities capabilities the client offered
 * @returns capability the client did not declare, if any
 */
function findMissingCapability(
  request: InputRequest,
  capabilities: ClientCapabilities,
): ClientCapabilities | undefined {
  switch (request.method) {
    case 'elicitation/create':
      return findMissingElicitation(request, capabilities);
    case 'sampling/createMessage': {
      if (request.params.tools && !capabilities.sampling?.tools) {
        return { sampling: { tools: {} } };
      }

      return capabilities.sampling ? undefined : { sampling: {} };
    }
    default:
      return capabilities.roots ? undefined : { roots: {} };
  }
}

/**
 * finds the elicitation mode a client lacks
 * @param request question the server wants to ask
 * @param capabilities capabilities the client offered
 * @returns capability the client did not declare, if any
 */
function findMissingElicitation(
  request: Extract<InputRequest, { method: 'elicitation/create' }>,
  capabilities: ClientCapabilities,
): ClientCapabilities | undefined {
  const { elicitation } = capabilities;

  if (request.params.mode === 'url') {
    return elicitation?.url ? undefined : { elicitation: { url: {} } };
  }

  // a client declaring neither mode supports forms
  return elicitation && (elicitation.form ?? !elicitation.url)
    ? undefined
    : { elicitation: { form: {} } };
}

/**
 * merges what several input requests need
 * @param capabilities capabilities missing for each request
 * @returns capabilities covering all of the requests
 */
function mergeCapabilities(
  capabilities: ClientCapabilities[],
): ClientCapabilities {
  const merged: ClientCapabilities = {};

  for (const { elicitation, sampling, roots } of capabilities) {
    if (elicitation) {
      merged.elicitation = { ...merged.elicitation, ...elicitation };
    }
    if (sampling) {
      merged.sampling = { ...merged.sampling, ...sampling };
    }
    if (roots) {
      merged.roots = roots;
    }
  }

  return merged;
}

/** resources of the test server */

import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';

import {
  RED_PIXEL_PNG_BASE64,
  TEST_PROMPTS,
  TEST_RESOURCES,
  TEST_SERVER_INFO,
  TEST_TOOLS,
} from './constants';

import type { Session } from '@coremcp/core';
import type { Resource, ResourceTemplate } from '@coremcp/protocol';
import type { ReadResource, Subscribe, Unsubscribe } from '@coremcp/server';

/** number of spaces each level of the info document is indented by */
const JSON_INDENT = 2;

/** resources announced by the test server, alternating between text and binary */
export const resources: Resource[] = TEST_RESOURCES.map((uri, index) => ({
  uri,
  name: `Resource ${index + 1}`,
  description: `A test resource`,
  mimeType: isText(index + 1) ? 'text/plain' : 'application/octet-stream',
}));

/** resource templates announced by the test server */
export const resourceTemplates: ResourceTemplate[] = [
  {
    name: 'Text Resources',
    description: 'Template for text resources with dynamic ID',
    uriTemplate: 'test://text/{id}',
    mimeType: 'text/plain',
  },
  {
    name: 'Binary Resources',
    description: 'Template for binary resources with dynamic ID',
    uriTemplate: 'test://binary/{id}',
    mimeType: 'image/png',
  },
];

/**
 * handles resource read requests for the test server
 * @param params request parameters
 * @param params.uri the resource URI to read
 * @param context request context
 * @param context.session the current session
 * @returns resource content with metadata
 * @throws {JsonRpcError} when the resource URI is not recognized
 */
export const readResource: ReadResource = async ({ uri }, { session }) => {
  if (uri === 'test://info') {
    return {
      contents: [
        { uri, mimeType: 'application/json', text: describeServer(session) },
      ],
    };
  }

  const [, kind, digits] =
    /^test:\/\/(text|binary|static\/resource)\/(\d+)$/.exec(uri) ?? [];

  if (kind === 'text') {
    return {
      contents: [
        {
          uri,
          mimeType: 'text/plain',
          text: `Text content for resource ${digits}. This is dynamic text resource number ${digits}.`,
        },
      ],
    };
  }

  if (kind === 'binary') {
    return {
      contents: [{ uri, mimeType: 'image/png', blob: RED_PIXEL_PNG_BASE64 }],
    };
  }

  if (kind === undefined) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.RESOURCE_NOT_FOUND,
      message: `Resource not found: ${uri}`,
    });
  }

  const id = Number(digits);

  return {
    contents: [
      isText(id)
        ? {
            uri,
            mimeType: 'text/plain',
            text: `Resource ${id}: This is a plaintext resource`,
          }
        : {
            uri,
            mimeType: 'application/octet-stream',
            blob: RED_PIXEL_PNG_BASE64,
          },
    ],
  };
};

/**
 * handles resource subscription requests
 * @param params request parameters containing resource URI
 * @param params.uri resource URI to subscribe to
 * @param context request context containing session and abort signal
 * @param context.session current session context
 * @returns empty acknowledgement response
 */
export const subscribe: Subscribe = async ({ uri }, { session }) => {
  session.subscribeResource(uri);

  return {};
};

/**
 * handles resource unsubscription requests
 * @param params request parameters containing resource URI
 * @param params.uri resource URI to unsubscribe from
 * @param context request context containing session and abort signal
 * @param context.session current session context
 * @returns empty acknowledgement response
 */
export const unsubscribe: Unsubscribe = async ({ uri }, { session }) => {
  session.unsubscribeResource(uri);

  return {};
};

/**
 * tells which of the static resources hold text
 * @param id number of the resource
 * @returns true for odd numbers, the others are binary
 */
function isText(id: number): boolean {
  return id % 2 === 1;
}

/**
 * describes the test server and what it offers
 * @param session session that asks for it
 * @returns JSON document
 */
function describeServer(session: Session): string {
  return JSON.stringify(
    {
      ...TEST_SERVER_INFO,
      description: 'A comprehensive test server for E2E testing',
      sessionId: session.id,
      tools: TEST_TOOLS,
      prompts: TEST_PROMPTS,
      resources: TEST_RESOURCES,
    },
    undefined,
    JSON_INDENT,
  );
}

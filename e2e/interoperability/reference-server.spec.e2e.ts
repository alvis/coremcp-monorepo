/**
 * tests for the connectors against an official server that needs no session
 *
 * the server is built on the official sdk, so these tests show that both
 * implementations read the specification the same way.
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
 */

import { HttpMcpConnector } from '@coremcp/client-http';
import { StdioConnector } from '@coremcp/client-stdio';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  CLIENT_INFO,
  killServer,
  spawnHttpServer,
  STATELESS_EVERYTHING_SERVER_PATH,
  waitForServer,
} from '../fixtures/index';

import type { ChildProcess } from 'node:child_process';

import type { McpConnector, McpConnectorParams } from '@coremcp/client';

const RESOURCE_URI = 'demo://resource/static/document/architecture.md';

describe('interoperability / reference server', () => {
  let httpServer: { process: ChildProcess; port: number };
  let connector: McpConnector;

  beforeAll(async () => {
    httpServer = await spawnHttpServer(STATELESS_EVERYTHING_SERVER_PATH);
    await waitForServer(`http://localhost:${httpServer.port}/`);
  });

  afterAll(async () => {
    await killServer(httpServer.process);
  });

  afterEach(async () => {
    await connector.disconnect();
  });

  const createHttpConnector = (params: McpConnectorParams): McpConnector =>
    new HttpMcpConnector({
      ...params,
      url: `http://localhost:${httpServer.port}/mcp`,
      oauth: {
        onAuth: vi.fn(),
        redirectUri: 'http://localhost/callback',
        tokenStore: {
          getAccessToken: vi.fn(),
          getRefreshToken: vi.fn(),
          setTokens: vi.fn(),
          getTokenExpiration: vi.fn(),
          clearTokens: vi.fn(),
        },
      },
    });

  const createStdioConnector = (params: McpConnectorParams): McpConnector =>
    new StdioConnector({
      ...params,
      command: process.execPath,
      args: [STATELESS_EVERYTHING_SERVER_PATH, 'stdio'],
    });

  describe.each([
    ['http', createHttpConnector],
    ['stdio', createStdioConnector],
  ])('over %s', (_, createConnector) => {
    const connect = async (
      params: Partial<McpConnectorParams> = {},
    ): Promise<string> => {
      connector = createConnector({
        name: 'reference',
        clientInfo: CLIENT_INFO,
        capabilities: { elicitation: { form: {} } },
        ...params,
      });

      return (await connector.connect()).protocolVersion;
    };

    it('should agree on the version without a session', async () => {
      expect(await connect()).toBe('2026-07-28');
    });

    it('should call a tool and read a resource', async () => {
      await connect();

      const result = await connector.callTool('echo', { message: 'hi' });
      const { contents } = await connector.readResource(RESOURCE_URI);

      expect(result).toMatchObject({
        content: [{ text: expect.stringContaining('hi') }],
      });
      expect(contents).toHaveLength(1);
    });

    it('should call a tool that wants a parameter in a header', async () => {
      await connect();

      // listing the tools first would reveal the header, so this also shows
      // that the connector finds out by itself
      const result = await connector.callTool('get-header-params', {
        region: 'eu-wést',
      });

      expect(result).toMatchObject({
        content: [{ text: expect.stringContaining('eu-wést') }],
      });
    });

    it('should answer a question during a call', async () => {
      const onRequest = vi.fn().mockResolvedValue({
        result: { action: 'accept', content: { name: 'Ada', check: true } },
      });
      await connect({ onRequest });

      const result = await connector.callTool('trigger-elicitation-request');

      expect(onRequest).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ method: 'elicitation/create' }),
      );
      expect(JSON.stringify(result)).toContain('Ada');
    });

    it('should hear about changes', async () => {
      const onNotification = vi.fn().mockResolvedValue(undefined);
      await connect({ onNotification });

      await connector.subscribeToResource(RESOURCE_URI);
      await connector.callTool('trigger-list-changed', { list: 'tools' });
      await connector.callTool('trigger-resource-update', {
        uri: RESOURCE_URI,
      });

      await vi.waitFor(() => {
        expect(onNotification.mock.calls.map(([{ method }]) => method)).toEqual(
          [
            'notifications/tools/list_changed',
            'notifications/resources/updated',
          ],
        );
      });
    });
  });
});

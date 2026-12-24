/**
 * @module spec/oauth/oauth-session
 * @file tests for the authorization of a client, from the challenge to the refreshed token
 */

import { describe, expect, it, vi } from 'vitest';

import { ExternalError } from '#errors';
import { OAuthSession } from '#oauth/oauth-session';

import {
  MOCK_AUTH_SERVER_METADATA,
  MOCK_RESOURCE_METADATA,
  SAMPLE_AUTH_HEADERS,
  TEST_CONSTANTS,
} from '../mocks/fixtures';

import type {
  AuthorizationServerMetadata,
  OAuthClientConfig,
  ProtectedResourceMetadata,
} from '#oauth/types';

const { AUTH_SERVER_URL: ISSUER, CALLBACK_URL } = TEST_CONSTANTS;
const MINUTE = 60_000;

/** what differs from a well-behaved environment */
interface SetupOptions {
  server?: Partial<AuthorizationServerMetadata>;
  resource?: Partial<ProtectedResourceMetadata>;
  client?: Partial<OAuthClientConfig>;
  tokens?: Record<string, unknown>;
}

/**
 * creates a session along with the servers it talks to
 * @param options what differs from a well-behaved environment
 * @returns session, everything it asked for and an answer to its latest question
 */
const setup = (options: SetupOptions = {}) => {
  const { server, resource, client, tokens } = options;
  const documents = new Map<string, () => object>([
    [
      `${ISSUER}/.well-known/oauth-authorization-server`,
      () => ({ ...MOCK_AUTH_SERVER_METADATA, ...server }),
    ],
    [
      TEST_CONSTANTS.RESOURCE_METADATA_URL,
      () => ({ ...MOCK_RESOURCE_METADATA, ...resource }),
    ],
    [
      MOCK_AUTH_SERVER_METADATA.token_endpoint,
      () => ({
        access_token: `access-${grants.length}`,
        refresh_token: `refresh-${grants.length}`,
        expires_in: 3600,
        ...tokens,
      }),
    ],
  ]);
  const grants: Array<Record<string, string>> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (url, init) => {
      if (init?.body) {
        grants.push(
          Object.fromEntries(new URLSearchParams(init.body as string)),
        );
      }

      const document = documents.get(url as string);

      return document
        ? Response.json(document())
        : new Response(null, { status: 404 });
    }),
  );

  const questions: URL[] = [];
  const session = new OAuthSession({
    serverUrl: 'https://mcp.example.com/mcp',
    client: {
      clientId: 'client',
      redirectUri: CALLBACK_URL,
      ...client,
    },
    onAuth: async (url) => {
      questions.push(new URL(url));
    },
  });

  const answer = (parameters?: Record<string, string>) => {
    const url = new URL(CALLBACK_URL);
    const response = {
      state: questions.at(-1)!.searchParams.get('state')!,
      ...(parameters ?? { code: 'code' }),
    };
    url.search = new URLSearchParams(response).toString();

    return url.href;
  };

  return { session, questions, grants, answer };
};

describe('cl:OAuthSession', () => {
  describe('mt:handleChallenge', () => {
    it('should ask with everything the authorization server needs', async () => {
      const { session, questions } = setup();

      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);

      expect(Object.fromEntries(questions[0]!.searchParams)).toEqual({
        client_id: 'client',
        response_type: 'code',
        redirect_uri: CALLBACK_URL,
        code_challenge: expect.any(String),
        code_challenge_method: 'S256',
        state: expect.any(String),
        scope: 'files:read files:write mcp',
        resource: 'https://mcp.example.com',
      });
    });

    it('should ask once for challenges that arrive together', async () => {
      const { session, questions } = setup();

      await Promise.all([
        session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER),
        session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER),
      ]);

      expect(questions).toHaveLength(1);
    });

    it('should find the metadata when the challenge does not name it', async () => {
      const { session, questions } = setup();

      await session.handleChallenge(SAMPLE_AUTH_HEADERS.NO_METADATA);

      expect(questions[0]!.searchParams.get('scope')).toBe('files:read');
    });

    it('should keep earlier scopes when a request needs more', async () => {
      const { session, questions } = setup();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.NO_METADATA);

      await session.handleChallenge(SAMPLE_AUTH_HEADERS.SINGLE_SCOPE);

      expect(questions[1]!.searchParams.get('scope')).toBe('files:read mcp');
    });

    it.each<[string, SetupOptions, string]>([
      [
        'metadata of another issuer',
        { server: { issuer: 'https://honest.example.com' } },
        'belongs to issuer https://honest.example.com',
      ],
      [
        'a resource of another server',
        { resource: { resource: 'https://honest.example.com' } },
        'describes another resource: https://honest.example.com',
      ],
      [
        'a resource beside the server',
        { resource: { resource: 'https://mcp.example.com/mc' } },
        'describes another resource',
      ],
      [
        'a resource that is no URL',
        { resource: { resource: 'mcp.example.com' } },
        'describes another resource',
      ],
      [
        'a server without PKCE',
        { server: { code_challenge_methods_supported: undefined } },
        'does not support PKCE',
      ],
      [
        'an issuer the client is not registered with',
        { client: { issuer: 'https://other.example.com' } },
        'The client is registered with https://other.example.com',
      ],
      [
        'an issuer without HTTPS',
        {
          resource: { authorization_servers: ['http://auth.example.com'] },
        },
        'HTTPS required for authorization server',
      ],
      [
        'an authorization endpoint that is no web page',
        { server: { authorization_endpoint: 'javascript:alert(1)' } },
        'HTTPS required for authorization endpoint',
      ],
      [
        'an authorization endpoint that is a file',
        { server: { authorization_endpoint: 'file:///etc/passwd' } },
        'HTTPS required for authorization endpoint',
      ],
      [
        'a token endpoint without HTTPS',
        { server: { token_endpoint: 'http://auth.example.com/token' } },
        'HTTPS required for token endpoint',
      ],
      ['a missing client ID', { client: { clientId: undefined } }, 'client ID'],
    ])('should refuse %s', async (_, options, message) => {
      const { session, questions } = setup(options);

      await expect(
        session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER),
      ).rejects.toThrow(message);

      expect(questions).toEqual([]);
    });

    it('should not carry its client ID over to a new authorization server', async () => {
      const resource = { authorization_servers: [ISSUER as string] };
      const { session, questions } = setup({ resource });
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);

      resource.authorization_servers = ['https://new.example.com'];

      await expect(
        session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER),
      ).rejects.toThrow(`The client is registered with ${ISSUER}`);
      expect(questions).toHaveLength(1);
    });
  });

  describe('mt:submitResponse', () => {
    it('should exchange the code for a token made for the server', async () => {
      const { session, answer, grants } = setup();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);

      const tokens = await session.submitResponse(answer());

      expect(tokens).toEqual({
        accessToken: 'access-1',
        refreshToken: 'refresh-1',
      });
      expect(grants).toEqual([
        {
          grant_type: 'authorization_code',
          code: 'code',
          redirect_uri: CALLBACK_URL,
          client_id: 'client',
          code_verifier: expect.any(String),
          resource: 'https://mcp.example.com',
        },
      ]);
      expect(await session.getToken()).toBe('access-1');
    });

    it('should accept the answer to an earlier question', async () => {
      const { session, answer } = setup();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);
      const earlier = answer();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);

      await expect(session.submitResponse(earlier)).resolves.toMatchObject({
        accessToken: 'access-1',
      });
    });

    it('should accept an answer only once', async () => {
      const { session, answer } = setup();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);
      await session.submitResponse(answer());

      await expect(session.submitResponse(answer())).rejects.toThrow(
        'does not belong to a pending authorization request',
      );
    });

    it.each([
      ['promised and matching', true, ISSUER],
      ['matching without a promise', undefined, ISSUER],
      ['absent without a promise', undefined, undefined],
    ])('should accept an issuer that is %s', async (_, isPromised, iss) => {
      const { session, answer, grants } = setup({
        server: { authorization_response_iss_parameter_supported: isPromised },
      });
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);

      await session.submitResponse(
        answer({ code: 'code', ...(iss && { iss }) }),
      );

      expect(grants).toHaveLength(1);
    });

    it.each([
      ['promised but absent', true, undefined],
      ['somebody else', true, 'https://attacker.example.com'],
      [
        'somebody else without a promise',
        undefined,
        'https://attacker.example',
      ],
      ['equal only after normalization', true, `${ISSUER}/`],
    ])('should refuse an issuer that is %s', async (_, isPromised, iss) => {
      const { session, answer, grants } = setup({
        server: { authorization_response_iss_parameter_supported: isPromised },
      });
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);

      await expect(
        session.submitResponse(answer({ code: 'code', ...(iss && { iss }) })),
      ).rejects.toThrow(`Authorization response does not come from ${ISSUER}`);

      expect(grants).toEqual([]);
    });

    it('should not repeat what an unknown server reports', async () => {
      const { session, answer } = setup();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);
      const response = answer({
        error: 'access_denied',
        error_description: 'call this number',
        iss: 'https://attacker.example.com',
      });

      await expect(session.submitResponse(response)).rejects.toThrow(
        new ExternalError(
          `Authorization response does not come from ${ISSUER}`,
        ),
      );
    });

    it.each<[string, Record<string, string>, string]>([
      [
        'an error',
        { error: 'access_denied' },
        'Authorization failed: access_denied',
      ],
      [
        'an explained error',
        { error: 'access_denied', error_description: 'not today' },
        'Authorization failed: access_denied (not today)',
      ],
      ['nothing', {}, 'Authorization response contains no code'],
    ])('should report %s', async (_, parameters, message) => {
      const { session, answer } = setup();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);

      await expect(session.submitResponse(answer(parameters))).rejects.toThrow(
        new ExternalError(message),
      );
    });
  });

  describe('mt:getToken', () => {
    it('should have no token before the user authorizes', async () => {
      const { session } = setup();

      expect(await session.getToken()).toBeUndefined();
    });

    it('should refresh with the latest refresh token', async () => {
      vi.useFakeTimers();
      const { session, answer, grants } = setup();
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);
      await session.submitResponse(answer());

      vi.advanceTimersByTime(56 * MINUTE);
      const second = await Promise.all([
        session.getToken(),
        session.getToken(),
      ]);
      vi.advanceTimersByTime(56 * MINUTE);
      const third = await session.getToken();
      vi.useRealTimers();

      expect(second).toEqual(['access-2', 'access-2']);
      expect(third).toBe('access-3');
      expect(grants.slice(1)).toEqual([
        {
          grant_type: 'refresh_token',
          refresh_token: 'refresh-1',
          client_id: 'client',
          resource: 'https://mcp.example.com',
        },
        expect.objectContaining({ refresh_token: 'refresh-2' }),
      ]);
    });

    it('should keep a refresh token the server does not replace', async () => {
      vi.useFakeTimers();
      const tokens: Record<string, unknown> = {};
      const { session, answer, grants } = setup({ tokens });
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);
      await session.submitResponse(answer());

      tokens.refresh_token = undefined;
      vi.advanceTimersByTime(56 * MINUTE);
      await session.getToken();
      vi.advanceTimersByTime(56 * MINUTE);
      const token = await session.getToken();
      vi.useRealTimers();

      expect(token).toBe('access-3');
      expect(grants.at(-1)).toMatchObject({ refresh_token: 'refresh-1' });
    });

    it('should use a token until it expires when it cannot be refreshed', async () => {
      vi.useFakeTimers();
      const { session, answer } = setup({
        tokens: { refresh_token: undefined },
      });
      await session.handleChallenge(SAMPLE_AUTH_HEADERS.BASIC_BEARER);
      await session.submitResponse(answer());

      vi.advanceTimersByTime(56 * MINUTE);
      const lastMinutes = await session.getToken();
      vi.advanceTimersByTime(4 * MINUTE);
      const expired = await session.getToken();
      vi.useRealTimers();

      expect(lastMinutes).toBe('access-1');
      expect(expired).toBeUndefined();
    });
  });
});

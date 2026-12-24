import { describe, expect, it } from 'vitest';

import { describeExchange } from '../../../src/features/home/components/Translator.helpers';
import { RECORDINGS } from '../../../src/features/home/data/recordings';
import { VERSIONS } from '../../../src/features/home/data/versions';

import type { Version } from '../../../src/features/home/data/versions';

/** versions in which a tool can ask the person a question */
const ASKING: Version[] = ['2025-06-18', '2025-11-25', '2026-07-28'];

const PAIRS = VERSIONS.flatMap((agent) =>
  VERSIONS.map((server) => ({ agent, server })),
);

describe('fn:describeExchange', () => {
  it.each(PAIRS)(
    'should show every recorded message between $agent and $server',
    ({ agent, server }) => {
      const recording = RECORDINGS[agent][server];

      const { steps } = describeExchange(agent, server, recording);

      expect(steps.map(({ agentMessage }) => agentMessage)).toEqual(
        recording.agent,
      );
      expect(steps.map(({ serverMessage }) => serverMessage)).toEqual(
        recording.server,
      );
    },
  );

  it.each(PAIRS)(
    'should include a question between $agent and $server only when both can ask',
    ({ agent, server }) => {
      const expected = ASKING.includes(agent) && ASKING.includes(server);

      const { steps } = describeExchange(
        agent,
        server,
        RECORDINGS[agent][server],
      );

      expect(steps.some(({ isQuestion }) => isQuestion)).toBe(expected);
    },
  );

  it('should tell apart the two ways of asking', () => {
    const { steps, note } = describeExchange(
      '2025-06-18',
      '2026-07-28',
      RECORDINGS['2025-06-18']['2026-07-28'],
    );

    expect(steps[1]).toMatchObject({
      agentTitle: 'The server interrupts with a question',
      serverTitle: 'It ends the call early, to ask',
    });
    expect(note).toContain('Neither had to change.');
  });
});

describe('const:RECORDINGS', () => {
  it.each(PAIRS)(
    'should return the answer of the $server server to the $agent agent',
    ({ agent, server }) => {
      const recording = RECORDINGS[agent][server];

      expect(recording.agent.at(-1)).toContain(server);
      expect(recording.server.at(-1)).toContain(server);
    },
  );
});

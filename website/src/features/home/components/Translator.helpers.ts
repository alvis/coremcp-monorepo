import type { Recording } from '../data/recordings';
import type { Version } from '../data/versions';

/** one message of a call, as both sides saw it */
export interface ExchangeStep {
  name: string;
  agentTitle: string;
  agentMessage: string;
  serverTitle: string;
  serverMessage: string;
  /** whether the message is part of a question to the person */
  isQuestion: boolean;
  /** whether the message travels from the server back to the agent */
  isReturning: boolean;
}

/** a recorded call told in plain words */
export interface Exchange {
  steps: ExchangeStep[];
  note: string;
}

/** a step before the recorded messages are filled in */
type StepOutline = Omit<ExchangeStep, 'agentMessage' | 'serverMessage'>;

/** the version that asks a question by ending the call instead of interrupting it */
const ASKS_BY_ENDING: Version = '2026-07-28';

/** how many messages a call takes when the server stops to ask a question */
const QUESTION_MESSAGES = 4;

/**
 * explains a recorded call between two versions
 * @param agent the version the agent speaks
 * @param server the version the tool's server speaks
 * @param recording the messages each side saw
 * @returns the messages with a title for each side, and a note on what to look for
 */
export function describeExchange(
  agent: Version,
  server: Version,
  recording: Recording,
): Exchange {
  const hasQuestion = recording.agent.length === QUESTION_MESSAGES;
  const outlines = hasQuestion
    ? outlineQuestion(agent === ASKS_BY_ENDING, server === ASKS_BY_ENDING)
    : outlineCall();

  return {
    steps: outlines.map((outline, position) => ({
      ...outline,
      agentMessage: recording.agent[position]!,
      serverMessage: recording.server[position]!,
    })),
    note: hasQuestion
      ? describeQuestion(agent, server)
      : 'Versions before 2025-06-18 have no way to ask the person a question, so this pair only makes a call. Ids and metadata are left out.',
  };
}

/**
 * lists the steps of a call without a question
 * @returns the call and its result
 */
function outlineCall(): [call: StepOutline, result: StepOutline] {
  return [
    {
      name: 'Call',
      agentTitle: 'It calls the tool',
      serverTitle: 'The call arrives',
      isQuestion: false,
      isReturning: false,
    },
    {
      name: 'Result',
      agentTitle: 'It gets the result',
      serverTitle: 'It finishes the job',
      isQuestion: false,
      isReturning: true,
    },
  ];
}

/**
 * lists the steps of a call in which the tool asks the person something
 * @param agentCallsAgain whether the agent answers by making the call again
 * @param serverEndsCall whether the server asks by ending the call
 * @returns the call, the question, the answer and the result
 */
function outlineQuestion(
  agentCallsAgain: boolean,
  serverEndsCall: boolean,
): StepOutline[] {
  const [call, result] = outlineCall();

  return [
    call,
    {
      name: 'Question',
      agentTitle: agentCallsAgain
        ? 'The call ends early, with a question inside'
        : 'The server interrupts with a question',
      serverTitle: serverEndsCall
        ? 'It ends the call early, to ask'
        : 'It interrupts the call to ask',
      isQuestion: true,
      isReturning: true,
    },
    {
      name: 'Answer',
      agentTitle: agentCallsAgain
        ? 'It calls again, with the answer'
        : 'It replies to the question',
      serverTitle: serverEndsCall
        ? 'The call arrives again, with the answer'
        : 'It hears the reply',
      isQuestion: true,
      isReturning: false,
    },
    result,
  ];
}

/**
 * explains how the two versions differ in the way they ask
 * @param agent the version the agent speaks
 * @param server the version the tool's server speaks
 * @returns the note shown under a call with a question
 */
function describeQuestion(agent: Version, server: Version): string {
  const comparison =
    (agent === ASKS_BY_ENDING) === (server === ASKS_BY_ENDING)
      ? 'Both sides ask in the same way here. Try a different version on one side.'
      : 'One side asks by ending the call, the other by interrupting it. Neither had to change.';

  return `${comparison} Ids, metadata and schemas are left out.`;
}

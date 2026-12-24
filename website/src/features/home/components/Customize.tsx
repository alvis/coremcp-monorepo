import Link from '@docusaurus/Link';

import CodeBlock from '@theme/CodeBlock';
import { useState } from 'react';

import parts from '@site/src/assets/parts.webp';

import { samples } from '../data/samples';

import styles from './Customize.module.css';
import { Section } from './Section';

import type { FC, ReactNode } from 'react';

const EXAMPLES = [
  {
    title: 'Show each person their own tools',
    name: 'listTools',
    text: 'The list is made for the person who asks, so an intern and an admin can share one address. Check again in callTool, because hiding a tool does not block it.',
    sample: samples.listTools,
  },
  {
    title: 'Write down every call',
    name: 'callTool',
    text: 'Your code runs before and after each tool. Log it, limit it, or refuse it.',
    sample: samples.callTool,
  },
  {
    title: 'Keep sessions in your database',
    name: 'SessionStore',
    text: 'Six short methods connect Core MCP to whatever database you already run.',
    sample: samples.sessionStore,
  },
  {
    title: 'Check who is calling',
    name: 'auth',
    text: 'Tokens are checked with your identity provider before a request reaches your code.',
    sample: samples.auth,
  },
  {
    title: 'Let a tool ask the person',
    name: 'onElicitation',
    text: 'You show the question in your own app, and the answer goes back to the tool.',
    sample: samples.onElicitation,
  },
  {
    title: 'Notice when tools change',
    name: 'onListChange',
    text: 'A server added a tool while you were connected. You hear about it straight away.',
    sample: samples.onListChange,
  },
];

const SERVER_METHODS = [
  'initialize',
  'listTools',
  'callTool',
  'listResources',
  'listResourceTemplates',
  'readResource',
  'subscribe',
  'unsubscribe',
  'listPrompts',
  'getPrompt',
  'complete',
  'setLevel',
  'getTask',
  'getTaskResult',
  'listTasks',
  'cancelTask',
];

const CLIENT_EVENTS = [
  'onElicitation',
  'onSampling',
  'onListChange',
  'onResourceChange',
  'onProgress',
  'onCancelled',
  'onElicitationComplete',
  'onLogMessage',
  'onTaskStatus',
];

const REPLACEABLE_PARTS = ['SessionStore', 'ServerTransport', 'McpConnector'];

/** lets a visitor read one short sample for each thing they can change */
export const Customize: FC = () => {
  const [selected, setSelected] = useState(0);
  const { text, sample } = EXAMPLES[selected]!;

  return (
    <Section className={styles.customize} id="hooks">
      <div className={styles.intro}>
        <div>
          <h2>Change any part&nbsp;of&nbsp;it.</h2>
          <p>
            Core MCP answers the whole protocol out of the box. When you want
            something done your way, replace that one piece and keep the rest.
          </p>
          <p>
            Every handler is told who is calling, which version they speak, and
            when they give up waiting.
          </p>
        </div>
        <img
          alt="Core MCP in the middle of six parts: code, a database, a key, a plug, a bell and a log"
          height={1312}
          loading="lazy"
          src={parts}
          width={1312}
        />
      </div>
      <div className={styles.examples}>
        <div
          aria-label="Things you can change"
          className={styles.choices}
          role="group">
          {EXAMPLES.map(({ title, name }, position) => (
            <button
              aria-pressed={position === selected}
              key={name}
              type="button"
              onClick={() => setSelected(position)}>
              <strong>{title}</strong>
              <span>{name}</span>
            </button>
          ))}
        </div>
        <div aria-live="polite" className={styles.example}>
          <p>{text}</p>
          <CodeBlock language="ts">{sample}</CodeBlock>
        </div>
      </div>
      <div className={styles.reach}>
        <Reach names={SERVER_METHODS} title="server methods to replace" />
        <Reach names={CLIENT_EVENTS} title="client events to listen for" />
        <Reach names={REPLACEABLE_PARTS} title="parts to write yourself">
          <p>
            Bring your own database, your own way to serve, and your own way to
            connect.
          </p>
        </Reach>
      </div>
      <p className={styles.more}>
        <Link to="/docs/guides/handlers-and-events">
          See every handler and event
        </Link>
      </p>
    </Section>
  );
};

type ReachProps = {
  title: string;
  names: string[];
  children?: ReactNode;
};

// how many of something can be changed, and what they are called
const Reach: FC<ReachProps> = ({ title, names, children }) => (
  <div>
    <b>{names.length}</b>
    <h3>{title}</h3>
    <ul>
      {names.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </ul>
    {children}
  </div>
);

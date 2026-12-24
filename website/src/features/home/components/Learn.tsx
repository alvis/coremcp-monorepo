import Link from '@docusaurus/Link';

import CodeBlock from '@theme/CodeBlock';

import books from '@site/src/assets/books.webp';
import { Button } from '@site/src/components/primitives/Button';

import { samples } from '../data/samples';

import styles from './Learn.module.css';
import { Section } from './Section';

import type { FC } from 'react';

const GUIDES = [
  {
    title: 'Stateless servers',
    text: 'Run many copies, deploy at any time, and write a session store.',
    to: '/docs/guides/stateless-servers',
  },
  {
    title: 'Handlers and events',
    text: 'All 16 server methods, all 9 client events, and what each one is told.',
    to: '/docs/guides/handlers-and-events',
  },
  {
    title: 'Sign-in',
    text: 'Check tokens from the identity provider you already have.',
    to: '/docs/guides/sign-in',
  },
  {
    title: 'Connect to servers',
    text: 'One client, many servers, any version.',
    to: '/docs/guides/connect-to-servers',
  },
  {
    title: 'Build a gateway',
    text: 'One address for every tool, with rules about who sees what.',
    to: '/docs/guides/build-a-gateway',
  },
  {
    title: 'Pass questions across',
    text: 'Let a new tool ask an old client something, and the other way round.',
    to: '/docs/guides/pass-questions-across',
  },
];

export const Learn: FC = () => (
  <Section id="docs">
    <div className={styles.start}>
      <div>
        <h2>Your first server fits on one screen.</h2>
        <p>
          This is all of it. It answers clients from all five versions, and you
          write the tool once.
        </p>
        <div className={styles.actions}>
          <Button to="/docs/quick-start">Follow the quick start</Button>
          <Button to="/docs" variant="secondary">
            All the docs
          </Button>
        </div>
        <img
          alt="Core MCP reads a book on top of a pile of books"
          height={896}
          loading="lazy"
          src={books}
          width={1920}
        />
      </div>
      <div className={styles.samples}>
        <CodeBlock className={styles.command} language="bash">
          npm install @coremcp/server @coremcp/server-fastify
        </CodeBlock>
        <CodeBlock language="ts">{samples.server}</CodeBlock>
      </div>
    </div>
    <ul className={styles.guides}>
      {GUIDES.map(({ title, text, to }) => (
        <li key={to}>
          <Link to={to}>
            <h3>{title}</h3>
            <p>{text}</p>
          </Link>
        </li>
      ))}
    </ul>
  </Section>
);

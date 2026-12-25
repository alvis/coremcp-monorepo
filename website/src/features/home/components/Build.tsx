import Link from '@docusaurus/Link';

import CodeBlock from '@theme/CodeBlock';

import gateway from '@site/src/assets/gateway.webp';
import host from '@site/src/assets/host.webp';
import signIn from '@site/src/assets/sign-in.webp';

import { samples } from '../data/samples';

import styles from './Build.module.css';
import { Section } from './Section';

import type { FC } from 'react';

const IDEAS = [
  {
    title: 'Your own gateway',
    text: 'One address for every tool in the company. You decide who sees which tool, and you see every call.',
    image: gateway,
    alt: 'Two agents on a road lead to Core MCP, which is wired to three servers',
  },
  {
    title: 'An agent that uses everything',
    text: 'One client connects to many servers, local or remote, and works out which version each one speaks.',
    image: host,
    alt: 'Core MCP wired to five servers of different versions',
  },
  {
    title: 'Sign-in for your tools',
    text: "Check tokens from the identity provider you already have, including ones that can't register new clients.",
    image: signIn,
    alt: 'An agent shows a passport at a counter where Core MCP sits',
  },
];

export const Build: FC = () => (
  <Section className={styles.build} id="build">
    <h2>Build what goes in the middle.</h2>
    <div className={styles.ideas}>
      {IDEAS.map(({ title, text, image, alt }) => (
        <div key={title}>
          <img alt={alt} height={952} loading="lazy" src={image} width={1428} />
          <h3>{title}</h3>
          <p>{text}</p>
        </div>
      ))}
    </div>
    <div className={styles.sample}>
      <div>
        <h2>A gateway is two objects.</h2>
        <p>
          Core MCP is a client on one side and a server on the other. The few
          lines between them are yours: who may see a tool, what gets written
          down, where a call goes.
        </p>
        <p>
          <Link to="/docs/guides/build-a-gateway">Read the full gateway</Link>
        </p>
      </div>
      <CodeBlock language="ts">{samples.gateway}</CodeBlock>
    </div>
  </Section>
);

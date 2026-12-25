import Link from '@docusaurus/Link';

import clsx from 'clsx';
import { useState } from 'react';

import scene from '@site/src/assets/stateless.webp';

import { Facts } from './Facts';
import { Intro } from './Intro';
import { Section } from './Section';
import styles from './Stateless.module.css';

import type { FC } from 'react';

import type { Fact } from './Facts';

/** seconds between one step appearing and the next */
const STEP_DELAY = 0.12;

/** one moment of a conversation, and which copy of the server took part */
interface Hop {
  title: string;
  copy: string;
  text: string;
  isDeploy?: boolean;
}

/** a kind of client, and how a conversation with it goes */
interface Journey {
  label: string;
  hops: Hop[];
}

const DEPLOY: Hop = {
  title: 'You deploy',
  copy: 'All copies',
  text: 'Every copy restarts',
  isDeploy: true,
};

const JOURNEYS: Journey[] = [
  {
    label: 'A client from 2025',
    hops: [
      {
        title: 'It opens a session',
        copy: 'Copy A',
        text: 'Saves the session in your store',
      },
      {
        title: 'It calls a tool',
        copy: 'Copy B',
        text: 'Loads the session, answers, adds to the log',
      },
      DEPLOY,
      {
        title: 'It calls again',
        copy: 'Copy C',
        text: 'Loads the session and carries on',
      },
    ],
  },
  {
    label: 'A July 2026 client',
    hops: [
      {
        title: 'It calls a tool',
        copy: 'Copy A',
        text: 'Answers. The store is not touched',
      },
      {
        title: 'It calls again',
        copy: 'Copy B',
        text: 'Answers. The store is not touched',
      },
      DEPLOY,
      {
        title: 'It calls again',
        copy: 'Copy C',
        text: 'Answers. The store is not touched',
      },
    ],
  },
];

const FACTS: Fact[] = [
  {
    title: 'Nothing special to run',
    text: "Any load balancer works. You don't have to send a client back to the server it started with.",
  },
  {
    title: 'Your database, your rules',
    text: (
      <>
        A store is one class with six methods. Files are built in.{' '}
        <Link to="/docs/guides/stateless-servers">See one for a database</Link>.
      </>
    ),
  },
  {
    title: 'Tested through three restarts',
    text: 'On 24 December 2026 we replaced the servers three times during one session. The next copy answered in under 50 ms and no entry was lost.',
  },
];

/** lets a visitor follow an old or a new client through a deploy */
export const Stateless: FC = () => {
  const [selected, setSelected] = useState(0);
  const { label, hops } = JOURNEYS[selected]!;

  return (
    <Section className={styles.stateless} id="stateless">
      <Intro title="Any copy can answer.">
        The July 2026 version has no sessions, so any server can take any
        request. Older clients still open one. Core MCP keeps it in your store
        instead of in memory, so they get the same freedom.
      </Intro>
      <div className={styles.scene}>
        <img
          alt="Three copies of Core MCP stand above one shared log. A client sends its questions along a wire and any of them can answer."
          height={1120}
          loading="lazy"
          src={scene}
          width={2496}
        />
      </div>
      <div className={styles.journey}>
        <div className={styles.header}>
          <h3>Follow one conversation through a deploy</h3>
          <div
            aria-label="Which client is talking"
            className={styles.switch}
            role="group">
            {JOURNEYS.map((journey, position) => (
              <button
                aria-pressed={position === selected}
                key={journey.label}
                type="button"
                onClick={() => setSelected(position)}>
                {journey.label}
              </button>
            ))}
          </div>
        </div>
        <div aria-live="polite">
          <ol className={styles.hops} key={label}>
            {hops.map(({ title, copy, text, isDeploy }, position) => (
              <li
                className={clsx(isDeploy && styles.deploy)}
                key={copy}
                style={{ animationDelay: `${position * STEP_DELAY}s` }}>
                <strong>{title}</strong>
                <span className={styles.copy}>{copy}</span>
                <span className={styles.text}>{text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <Facts facts={FACTS} />
    </Section>
  );
};

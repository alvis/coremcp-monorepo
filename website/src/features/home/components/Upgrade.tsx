import Link from '@docusaurus/Link';

import { Character } from '@site/src/components/primitives/Character';

import { Facts } from './Facts';
import { Intro } from './Intro';
import { Section } from './Section';
import styles from './Upgrade.module.css';

import type { FC } from 'react';

import type { Fact } from './Facts';

const CLIENT_COUNT = 9;

/** seconds between one client and the next */
const CLIENT_DELAY = 0.4;

/** every third client speaks the newest version, starting with the second */
const AWAKE_EVERY = 3;

const FACTS: Fact[] = [
  {
    title: 'Upgrade your server, lose a client',
    text: "A client that opens a session can't connect to a server that no longer has them.",
  },
  {
    title: 'Wait, and miss the new ones',
    text: 'A server that only knows sessions looks broken to a client that only knows the new version.',
  },
  {
    title: "You don't control either end",
    text: 'Your users pick the client. Other teams run the tools. Both will be mixed for a long time.',
  },
];

export const Upgrade: FC = () => (
  <Section>
    <Intro
      title={
        <>
          MCP moved on.
          <br />
          Most clients didn&apos;t.
        </>
      }>
      The July 2026 version dropped sessions and changed how a tool asks a
      question. Servers are moving, and so are the first big clients. Most of
      the others still open a session.
    </Intro>
    <div
      aria-label="Nine clients. Three are awake, six are asleep."
      className={styles.crowd}
      role="img">
      {Array.from({ length: CLIENT_COUNT }, (_, position) => {
        const isAwake = position % AWAKE_EVERY === 1;

        return (
          <Character
            blinkOffset={position * CLIENT_DELAY}
            className={isAwake ? styles.awake : undefined}
            isAsleep={!isAwake}
            key={position}
            name={isAwake ? '2026-07-28' : '2024-11-05'}
            style={
              isAwake ? { animationDelay: `${position * CLIENT_DELAY}s` } : {}
            }
          />
        );
      })}
    </div>
    <svg
      aria-hidden="true"
      className={styles.ground}
      preserveAspectRatio="none"
      viewBox="0 0 1240 18">
      <path d="M4 8Q80 2 160 8T320 9T480 7T640 9T800 7T960 9T1120 7T1236 9" />
    </svg>
    <p className={styles.source}>
      We looked at nine popular clients on 25 December 2026. Three of them use
      the July 2026 version.{' '}
      <Link to="/docs/reference/protocol-versions#which-clients-followed">
        See which ones
      </Link>
      .
    </p>
    <Facts facts={FACTS} />
  </Section>
);

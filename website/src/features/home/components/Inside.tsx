import stack from '@site/src/assets/stack.webp';

import styles from './Inside.module.css';
import { Intro } from './Intro';
import { Section } from './Section';

import type { CSSProperties, FC } from 'react';

/** a layer of the drawing: where it sits, and how far its pointer reaches into the picture */
interface Layer {
  title: string;
  text: string;
  packages: string[];
  top: string;
  reach: string;
}

const LAYERS: Layer[] = [
  {
    title: 'Your handlers',
    text: 'The same function answers every version and is told who is calling.',
    packages: ['core', 'session-local'],
    top: '16.3%',
    reach: '-190px',
  },
  {
    title: 'Both ends',
    text: 'Take one, or put them together.',
    packages: ['server', 'client'],
    top: '33.5%',
    reach: '-140px',
  },
  {
    title: 'Any connection',
    text: 'HTTP or stdio at either end, with OAuth on HTTP.',
    packages: ['server-fastify', 'server-stdio', 'client-http', 'client-stdio'],
    top: '52.3%',
    reach: '-80px',
  },
  {
    title: 'Five exact versions',
    text: 'Each version keeps its own schema, and every request is checked against it.',
    packages: ['protocol'],
    top: '73.1%',
    reach: '-10px',
  },
];

export const Inside: FC = () => (
  <Section className={styles.inside} id="inside">
    <Intro
      title={
        <>
          Not a wrapper.
          <br />
          The protocol itself.
        </>
      }>
      Most TypeScript frameworks are a layer on top of the official SDK, so they
      can only do what it exposes. Core MCP implements the protocol from the
      first message up, in nine small packages.
    </Intro>
    <div className={styles.exploded}>
      <img
        alt="Four layers of the Core MCP logo floating above each other"
        height={1836}
        loading="lazy"
        src={stack}
        width={1292}
      />
      <ul>
        {LAYERS.map(({ title, text, packages, top, reach }) => (
          <li key={title} style={{ top, '--reach': reach } as CSSProperties}>
            <h3>{title}</h3>
            <p>
              {text}{' '}
              {packages.map((name, position) => (
                <span key={name}>
                  {position > 0 && ', '}
                  <em>{name}</em>
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
    </div>
  </Section>
);

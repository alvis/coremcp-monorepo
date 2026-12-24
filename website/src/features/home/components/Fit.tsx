import styles from './Fit.module.css';
import { Section } from './Section';

import type { FC } from 'react';

export const Fit: FC = () => (
  <Section>
    <h2>You may not need it.</h2>
    <div className={styles.choices}>
      <div className={styles.yes}>
        <h3>Pick Core MCP when</h3>
        <ul>
          <li>you sit between agents and tools you don&apos;t control</li>
          <li>people approve or answer things mid-call</li>
          <li>who sees which tool depends on who is asking</li>
          <li>you run several copies and deploy often</li>
        </ul>
      </div>
      <div className={styles.no}>
        <h3>Pick something else when</h3>
        <ul>
          <li>
            one server, a few tools, new clients only: the official SDK is
            enough
          </li>
          <li>you want a gateway someone else runs: buy a hosted one</li>
          <li>you don&apos;t use TypeScript or JavaScript</li>
        </ul>
      </div>
    </div>
  </Section>
);

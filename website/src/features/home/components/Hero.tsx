import { Button } from '@site/src/components/primitives/Button';

import styles from './Hero.module.css';
import { Shore } from './Shore';

import type { FC } from 'react';

export const Hero: FC = () => (
  <header className={styles.hero}>
    <Shore time="day" />
    <div className="page-width">
      <div className={styles.copy}>
        <h1>Fluent in every MCP.</h1>
        <p>
          Core MCP is a TypeScript stack that speaks all five versions of the
          Model Context Protocol, as a server and as a client. Put it between
          your agents and your tools, and change any part of it.
        </p>
        <div className={styles.actions}>
          <Button to="#demo">Watch old and new talk</Button>
          <Button to="/docs/quick-start" variant="secondary">
            Read the quick start
          </Button>
        </div>
      </div>
    </div>
  </header>
);

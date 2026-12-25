import { Button } from '@site/src/components/primitives/Button';
import { REPOSITORY_URL } from '@site/src/links';

import styles from './Finale.module.css';
import { Shore } from './Shore';

import type { FC } from 'react';

/** the closing scene, which fades into the footer below it */
export const Finale: FC = () => (
  <section className={styles.finale}>
    <Shore time="night" />
    <div className="page-width">
      <h2>Any agent. Any server. Any version.</h2>
      <div className={styles.actions}>
        <Button to="/docs/quick-start">Write your first server</Button>
        <Button to={REPOSITORY_URL} variant="secondary">
          Read the source
        </Button>
      </div>
    </div>
  </section>
);

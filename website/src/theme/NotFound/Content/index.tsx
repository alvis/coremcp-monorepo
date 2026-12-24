import lost from '@site/src/assets/question-lost.webp';
import { Button } from '@site/src/components/primitives/Button';
import { Edge } from '@site/src/components/primitives/Edge';

import styles from './NotFoundContent.module.css';

import type { ReactNode } from 'react';

export default function NotFoundContent(): ReactNode {
  return (
    <main>
      <div className={styles.notFound}>
        <div className="page-width">
          <div className={styles.message}>
            <div>
              <h1>This page fell in.</h1>
              <p>
                There is nothing at this address. The page may have moved, or
                the link may have a typing mistake.
              </p>
              <div className={styles.actions}>
                <Button to="/">Go to the homepage</Button>
                <Button to="/docs" variant="secondary">
                  Open the docs
                </Button>
              </div>
            </div>
            <img
              alt="A question falls into the sea next to a bare pole"
              height={1054}
              src={lost}
              width={1292}
            />
          </div>
        </div>
      </div>
      <Edge name="creamToInk" />
    </main>
  );
}

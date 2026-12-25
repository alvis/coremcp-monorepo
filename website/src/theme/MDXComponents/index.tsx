import MDXComponents from '@theme-original/MDXComponents';

import styles from './Table.module.css';

import type { ComponentPropsWithoutRef, FC } from 'react';

// a table in a frame that scrolls sideways, so that a phone never squeezes the columns
const Table: FC<ComponentPropsWithoutRef<'table'>> = (props) => (
  <div aria-label="Table" className={styles.frame} role="group" tabIndex={0}>
    <table {...props} />
  </div>
);

export default { ...MDXComponents, table: Table };

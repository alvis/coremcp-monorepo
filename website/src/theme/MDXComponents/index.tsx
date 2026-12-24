import MDXComponents from '@theme-original/MDXComponents';

import styles from './Table.module.css';

import type { ComponentPropsWithoutRef, FC } from 'react';

// a table in a frame that scrolls sideways, so that a phone never squeezes the columns
const Table: FC<ComponentPropsWithoutRef<'table'>> = (props) => (
  <div className={styles.frame} tabIndex={0}>
    <table {...props} />
  </div>
);

export default { ...MDXComponents, table: Table };

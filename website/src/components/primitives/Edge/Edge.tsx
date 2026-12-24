import clsx from 'clsx';

import styles from './Edge.module.css';

import type { FC } from 'react';

/** the colors an edge joins, from the one above to the one below */
export type EdgeName =
  | 'inkToCream'
  | 'creamToNavy'
  | 'navyToCream'
  | 'creamToSky'
  | 'skyToYellow'
  | 'yellowToInk'
  | 'inkToBlue'
  | 'blueToCream'
  | 'creamToInk';

export type EdgeProps = {
  name: EdgeName;
};

// a drawn landscape that joins two sections, so that no straight line shows
export const Edge: FC<EdgeProps> = ({ name }) => (
  <div aria-hidden="true" className={clsx(styles.edge, styles[name])} />
);

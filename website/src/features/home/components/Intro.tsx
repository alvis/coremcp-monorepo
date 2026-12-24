import styles from './Intro.module.css';

import type { FC, PropsWithChildren, ReactNode } from 'react';

export type IntroProps = PropsWithChildren<{
  title: ReactNode;
}>;

// a section's heading with a short explanation beside it
export const Intro: FC<IntroProps> = ({ title, children }) => (
  <div className={styles.intro}>
    <h2>{title}</h2>
    <p>{children}</p>
  </div>
);

import clsx from 'clsx';

import styles from './Facts.module.css';

import type { ComponentPropsWithoutRef, FC, ReactNode } from 'react';

/** one short fact under its own heading */
export interface Fact {
  title: string;
  text: ReactNode;
}

export type FactsProps = Omit<ComponentPropsWithoutRef<'div'>, 'children'> & {
  facts: Fact[];
};

// a row of short facts
export const Facts: FC<FactsProps> = ({ facts, className, ...divProps }) => (
  <div className={clsx(styles.facts, className)} {...divProps}>
    {facts.map(({ title, text }) => (
      <div key={title}>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    ))}
  </div>
);

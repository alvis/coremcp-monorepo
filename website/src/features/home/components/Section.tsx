import useBrokenLinks from '@docusaurus/useBrokenLinks';
import clsx from 'clsx';

import styles from './Section.module.css';

import type { ComponentPropsWithoutRef, FC, PropsWithChildren } from 'react';

export type SectionProps = PropsWithChildren<
  ComponentPropsWithoutRef<'section'>
>;

// a band of the homepage, whose id is registered as a link target for the build's link check
export const Section: FC<SectionProps> = ({
  id,
  className,
  children,
  ...sectionProps
}) => {
  useBrokenLinks().collectAnchor(id);

  return (
    <section
      className={clsx(styles.section, className)}
      id={id}
      {...sectionProps}>
      <div className="page-width">{children}</div>
    </section>
  );
};

import { ThemeClassNames } from '@docusaurus/theme-common';
import clsx from 'clsx';

import styles from './AdmonitionLayout.module.css';

import type { Props } from '@theme/Admonition/Layout';
import type { ReactNode } from 'react';

/**
 * draws every kind of admonition as the same plain card, without an icon
 * @param props the props of the original component
 * @param props.type the kind of admonition
 * @param props.title the heading of the card
 * @param props.children the text of the card
 * @param props.className a class that the admonition's type adds
 * @param props.id a link target
 * @returns the card
 */
export default function AdmonitionLayout({
  type,
  title,
  children,
  className,
  id,
}: Props): ReactNode {
  return (
    <aside
      className={clsx(
        ThemeClassNames.common.admonition,
        ThemeClassNames.common.admonitionType(type),
        styles.card,
        className,
      )}
      id={id}>
      {title && <p className={styles.title}>{title}</p>}
      {children}
    </aside>
  );
}

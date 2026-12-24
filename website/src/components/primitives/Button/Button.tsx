import Link from '@docusaurus/Link';
import clsx from 'clsx';

import styles from './Button.module.css';

import type { ComponentProps, FC } from 'react';

/** a link that looks like a pressable block */
export type ButtonProps = ComponentProps<typeof Link> & {
  variant?: 'primary' | 'secondary';
};

export const Button: FC<ButtonProps> = ({
  variant = 'primary',
  className,
  ...linkProps
}) => (
  <Link
    className={clsx(
      styles.button,
      variant === 'secondary' && styles.secondary,
      className,
    )}
    {...linkProps}
  />
);

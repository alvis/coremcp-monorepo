import clsx from 'clsx';

import client202411 from '@site/src/assets/client-2024-11.webp';
import client202503 from '@site/src/assets/client-2025-03.webp';
import client202506 from '@site/src/assets/client-2025-06.webp';
import client202511 from '@site/src/assets/client-2025-11.webp';
import client202607 from '@site/src/assets/client-2026-07.webp';
import core from '@site/src/assets/core.webp';

import styles from './Character.module.css';

import type { ComponentPropsWithoutRef, FC } from 'react';

const images = {
  core,
  '2024-11-05': client202411,
  '2025-03-26': client202503,
  '2025-06-18': client202506,
  '2025-11-25': client202511,
  '2026-07-28': client202607,
} as const;

/** tiny copies of the pictures in the stylesheet, so that the eyes never show without a body */
const PLACEHOLDERS = {
  'core': styles.corePlaceholder,
  '2024-11-05': styles.placeholder202411,
  '2025-03-26': styles.placeholder202503,
  '2025-06-18': styles.placeholder202506,
  '2025-11-25': styles.placeholder202511,
  '2026-07-28': styles.placeholder202607,
} as const;

/** pixel sizes of the pictures, which reserve their space before they load */
const CORE_SIZE = { width: 900, height: 929 };
const CLIENT_SIZE = { width: 340, height: 323 };

/** Core MCP itself, or a client named after the version it speaks */
export type CharacterName = keyof typeof images;

export type CharacterProps = Omit<
  ComponentPropsWithoutRef<'span'>,
  'children'
> & {
  name: CharacterName;
  /** what a screen reader says, or nothing for a decorative character */
  label?: string;
  /** seconds to shift the blink by, so that a group does not blink at once */
  blinkOffset?: number;
  isAsleep?: boolean;
  isFlipped?: boolean;
};

// a drawn character whose eyes are laid over the picture so that they can blink
export const Character: FC<CharacterProps> = ({
  name,
  label = '',
  blinkOffset = 0,
  isAsleep = false,
  isFlipped = false,
  className,
  ...spanProps
}) => {
  const isCore = name === 'core';
  const eyeStyle = { animationDelay: `${-blinkOffset}s` };

  return (
    <span
      className={clsx(
        styles.character,
        isCore && styles.core,
        isFlipped && styles.flipped,
        name === '2025-11-25' && styles.darkFace,
        className,
      )}
      {...spanProps}>
      <img
        alt={label}
        className={PLACEHOLDERS[name]}
        decoding="async"
        fetchPriority={isCore ? 'high' : 'auto'}
        src={images[name]}
        {...(isCore ? CORE_SIZE : CLIENT_SIZE)}
      />
      {isAsleep ? (
        <svg aria-hidden="true" className={styles.closed} viewBox="0 0 400 380">
          <path d="M149 160q15 15 30 0M199 160q15 15 30 0" />
        </svg>
      ) : (
        <>
          <span className={clsx(styles.eye, styles.left)} style={eyeStyle} />
          <span className={clsx(styles.eye, styles.right)} style={eyeStyle} />
        </>
      )}
    </span>
  );
};

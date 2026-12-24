import clsx from 'clsx';

import questionNew from '@site/src/assets/question-new.webp';
import questionOld from '@site/src/assets/question-old.webp';
import daySmall from '@site/src/assets/shore-day-small.webp';
import day from '@site/src/assets/shore-day.webp';
import nightSmall from '@site/src/assets/shore-night-small.webp';
import night from '@site/src/assets/shore-night.webp';
import { Character } from '@site/src/components/primitives/Character';

import styles from './Shore.module.css';

import type { FC } from 'react';

import type { CharacterName } from '@site/src/components/primitives/Character';

/** where a client stands on the drawing, in percent of its width and height */
interface Bystander {
  name: CharacterName;
  left: number;
  top: number;
  width: number;
  blinkOffset: number;
  isFlipped?: boolean;
  isHopping?: boolean;
}

export type ShoreProps = {
  time: 'day' | 'night';
};

const SCENES = {
  day: { large: day, small: daySmall },
  night: { large: night, small: nightSmall },
} as const;

const BYSTANDERS: Bystander[] = [
  { name: '2025-03-26', left: 6.22, top: 55.49, width: 6.78, blinkOffset: 0.3 },
  {
    name: '2024-11-05',
    left: 13.22,
    top: 54.42,
    width: 7.56,
    blinkOffset: 1.4,
    isHopping: true,
  },
  {
    name: '2025-06-18',
    left: 20.67,
    top: 55.79,
    width: 6.56,
    blinkOffset: 0.8,
  },
  {
    name: '2026-07-28',
    left: 72.89,
    top: 54.73,
    width: 7.33,
    blinkOffset: 0.5,
    isFlipped: true,
    isHopping: true,
  },
  {
    name: '2025-11-25',
    left: 80.44,
    top: 55.64,
    width: 6.67,
    blinkOffset: 1.9,
    isFlipped: true,
  },
  {
    name: '2025-03-26',
    left: 87.22,
    top: 55.03,
    width: 7.11,
    blinkOffset: 1.1,
    isFlipped: true,
  },
];

// the drawn shore where Core MCP carries a question from one crowd to the other
export const Shore: FC<ShoreProps> = ({ time }) => (
  <div aria-hidden="true" className={styles.shore}>
    <img
      alt=""
      className={styles.scene}
      fetchPriority={time === 'day' ? 'high' : 'auto'}
      height={1856}
      loading={time === 'day' ? 'eager' : 'lazy'}
      // a phone draws the scene 800px wide, but the small picture is sharp enough for it
      sizes="(max-width: 900px) 570px, max(100vw, 1640px)"
      src={SCENES[time].large}
      srcSet={`${SCENES[time].small} 1720w, ${SCENES[time].large} 2880w`}
      width={2880}
    />
    {BYSTANDERS.map(
      ({ name, left, top, width, blinkOffset, isFlipped, isHopping }) => (
        <Character
          blinkOffset={blinkOffset}
          className={clsx(styles.placed, isHopping && styles.hopping)}
          isFlipped={isFlipped}
          key={left}
          name={name}
          style={{
            left: `${left}%`,
            top: `${top}%`,
            width: `${width}%`,
            animationDelay: `${blinkOffset}s`,
          }}
        />
      ),
    )}
    <Question image={questionOld} side="left" />
    <Question image={questionNew} side="right" />
    <Character className={clsx(styles.placed, styles.middle)} name="core" />
  </div>
);

type QuestionProps = {
  side: 'left' | 'right';
  image: string;
};

// a message that rides the cable, first as a question and then as its answer
const Question: FC<QuestionProps> = ({ side, image }) => (
  <span className={clsx(styles.question, styles[side])}>
    <img alt="" height={480} src={image} width={480} />
    <b>?</b>
    <i>
      <svg viewBox="0 0 40 40">
        <path d="M6 21l10 10L34 9" />
      </svg>
    </i>
  </span>
);

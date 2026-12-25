import carried from '@site/src/assets/question-carried.webp';
import lost from '@site/src/assets/question-lost.webp';
import refused from '@site/src/assets/question-refused.webp';

import styles from './Questions.module.css';
import { Section } from './Section';

import type { FC } from 'react';

const OUTCOMES = [
  {
    title: 'Pass-through proxy',
    text: 'The question has no way back, so it is lost.',
    image: lost,
    alt: 'A question falls into the sea next to a bare pole',
  },
  {
    title: 'Translating gateway',
    text: 'The tool call is translated. The question comes back as an error.',
    image: refused,
    alt: 'A question is stopped by a machine showing a cross',
  },
  {
    title: 'Core MCP',
    text: 'The question arrives in the form the agent understands, and the answer goes back in the form the tool understands.',
    image: carried,
    alt: 'Core MCP passes a question from one cliff to the other in a new shape',
  },
];

export const Questions: FC = () => (
  <Section>
    <h2>
      A tool call crosses easily.
      <br />A question doesn&apos;t.
    </h2>
    <p className={styles.lead}>
      &quot;Delete this?&quot; &quot;Which region?&quot; &quot;Who approved
      it?&quot; Tools stop to ask, and old and new versions ask in opposite
      ways. That is where most things in the middle give up.
    </p>
    <div className={styles.outcomes}>
      {OUTCOMES.map(({ title, text, image, alt }) => (
        <figure key={title}>
          <img
            alt={alt}
            height={1054}
            loading="lazy"
            src={image}
            width={1292}
          />
          <figcaption>
            <h3>{title}</h3>
            <p>{text}</p>
          </figcaption>
        </figure>
      ))}
    </div>
  </Section>
);

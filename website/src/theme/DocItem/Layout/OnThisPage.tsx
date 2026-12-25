import { useDoc } from '@docusaurus/plugin-content-docs/client';

import TOCItems from '@theme/TOCItems';

import styles from './OnThisPage.module.css';

import type { FC } from 'react';

/** the fewest headings that are worth a list */
const MIN_HEADINGS = 2;

// the headings of the page, with the one being read marked, where the screen has room beside the article
export const OnThisPage: FC = () => {
  const { toc } = useDoc();

  if (toc.length < MIN_HEADINGS) {
    return null;
  }

  return (
    <nav aria-labelledby="on-this-page" className={styles.nav}>
      {/* not a heading, which the search would list as a part of the page */}
      <p className={styles.title} id="on-this-page">
        On this page
      </p>
      <TOCItems
        className={styles.items}
        linkActiveClassName={styles.active}
        linkClassName={styles.link}
        maxHeadingLevel={2}
        minHeadingLevel={2}
        toc={toc}
      />
    </nav>
  );
};

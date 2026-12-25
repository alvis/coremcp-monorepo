import {
  useDoc,
  useSidebarBreadcrumbs,
} from '@docusaurus/plugin-content-docs/client';

import ContentVisibility from '@theme/ContentVisibility';
import DocItemPaginator from '@theme/DocItem/Paginator';
import MDXContent from '@theme/MDXContent';
import clsx from 'clsx';

import books from '@site/src/assets/books.webp';
import { Edge } from '@site/src/components/primitives/Edge';

import styles from './DocItemLayout.module.css';
import { DocsMenu } from './DocsMenu';
import { OnThisPage } from './OnThisPage';

import type { Props } from '@theme/DocItem/Layout';
import type { ReactNode } from 'react';

/**
 * lays out a page of the docs: a band with its title, then the article between the menu and its own headings
 * @param props the props of the original component
 * @param props.children the article written in Markdown
 * @returns the page
 */
export default function DocItemLayout({ children }: Props): ReactNode {
  const { metadata } = useDoc();
  const group = useSidebarBreadcrumbs()?.find(
    ({ type }) => type === 'category',
  );

  return (
    <main>
      <ContentVisibility metadata={metadata} />
      {/* the search index reads the title from a header directly inside the article */}
      <article>
        <header className={styles.header}>
          {group && <p className={styles.group}>{group.label}</p>}
          <h1>{metadata.title}</h1>
          <p className={styles.lead}>{metadata.description}</p>
          <img alt="" height={896} src={books} width={1920} />
        </header>
        <Edge name="navyToCream" />
        <div className={clsx('page-width', styles.body)}>
          <DocsMenu />
          <div className={styles.main}>
            <div className={styles.content}>
              <MDXContent>{children}</MDXContent>
            </div>
            <DocItemPaginator />
          </div>
          <OnThisPage />
        </div>
      </article>
      <Edge name="creamToInk" />
    </main>
  );
}

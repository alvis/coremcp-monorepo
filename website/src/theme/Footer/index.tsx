import Link from '@docusaurus/Link';

import clsx from 'clsx';

import { REPOSITORY_URL } from '@site/src/links';

import styles from './Footer.module.css';

import type { ReactNode } from 'react';

export default function Footer(): ReactNode {
  return (
    <footer className={styles.footer}>
      <div className={clsx('page-width', styles.links)}>
        <span>Core MCP is open source under the MIT licence.</span>
        <Link to="/docs">Docs</Link>
        <Link to={REPOSITORY_URL}>GitHub</Link>
        <a href="#">Back to top</a>
      </div>
    </footer>
  );
}

import Link from '@docusaurus/Link';
import { useLocation } from '@docusaurus/router';
import useBaseUrl from '@docusaurus/useBaseUrl';

import clsx from 'clsx';
import { useSyncExternalStore } from 'react';

import { REPOSITORY_URL } from '@site/src/links';

import styles from './Navbar.module.css';

import type { ReactNode } from 'react';

interface NavigationLink {
  label: string;
  to: string;
  /** left out on a phone, where the page itself or the footer leads there */
  isWideOnly?: boolean;
}

const HOME_LINKS: NavigationLink[] = [
  { label: 'See it work', to: '/#demo', isWideOnly: true },
  { label: 'Stateless', to: '/#stateless', isWideOnly: true },
  { label: 'Hooks', to: '/#hooks', isWideOnly: true },
  { label: 'Docs', to: '/docs' },
  { label: 'GitHub', to: REPOSITORY_URL },
];

const DOCS_LINKS: NavigationLink[] = [
  { label: 'Home', to: '/' },
  { label: 'GitHub', to: REPOSITORY_URL },
];

/** how far a page scrolls before the navigation turns into a slim bar, which is just out of sight by then */
const SLIM_AFTER = 120;

/**
 * calls back whenever the page scrolls
 * @param onScroll what to call
 * @returns a function that stops the calls
 */
function subscribeToScroll(onScroll: () => void): () => void {
  window.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    window.removeEventListener('scroll', onScroll);
  };
}

/**
 * tells when the top of the page has scrolled out of sight
 * @returns whether the navigation has to follow along
 */
function useIsScrolled(): boolean {
  return useSyncExternalStore(
    subscribeToScroll,
    () => window.scrollY > SLIM_AFTER,
    () => false,
  );
}

/** the main navigation, laid over the picture or band at the top of each page, and a slim bar further down */
export default function Navbar(): ReactNode {
  const { pathname } = useLocation();
  const isScrolled = useIsScrolled();
  const isDocs = `${pathname}/`.startsWith(`${useBaseUrl('/docs')}/`);
  const links = isDocs ? DOCS_LINKS : HOME_LINKS;

  return (
    <nav
      aria-label="Main"
      className={clsx(
        styles.navbar,
        isDocs && styles.onDark,
        isScrolled && styles.slim,
      )}>
      <div className={clsx('page-width', styles.links)}>
        <Link className={styles.brand} to="/">
          <img
            alt=""
            height={50}
            src={useBaseUrl('/img/coremcp-logo.svg')}
            width={50}
          />
          Core MCP
        </Link>
        {links.map(({ label, to, isWideOnly }) => (
          <Link
            className={clsx(isWideOnly && styles.wideOnly)}
            key={to}
            to={to}>
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

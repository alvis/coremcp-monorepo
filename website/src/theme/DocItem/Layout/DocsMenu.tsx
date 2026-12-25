import Link from '@docusaurus/Link';
import {
  isActiveSidebarItem,
  useDocsSidebar,
} from '@docusaurus/plugin-content-docs/client';
import { useLocation } from '@docusaurus/router';
import SearchBar from '@theme/SearchBar';
import clsx from 'clsx';

import { useEffect, useId, useRef, useState } from 'react';

import styles from './DocsMenu.module.css';

import type { FC } from 'react';

// every page of the docs in its group, with the search above them; a phone folds the pages behind a button
export const DocsMenu: FC = () => {
  const { pathname } = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const pagesId = useId();
  const pagesRef = useRef<HTMLElement>(null);

  // on a low screen the list scrolls by itself, so the current page may start out of sight
  useEffect(() => {
    const list = pagesRef.current;
    const current = list?.querySelector<HTMLElement>('[aria-current]');

    if (!list || !current) {
      return;
    }

    const end = current.offsetTop - list.offsetTop + current.offsetHeight;
    list.scrollTop = end - list.clientHeight;
  }, [pathname]);
  const groups =
    useDocsSidebar()?.items.filter((item) => item.type === 'category') ?? [];

  return (
    <div className={styles.menu}>
      <SearchBar />
      <button
        aria-controls={pagesId}
        aria-expanded={isOpen}
        className={styles.toggle}
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
        }}>
        All pages
      </button>
      <nav
        aria-label="Docs"
        className={clsx(styles.groups, isOpen && styles.open)}
        id={pagesId}
        ref={pagesRef}>
        {groups.map((group) => (
          <div key={group.label}>
            {/* not a heading, which the search would list as a part of the page */}
            <p className={styles.group}>{group.label}</p>
            <ul aria-label={group.label}>
              {group.items
                .filter((item) => item.type === 'link')
                .map((item) => {
                  const isActive = isActiveSidebarItem(item, pathname);

                  return (
                    <li key={item.href}>
                      <Link
                        aria-current={isActive ? 'page' : undefined}
                        className={clsx(isActive && styles.active)}
                        to={item.href}>
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
};

import Link from '@docusaurus/Link';
import {
  isActiveSidebarItem,
  useDocsSidebar,
} from '@docusaurus/plugin-content-docs/client';
import { useLocation } from '@docusaurus/router';
import SearchBar from '@theme/SearchBar';
import clsx from 'clsx';

import styles from './DocsMenu.module.css';

import type { FC } from 'react';

/** every page of the docs in its group, with the search above them */
export const DocsMenu: FC = () => {
  const { pathname } = useLocation();
  const groups =
    useDocsSidebar()?.items.filter((item) => item.type === 'category') ?? [];

  return (
    <div className={styles.menu}>
      <SearchBar />
      <nav aria-label="Docs" className={styles.groups}>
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

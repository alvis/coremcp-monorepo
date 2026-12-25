import type { Props } from '@theme/DocRoot/Layout';
import type { ReactNode } from 'react';

/**
 * leaves the whole width to each page, whose header spans the sidebar as well
 * @param props the props of the original component
 * @param props.children the current page
 * @returns the page without a frame
 */
export default function DocRootLayout({ children }: Props): ReactNode {
  return children;
}

import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  docs: [
    {
      type: 'category',
      label: 'Start',
      collapsible: false,
      items: ['index', 'quick-start'],
    },
    {
      type: 'category',
      label: 'Guides',
      collapsible: false,
      items: [
        'guides/stateless-servers',
        'guides/handlers-and-events',
        'guides/sign-in',
        'guides/connect-to-servers',
        'guides/build-a-gateway',
        'guides/pass-questions-across',
        'guides/run-on-aws',
      ],
    },
    {
      type: 'category',
      label: 'Reference',
      collapsible: false,
      items: ['reference/protocol-versions'],
    },
  ],
};

export default sidebars;

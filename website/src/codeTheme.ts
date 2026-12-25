import type { PrismTheme } from 'prism-react-renderer';

/** code colors: quiet comments, and orange for the handlers a sample is about */
export const codeTheme: PrismTheme = {
  plain: { color: '#f6ecd6', backgroundColor: '#0c182b' },
  styles: [
    { types: ['comment'], style: { color: '#8fb0cc' } },
    { types: ['string', 'template-string'], style: { color: '#f2b41b' } },
    { types: ['keyword'], style: { color: '#a9cae6' } },
    {
      types: ['function-variable'],
      style: { color: '#fe9a22', fontWeight: 'bold' },
    },
    {
      types: ['interpolation', 'interpolation-punctuation'],
      style: { color: '#f6ecd6' },
    },
  ],
};

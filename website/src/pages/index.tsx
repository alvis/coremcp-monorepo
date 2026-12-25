import Layout from '@theme/Layout';

import { Edge } from '@site/src/components/primitives/Edge';
import {
  Build,
  Customize,
  Finale,
  Fit,
  Hero,
  Inside,
  Learn,
  Questions,
  Stateless,
  Translator,
  Upgrade,
} from '@site/src/features/home/components';

import type { ReactNode } from 'react';

export default function HomePage(): ReactNode {
  return (
    <Layout
      description="Core MCP is a TypeScript stack that speaks all five versions of the Model Context Protocol, as a server and as a client."
      title="Fluent in every MCP">
      <main>
        <Hero />
        <Edge name="inkToCream" />
        <Upgrade />
        <Edge name="creamToNavy" />
        <Translator />
        <Edge name="navyToCream" />
        <Questions />
        <Edge name="creamToSky" />
        <Stateless />
        <Edge name="skyToYellow" />
        <Build />
        <Edge name="yellowToInk" />
        <Customize />
        <Edge name="inkToBlue" />
        <Inside />
        <Edge name="blueToCream" />
        <Learn />
        <Fit />
        <Edge name="creamToInk" />
        <Finale />
      </main>
    </Layout>
  );
}

/**
 * description of what a server offers
 * @module
 */

import { createCapabilities } from '#capability';

import type {
  Implementation,
  Prompt,
  Resource,
  ResourceTemplate,
  ServerCapabilities,
  Tool,
} from '@coremcp/protocol';

import type { McpServerOptions } from '#types';

/** what a server offers to every client */
export interface ServerProfile {
  /** name and version of the server */
  serverInfo: Implementation;
  /** features the server supports */
  capabilities: ServerCapabilities;
  /** optional usage instructions for the server */
  instructions?: string;
  /** available tools */
  tools: Tool[];
  /** available prompts */
  prompts: Prompt[];
  /** available resources */
  resources: Resource[];
  /** available resource templates */
  resourceTemplates: ResourceTemplate[];
}

/**
 * derives what a server offers from its options
 * @param options configuration of the server
 * @returns offering that is the same for every client
 */
export function createProfile(options: McpServerOptions): ServerProfile {
  return {
    serverInfo: options.serverInfo,
    capabilities: createCapabilities(options),
    instructions: options.instructions,
    tools: options.tools ?? [],
    prompts: options.prompts ?? [],
    resources: options.resources ?? [],
    resourceTemplates: options.resourceTemplates ?? [],
  };
}

import { addPrompt, dropPrompt } from './prompt-manager';
import {
  addResource,
  addResourceTemplate,
  dropResource,
  dropResourceTemplate,
} from './resource-manager';
import { addTool, dropTool } from './tool-manager';

import type {
  Prompt,
  Resource,
  ResourceTemplate,
  Tool,
} from '@coremcp/protocol';

import type { SessionData } from './types';

/** tools, prompts and resources a session offers, announcing every change */
export abstract class SessionCatalog {
  /** available tools in this session */
  #tools: Tool[];
  /** available prompts in this session */
  #prompts: Prompt[];
  /** available resources in this session */
  #resources: Resource[];
  /** available resource templates in this session */
  #resourceTemplates: ResourceTemplate[];

  /**
   * creates a catalog holding its own copy of the given lists
   * @param data session data the lists are taken from
   */
  constructor(
    data: Pick<
      SessionData,
      'tools' | 'prompts' | 'resources' | 'resourceTemplates'
    >,
  ) {
    this.#tools = [...data.tools];
    this.#prompts = [...data.prompts];
    this.#resources = [...data.resources];
    this.#resourceTemplates = [...data.resourceTemplates];
  }

  /** gets all available tools in this session */
  public get tools(): Tool[] {
    return [...this.#tools];
  }

  /**
   * sets the available tools for this session
   * @param tools record of tool identifiers to tool definitions
   */
  public set tools(tools: Record<string, Tool>) {
    this.#tools = Object.values(tools);
    this.notifyListChanged('notifications/tools/list_changed');
  }

  /** gets all available prompts in this session */
  public get prompts(): Prompt[] {
    return [...this.#prompts];
  }

  /**
   * sets the available prompts for this session
   * @param prompts record of prompt names to prompt definitions
   */
  public set prompts(prompts: Record<string, Prompt>) {
    this.#prompts = Object.values(prompts);
    this.notifyListChanged('notifications/prompts/list_changed');
  }

  /** gets all available resources in this session */
  public get resources(): Resource[] {
    return [...this.#resources];
  }

  /**
   * sets the available resources for this session
   * @param resources record of resource URIs to resource definitions
   */
  public set resources(resources: Record<string, Resource>) {
    this.#resources = Object.values(resources);
    this.notifyListChanged('notifications/resources/list_changed');
  }

  /** gets all available resource templates in this session */
  public get resourceTemplates(): ResourceTemplate[] {
    return [...this.#resourceTemplates];
  }

  /**
   * sets the available resource templates for this session
   * @param resourceTemplates record of resource template URIs to resource template definitions
   */
  public set resourceTemplates(
    resourceTemplates: Record<string, ResourceTemplate>,
  ) {
    this.#resourceTemplates = Object.values(resourceTemplates);
    this.notifyListChanged('notifications/resource_templates/list_changed');
  }

  /**
   * adds a tool to this session
   * @param tool tool definition to add
   */
  public addTool(tool: Tool): void {
    this.#tools = addTool(this.#tools, tool);
    this.notifyListChanged('notifications/tools/list_changed');
  }

  /**
   * drops a tool from this session
   * @param name tool name to drop
   * @returns true if tool was dropped, false if not found
   */
  public dropTool(name: string): boolean {
    const removed = dropTool(this.#tools, name);
    if (removed) {
      this.notifyListChanged('notifications/tools/list_changed');
    }

    return removed;
  }

  /**
   * adds a prompt to this session
   * @param prompt prompt definition to add
   */
  public addPrompt(prompt: Prompt): void {
    this.#prompts = addPrompt(this.#prompts, prompt);
    this.notifyListChanged('notifications/prompts/list_changed');
  }

  /**
   * drops a prompt from this session
   * @param name prompt name to drop
   * @returns true if prompt was dropped, false if not found
   */
  public dropPrompt(name: string): boolean {
    const removed = dropPrompt(this.#prompts, name);
    if (removed) {
      this.notifyListChanged('notifications/prompts/list_changed');
    }

    return removed;
  }

  /**
   * adds a resource to this session
   * @param resource resource definition to add
   */
  public addResource(resource: Resource): void {
    this.#resources = addResource(this.#resources, resource);
    this.notifyListChanged('notifications/resources/list_changed');
  }

  /**
   * drops a resource from this session
   * @param uri resource URI to drop
   * @returns true if resource was dropped, false if not found
   */
  public dropResource(uri: string): boolean {
    const removed = dropResource(this.#resources, uri);
    if (removed) {
      this.notifyListChanged('notifications/resources/list_changed');
    }

    return removed;
  }

  /**
   * adds a resource template to this session
   * @param template resource template definition to add
   */
  public addResourceTemplate(template: ResourceTemplate): void {
    const rt = this.#resourceTemplates;
    this.#resourceTemplates = addResourceTemplate(rt, template);
    this.notifyListChanged('notifications/resource_templates/list_changed');
  }

  /**
   * drops a resource template from this session
   * @param uriTemplate resource template URI template to drop
   * @returns true if resource template was dropped, false if not found
   */
  public dropResourceTemplate(uriTemplate: string): boolean {
    const removed = dropResourceTemplate(this.#resourceTemplates, uriTemplate);
    if (removed) {
      this.notifyListChanged('notifications/resource_templates/list_changed');
    }

    return removed;
  }

  /**
   * announces that one of the lists changed
   * @param method the notification method to send
   */
  protected abstract notifyListChanged(method: string): void;
}

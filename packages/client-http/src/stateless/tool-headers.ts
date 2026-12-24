/**
 * tool parameters that are repeated in the headers of a call
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */

import {
  encodeHeaderValue,
  getHeaderParameters,
  readHeaderParameter,
} from '@coremcp/protocol';

import type { Log } from '@coremcp/core';
import type {
  HeaderParameter,
  JsonRpcResultData,
  Tool,
} from '@coremcp/protocol';

/** remembers which parameters the tools of a server want in headers */
export class ToolHeaders {
  readonly #log?: Log;
  readonly #parameters = new Map<string, HeaderParameter[]>();

  /**
   * starts without knowing any tool
   * @param log optional logger for tools that can't be used
   */
  constructor(log?: Log) {
    this.#log = log;
  }

  /**
   * learns the parameters from a page of tools
   * @param result result of tools/list
   * @returns the same result without tools whose mapping is invalid
   */
  public learn(result: JsonRpcResultData): JsonRpcResultData {
    const tools = result.tools as unknown as Tool[];

    return {
      ...result,
      tools: tools.filter((tool) => this.#learnTool(tool)),
    };
  }

  /**
   * collects the headers for a tool call
   * @param params parameters of the call
   * @returns names and encoded values of the headers
   */
  public collect(params: JsonRpcResultData = {}): Array<[string, string]> {
    const parameters = this.#parameters.get(params.name as string) ?? [];

    return parameters.flatMap((parameter) => {
      const value = readHeaderParameter(parameter, params.arguments);

      return value === undefined
        ? []
        : [[parameter.header, encodeHeaderValue(value)]];
    });
  }

  /**
   * learns the parameters of one tool
   * @param tool tool as defined by the server
   * @returns false when the tool must not be used
   */
  #learnTool(tool: Tool): boolean {
    try {
      this.#parameters.set(tool.name, getHeaderParameters(tool.inputSchema));

      return true;
    } catch (error) {
      this.#parameters.delete(tool.name);
      this.#log?.('warn', `Ignoring tool ${tool.name}`, {
        reason: (error as Error).message,
      });

      return false;
    }
  }
}

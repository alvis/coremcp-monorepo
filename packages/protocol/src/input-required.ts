/**
 * multi round-trip requests, where a server asks for input by answering early
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr
 */

import type { ElicitRequest, ElicitResult } from '#elicitation';
import type { JsonRpcResultData } from '#jsonrpc';
import type { ListRootsRequest, ListRootsResult } from '#roots';
import type { CreateMessageRequest, CreateMessageResult } from '#sampling';

/** request a server wants the client to answer _(since 2026-07-28)_ */
export type InputRequest =
  CreateMessageRequest | ListRootsRequest | ElicitRequest;

/** client's answer to an input request _(since 2026-07-28)_ */
export type InputResponse =
  CreateMessageResult | ListRootsResult | ElicitResult;

/** input requests under keys chosen by the server _(since 2026-07-28)_ */
export type InputRequests = Record<string, InputRequest>;

/** answers under the keys of the input requests they belong to _(since 2026-07-28)_ */
export type InputResponses = Record<string, InputResponse>;

/** parameters added when a client repeats a request with the input it was asked for _(since 2026-07-28)_ */
export type InputResponseParams = {
  /** answers to the input requests of the previous result */
  inputResponses?: InputResponses;
  /** state from the previous result, returned to the server unchanged */
  requestState?: string;
};

/** result telling the client to repeat the request with more input _(since 2026-07-28)_ */
export interface InputRequiredResult extends JsonRpcResultData {
  /** discriminator of an unfinished result */
  resultType: 'input_required';
  /** input the server needs before it can finish */
  inputRequests?: InputRequests;
  /** opaque state the client must return with the repeated request */
  requestState?: string;
}

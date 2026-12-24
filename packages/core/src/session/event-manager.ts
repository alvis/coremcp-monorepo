import { generateBase62Uuid } from '#id';

import { updateRequestFromEvent } from './request-manager';
import { updateActivityTimestamps } from './sync';

import type { RequestId } from '@coremcp/protocol';

import type {
  EventHook,
  SessionEvent,
  SessionEventInput,
  SessionRequest,
  SessionTimestamps,
} from './types';

/** mutable session state an event is recorded into */
export interface EventRecordingState {
  /** event history to append to */
  events: SessionEvent[];
  /** tracked requests to update */
  requests: Map<RequestId, SessionRequest>;
  /** activity timestamps to update */
  timestamps: SessionTimestamps;
  /** optional hook told about the event */
  onEvent?: EventHook;
}

/**
 * creates a fully-formed session event from partial data
 * @param partial event data with optional id, channelId and timestamp
 * @param channelId default channel id to use if not provided
 * @returns the complete session event
 */
export function createSessionEvent(
  partial: SessionEventInput,
  channelId: string,
): SessionEvent {
  const {
    id = generateBase62Uuid(),
    channelId: eventChannelId = channelId,
    occurredAt: timestamp = Date.now(),
    ...rest
  } = partial;

  return {
    id,
    channelId: eventChannelId,
    occurredAt: timestamp,
    ...rest,
  };
}

/**
 * records an event into session state and updates activity timestamps and requests
 * @param event the session event to record
 * @param state mutable session state to record it into
 */
export function recordEvent(
  event: SessionEvent,
  state: EventRecordingState,
): void {
  const { events, requests, timestamps, onEvent } = state;
  events.push(event);

  const updated = updateActivityTimestamps(
    event,
    timestamps.first,
    timestamps.last,
  );
  timestamps.first = updated.firstActivity;
  timestamps.last = updated.lastActivity;

  updateRequestFromEvent(requests, event);
  onEvent?.(event);
}

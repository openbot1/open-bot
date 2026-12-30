/**
 * Shared renderer-only tool/event display redaction.
 *
 * Keep one matcher and one set of depth/array limits across Chat, Agent Teams,
 * Event Log, AG-UI Activity Feed and Run Replay. Never use this helper for
 * tool execution or persistence.
 */
export {
  REDACTED_RUN_REPLAY_VALUE as REDACTED_TOOL_EVENT_VALUE,
  redactRunReplayValue as redactToolEventValue,
} from './runReplayRedaction';

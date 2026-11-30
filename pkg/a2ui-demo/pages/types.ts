export interface LogEntry {
  /** `in`: agent messages applied; `review`: one app-owned review attempt; `error`: protocol error. */
  kind: 'in' | 'review' | 'out' | 'error';
  summary: string;
  /** Expandable detail lines, such as raw messages or the action context. */
  details?: string[];
}

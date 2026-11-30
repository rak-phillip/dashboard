export interface LogEntry {
  /**
   * `in`: agent messages applied; `review`: one app-owned review attempt; `model`: a live model
   * step or note; `tool`: a read-only tool call; `error`: protocol, model or relay failure.
   */
  kind: 'in' | 'review' | 'out' | 'model' | 'tool' | 'error';
  summary: string;
  /** Expandable detail lines, such as raw messages or the action context. */
  details?: string[];
}

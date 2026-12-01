import type { ChangePlan } from '../live/change-plan';
import { reviewCopy } from '../live/cluster-tools';
import type { A2uiActionExtension, A2uiFieldChange, A2uiLookup } from './extensions';

type Json = Record<string, any>;

const decode = (segment: string) => segment.replace(/~1/g, '/').replace(/~0/g, '~');

/** Reads a JSON Pointer from an object; undefined when any segment is missing. */
export function readPointer(object: Json, pointer: string): unknown {
  return pointer.split('/').slice(1).map(decode).reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Json)[key] : undefined), object);
}

/**
 * Plans an extension's field change against the live resource: the replace (or add) operation,
 * guards that make the PATCH fail if the resource or the field changed since review, and the
 * before copy for the diff. The host then dry-runs, reviews and applies it like a built-in change.
 */
export async function planFieldChange(action: A2uiActionExtension & { handler: A2uiFieldChange }, type: string, live: Json, value: unknown, lookup: A2uiLookup): Promise<ChangePlan> {
  const { handler } = action;

  if (!live?.metadata?.name) {
    return { ok: false, reason: 'wrongTarget' };
  }

  const target = {
    kind: handler.kind, namespace: String(live.metadata.namespace ?? ''), name: String(live.metadata.name)
  };
  const from = readPointer(live, handler.path);

  // Field changes set scalar values (durations, ports, counts), like the built-in changes.
  if (typeof value !== 'string' && typeof value !== 'number') {
    return {
      ok: false, reason: 'unsupportedChange', detail: 'not a string or number'
    };
  }

  const problem = await handler.validate(value, live, lookup);

  if (problem) {
    return {
      ok: false, reason: 'unsupportedChange', detail: problem
    };
  }
  if (from === value) {
    return { ok: false, reason: 'unchanged' };
  }
  // The current value is guarded so the PATCH fails if it changed; only scalars can be guarded.
  if (from !== undefined && typeof from !== 'string' && typeof from !== 'number') {
    return { ok: false, reason: 'unsupportedChange' };
  }

  const guards = [
    {
      op: 'test' as const, path: '/metadata/resourceVersion', value: String(live.metadata.resourceVersion)
    },
    ...(from === undefined ? [] : [{
      op: 'test' as const, path: handler.path, value: from
    }]),
  ];

  return {
    ok:         true,
    change:     action.name,
    target,
    type,
    summary:    handler.summary(target, from, value),
    from,
    to:         value,
    operations: [{
      op: from === undefined ? 'add' : 'replace', path: handler.path, value
    }],
    guards,
    resourceVersion: live.metadata.resourceVersion,
    before:          reviewCopy(live),
  };
}

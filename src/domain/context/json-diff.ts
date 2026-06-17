export interface ContextDiff {
  readonly added: Record<string, unknown>;
  readonly removed: readonly string[];
  readonly changed: Readonly<Record<string, { readonly before: unknown; readonly after: unknown }>>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Shallow structural diff for snapshot history scrubber.
 * Deep paths are compared by reference equality at each level.
 */
export function diffObjects(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
): ContextDiff {
  if (!before) {
    return { added: { ...after }, removed: [], changed: {} };
  }

  const added: Record<string, unknown> = {};
  const removed: string[] = [];
  const changed: Record<string, { before: unknown; after: unknown }> = {};

  const beforeKeys = new Set(Object.keys(before));
  const afterKeys = new Set(Object.keys(after));

  for (const key of afterKeys) {
    if (!beforeKeys.has(key)) {
      added[key] = after[key];
      continue;
    }
    const b = before[key];
    const a = after[key];
    if (b === a) {
      continue;
    }
    if (isPlainObject(b) && isPlainObject(a)) {
      const nested = diffObjects(b, a);
      if (
        Object.keys(nested.added).length > 0 ||
        nested.removed.length > 0 ||
        Object.keys(nested.changed).length > 0
      ) {
        changed[key] = { before: b, after: a };
      }
    } else if (JSON.stringify(b) !== JSON.stringify(a)) {
      changed[key] = { before: b, after: a };
    }
  }

  for (const key of beforeKeys) {
    if (!afterKeys.has(key)) {
      removed.push(key);
    }
  }

  return { added, removed, changed };
}

function normalizeLossless(value: unknown, seen: Set<object>): unknown {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError(
        `Non-finite number in JSON tool output: ${String(value)}`,
      );
    }
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value !== "object") {
    throw new TypeError(
      `Unsupported JSON value type in tool output: ${typeof value}`,
    );
  }
  if (seen.has(value)) {
    throw new TypeError("Circular reference in JSON tool output");
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      for (let i = 0; i < value.length; i += 1) {
        const item: unknown = value[i];
        out.push(item === undefined ? null : normalizeLossless(item, seen));
      }
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry === undefined) continue;
      out[key] = normalizeLossless(entry, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function toLosslessJson<T>(value: T): T {
  return normalizeLossless(value, new Set()) as T;
}

export function findNonLosslessPath(
  value: unknown,
  currentPath = "$",
  seen: Set<object> = new Set(),
): string | null {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return null;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return `${currentPath} (non-finite number: ${String(value)})`;
    }
    if (Object.is(value, -0)) {
      return `${currentPath} (-0 is not lossless JSON)`;
    }
    return null;
  }
  if (typeof value !== "object") {
    return `${currentPath} (${typeof value} is not lossless JSON)`;
  }
  if (seen.has(value)) {
    return `${currentPath} (circular reference)`;
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const keys = Reflect.ownKeys(value);
      if (keys.length !== value.length + 1) {
        return `${currentPath} (sparse or non-plain array keys)`;
      }
      for (let i = 0; i < value.length; i += 1) {
        if (!Object.hasOwn(value, i)) {
          return `${currentPath}[${i}] (sparse array hole)`;
        }
        const nested = findNonLosslessPath(
          value[i],
          `${currentPath}[${i}]`,
          seen,
        );
        if (nested) return nested;
      }
      return null;
    }
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return `${currentPath} (non-plain prototype)`;
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        return `${currentPath}[Symbol] (symbol property key)`;
      }
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (!desc || !desc.enumerable || "get" in desc || "set" in desc) {
        return `${currentPath}.${key} (non-enumerable or accessor property)`;
      }
      const nested = findNonLosslessPath(
        desc.value,
        `${currentPath}.${key}`,
        seen,
      );
      if (nested) return nested;
    }
    return null;
  } finally {
    seen.delete(value);
  }
}

export function isLosslessJsonValue(value: unknown): boolean {
  return findNonLosslessPath(value) === null;
}

const warned = new Set<string>();

/** Logs a development warning once per key. Apps' own Jest suites get none, since they would repeat it in every test file. */
export function warnOnce(key: string, message: string): void {
  // Web bundlers other than Metro and Expo may not define __DEV__.
  if (typeof __DEV__ === 'undefined' || !__DEV__ || warned.has(key)) return;
  const inJest =
    typeof process !== 'undefined' && process.env?.JEST_WORKER_ID !== undefined;
  if (inJest) return;
  warned.add(key);
  console.warn(message);
}

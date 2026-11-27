/**
 * Assertions for the QA harness (TD-1-08, LN-05).
 *
 * An assertion records the expected and the observed value, so a pass can be
 * replayed by a different actor instead of trusted as a bare boolean.
 */

export interface Assertion {
  name: string;
  expected: string;
  actual: string;
  pass: boolean;
}

export interface AssertionSummary {
  total: number;
  passed: number;
  failed: number;
  pass: boolean;
}

export function assertEqual(name: string, expected: string, actual: string): Assertion {
  return { name, expected, actual, pass: expected === actual };
}

export function summarize(assertions: readonly Assertion[]): AssertionSummary {
  const passed = assertions.filter((assertion) => assertion.pass).length;
  const total = assertions.length;
  return { total, passed, failed: total - passed, pass: total > 0 && passed === total };
}

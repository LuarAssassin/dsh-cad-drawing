export interface GuardError {
  file: string;
  line: number;
  column: number;
  message: string;
}

const errors: GuardError[] = [];

export function report(
  file: string,
  source: string,
  offset: number,
  message: string,
): void {
  const before = source.slice(0, Math.max(0, offset));
  const parts = before.split("\n");
  const line = parts.length;
  const column = (parts.at(-1)?.length ?? 0) + 1;
  errors.push({ file, line, column, message });
}

export function getReportedErrors(): readonly GuardError[] {
  return errors;
}

export function clearReportedErrors(): void {
  errors.length = 0;
}

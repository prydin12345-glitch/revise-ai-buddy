// Only the server's leading review line is a warning. A quoted marker inside
// an answer, code block or explanation has no effect on the result.
export const reviewLine = /^⚠ \[Examly\] ([^\r\n]+)(?:\r?\n\r?\n|$)/;
export function hasMarkingWarning(feedback?: string | null): boolean {
  return !!feedback && reviewLine.test(feedback);
}

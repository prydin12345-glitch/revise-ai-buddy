/**
 * Time spent on an exam with no time limit, kept on this device so it carries
 * on after Save and quit. Timed exams never use this: their time left is saved
 * on the server.
 */
const keyFor = (examId: string, userId: string) => `exam:${examId}:user:${userId}:time-spent`;

/** `attempt` is when this sitting started. It is null on the very first visit,
 * before the server has created the attempt. */
export function readTimeSpent(examId: string, userId: string, attempt: string | null): number {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(examId, userId)) ?? 'null');
    const sameSitting = saved && (saved.attempt === null || saved.attempt === attempt);
    return sameSitting && Number.isSafeInteger(saved.seconds) && saved.seconds > 0 ? saved.seconds : 0;
  } catch {
    return 0;
  }
}

export function saveTimeSpent(examId: string, userId: string, attempt: string | null, seconds: number) {
  try { localStorage.setItem(keyFor(examId, userId), JSON.stringify({ attempt, seconds })); } catch { /* The clock still runs. */ }
}

export function clearTimeSpent(examId: string, userId: string) {
  try { localStorage.removeItem(keyFor(examId, userId)); } catch { /* Nothing to clear. */ }
}

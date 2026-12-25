// Use the same boundaries as generation, validation and PDF export.
import { splitProgrammingContent } from '../../supabase/functions/_shared/programming-content';
export * from '../../supabase/functions/_shared/programming-content';

export function containsCode(value: string) {
  return typeof value === 'string' && splitProgrammingContent(value).some(part => part.kind === 'code');
}

import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@4';
import { ownedFileReference } from './file-reference.ts';

Deno.serve(async req => {
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  const authorization = req.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return reply({ error: 'Sign in to clean up your files.' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await caller.auth.getUser(authorization.slice(7));
  if (authError || !user) return reply({ error: 'Sign in to clean up your files.' }, 401);
  try {
    const parsed = z.object({}).strict().safeParse(await req.json());
    if (!parsed.success) return reply({ error: 'No file paths or user IDs can be supplied.' }, 400);
    // This client is created only after caller verification. It checks references across
    // owners so a file reused by a shared paper is never removed. No private rows leave here.
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: queue, error } = await caller.from('pending_content_file_deletions').select('id,file_url').eq('user_id', user.id).limit(100);
    if (error) throw error;
    let pending = 0;
    for (const entry of queue || []) {
      const reference = ownedFileReference(entry.file_url, user.id, url);
      if (reference) {
        const variants = [...new Set([entry.file_url, reference.path, `${url}/storage/v1/object/public/${reference.bucket}/${reference.path}`])];
        const columns = [
          ['exams', 'file_url'], ['exams', 'specification_file_url'],
          ['practice_question_sets', 'specification_file_url'], ['practice_question_sets', 'example_questions_file_url'],
          ['resource_packs', 'source_file_url'], ['resource_packs', 'example_paper_url'],
        ];
        let retained = false;
        for (const [table, column] of columns) {
          const result = await admin.from(table).select('id', { head: true, count: 'exact' }).in(column, variants);
          if (result.error) throw result.error;
          if (result.count) { retained = true; break; }
        }
        if (!retained) {
          // Caller-scoped Storage permissions provide a second ownership check.
          const result = await caller.storage.from(reference.bucket).remove([reference.path]);
          if (result.error) { pending++; continue; }
        }
      }
      // External, shared, foreign-owned and malformed references are not ours to erase.
      const result = await caller.from('pending_content_file_deletions').delete().eq('id', entry.id).eq('user_id', user.id);
      if (result.error) pending++;
    }
    const remaining = await caller.from('pending_content_file_deletions').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
    if (remaining.error) throw remaining.error;
    return reply({ pending: Math.max(pending, remaining.count || 0) });
  } catch {
    return reply({ error: 'Uploaded-file cleanup is pending. You can safely retry cleanup without repeating deletion.' }, 500);
  }
});

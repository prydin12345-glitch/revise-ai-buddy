import {readPracticeResponses} from '../_shared/response-service.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { handleResponseDraft } from '../_shared/response-foundation.ts';
import { ExamRequestError, requireExamAccess } from '../_shared/exam-access.ts';
import { choiceParentIds, validChoiceRevision } from '../_shared/exam-question-choices.ts';
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Content-Type': 'application/json' };

async function saveExamChoices(client: ReturnType<typeof createClient<any>>, userId: string, body: Record<string, unknown>) {
    if (body.source !== 'exam' || typeof body.parentId !== 'string' ||
        !choiceParentIds(body.selectedParentIds) || !validChoiceRevision(body.expectedRevision))
        throw new ExamRequestError(400, 'Invalid question choices or revision');
    await requireExamAccess(client, body.parentId, userId);
    const { data, error } = await client.rpc('save_exam_question_choices', {
        p_exam_id: body.parentId,
        p_user_id: userId,
        p_selected_parent_ids: body.selectedParentIds,
        p_expected_revision: body.expectedRevision,
    });
    if (error?.code === '42501') throw new ExamRequestError(403, 'You do not have access to this exam.');
    if (error?.code === '22023') throw new ExamRequestError(400, 'Choose questions within the limits for each section.');
    if (error?.code === '55P03') throw new ExamRequestError(409, 'Question choices are locked for this submission.');
    if (error || !choiceParentIds(data?.selectedParentIds) || !validChoiceRevision(data?.revision))
        throw new ExamRequestError(503, 'Question choices could not be saved. Please retry.');
    return { selectedParentIds: data.selectedParentIds, revision: data.revision,
        ...(data.conflict === true ? { conflict: true } : {}) };
}

serve(async (req) => {
    if (req.method === 'OPTIONS')
        return new Response(null, { headers });
    if (req.method !== 'POST')
        return new Response(JSON.stringify({ error: 'POST required' }), { status: 405, headers });
    try {
        const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
        const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
        const { data: { user }, error } = await client.auth.getUser(token);
        if (error || !user)
            throw new ExamRequestError(401, 'Authentication required');
        const text = await req.text();
        if (new TextEncoder().encode(text).length > 131072)
            throw new ExamRequestError(413, 'Response too large');
        let body;
        try {
            body = JSON.parse(text);
        }
        catch {
            throw new ExamRequestError(400, 'Invalid JSON');
        }
        const result = body?.action === 'save_exam_choices'
            ? await saveExamChoices(client, user.id, body)
            : body?.action === 'questions' && body?.source === 'practice'
                ? await readPracticeResponses(client, user.id, body)
                : await handleResponseDraft(client, user.id, body);
        return new Response(JSON.stringify(result), { headers });
    }
    catch (e) {
        return new Response(JSON.stringify({ error: e instanceof ExamRequestError ? e.message : 'Response could not be processed' }), { status: e instanceof ExamRequestError ? e.status : 503, headers });
    }
});

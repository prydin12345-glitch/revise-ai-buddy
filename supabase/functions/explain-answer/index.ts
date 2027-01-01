import { launchAccess, unavailable } from "../_shared/launch-policy.ts";
import { creditKey, StudentCredits } from "../_shared/student-credits.ts";
import { providerFetch } from "../_shared/provider-usage.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logAIUsage } from "../_shared/usage-logger.ts";
import { sanitiseFeedback, FEEDBACK_FORMATTING_RULE } from "../_shared/sanitise-feedback.ts";
import { enforceRateLimit, rateLimitResponse } from "../_shared/rate-limiter.ts";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  let credits: StudentCredits | undefined;
  try {
    const { actionId, questionText, correctAnswer, studentAnswer, studentQuery, options } = await req.json();

    // ── AUTH + RATE LIMITING ───────────────────────────────────────────
    // Identify the caller and rate limit BEFORE spending AI money.
    const supabaseService = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const authHeaderCheck = req.headers.get('Authorization');
    if (!authHeaderCheck) {
      return new Response(JSON.stringify({ error: "Unauthorised" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: { user: authedUser }, error: authCheckError } =
      await supabaseService.auth.getUser(authHeaderCheck.replace('Bearer ', ''));
    if (authCheckError || !authedUser) {
      return new Response(JSON.stringify({ error: "Unauthorised" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!launchAccess(authedUser).chat) return unavailable(corsHeaders);
    const rateCheck = await enforceRateLimit(supabaseService, authedUser.id, 'explain-answer', {
      dailyLimit: 100,
      burstLimit: 12,
      burstWindowMinutes: 10,
    });
    if (!rateCheck.allowed) {
      return rateLimitResponse(rateCheck, corsHeaders);
    }
    // ───────────────────────────────────────────────────────────────────

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");

    const optionsText = options && Array.isArray(options)
      ? `\nThe answer options were:\n${options.map((o: any, i: number) => `${String.fromCharCode(65 + i)}) ${typeof o === 'string' ? o : o.text}`).join('\n')}`
      : '';

    const systemPrompt = `You are a concise, helpful tutor. A student is reviewing an exam question they got wrong. 
Explain clearly and briefly why the correct answer is right. Keep your response under 150 words. 
Use simple language appropriate for the student's level. Do not repeat the full question back to them.
${FEEDBACK_FORMATTING_RULE}`;

    const userPrompt = `Question: ${questionText}
${optionsText}
Correct answer: ${correctAnswer}
Student's answer: ${studentAnswer || 'No answer provided'}
Student asks: "${studentQuery}"

Give a brief, clear explanation.`;

    credits = new StudentCredits(supabaseService, authedUser.id, "tutoring",
      await creditKey("explain-answer", actionId ?? [questionText, studentAnswer, studentQuery]));
    await credits.reserve();
    const response = await providerFetch(supabaseService, authedUser.id, "explain-answer")("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const status = response.status;
      if (status === 429) {
        return new Response(JSON.stringify({ error: "Rate limit exceeded, please try again shortly." }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (status === 402) {
        return new Response(JSON.stringify({ error: "AI usage limit reached." }), {
          status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      throw new Error(`AI gateway error: ${status}`);
    }

    const data = await response.json();
    const explanation = sanitiseFeedback(data.choices?.[0]?.message?.content || "Sorry, I couldn't generate an explanation.");

    // Log usage
    try {
      const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const authHeader = req.headers.get('Authorization');
      if (authHeader) {
        const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
        if (user) {
          const usage = data.usage || {};
          await logAIUsage(supabase, {
            userId: user.id,
            feature: 'explain_answer',
            model: 'google/gemini-3-flash-preview',
            inputTokens: usage.prompt_tokens || 0,
            outputTokens: usage.completion_tokens || 0,
            cacheHit: false,
          });
        }
      }
    } catch { /* non-critical */ }

    await credits.finish(!!data.choices?.[0]?.message?.content?.trim());
    return new Response(JSON.stringify({ explanation }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("explain-answer error:", error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } finally {
    await credits?.finish(false);
  }
});

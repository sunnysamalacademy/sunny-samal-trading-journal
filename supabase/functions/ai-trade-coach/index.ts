import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return json({ error: "Please log in to use AI Trade Coach." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    if (!supabaseUrl || !supabaseAnonKey || !openAiKey) {
      return json({ error: "AI Coach is not configured yet. Please contact the administrator." }, 503);
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return json({ error: "Your session is invalid. Please log in again." }, 401);

    const body = await req.json().catch(() => ({}));
    const language = ["English", "Hindi", "Gujarati"].includes(body?.language) ? body.language : "English";

    const { data: trades, error: tradesError } = await supabase
      .from("trades")
      .select("trade_date,symbol,option_type,trade_side,entry_price,exit_price,quantity,charges,pnl,strategy,mood_before,mood_after,mistake_type,followed_plan")
      .eq("user_id", userData.user.id)
      .order("trade_date", { ascending: false })
      .limit(100);

    if (tradesError) return json({ error: "Could not read your trade history." }, 400);
    if (!trades?.length) return json({ error: "AI review માટે પહેલાં ઓછામાં ઓછો એક trade save કરો." }, 400);

    const compactTrades = trades.map((t) => ({
      date: t.trade_date,
      symbol: t.symbol,
      type: t.option_type,
      side: t.trade_side,
      entry: Number(t.entry_price || 0),
      exit: Number(t.exit_price || 0),
      quantity: Number(t.quantity || 0),
      charges: Number(t.charges || 0),
      netPnl: Number(t.pnl || 0),
      strategy: t.strategy || "",
      moodBefore: t.mood_before || "",
      moodAfter: t.mood_after || "",
      mistake: t.mistake_type || "",
      followedPlan: t.followed_plan,
    }));

    const systemPrompt = `You are SUNNY SAMAL Trading Journal's educational AI Trade Coach. Analyse only the supplied historical journal records. Respond in ${language}. Use simple, practical language and clear headings: 1) Overall Summary, 2) What Is Working, 3) Risk & Mistake Patterns, 4) Psychology & Discipline, 5) Three Action Steps. Use actual figures from the records where possible. Clearly mention the sample size and limitations. Never invent missing data, never predict market direction, never recommend a specific trade, security, option, entry, exit or position size, and never promise profits. This is educational journal analysis, not financial advice. If the sample is small, say so.`;

    const aiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${openAiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.3,
        max_tokens: 1200,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Review my latest ${compactTrades.length} saved trades (maximum 100):\n${JSON.stringify(compactTrades)}` },
        ],
      }),
    });

    const result = await aiResponse.json().catch(() => ({}));
    if (!aiResponse.ok) {
      console.error("OpenAI request failed:", aiResponse.status, result?.error?.message || "Unknown error");
      return json({ error: "AI review could not be generated right now. Please try again later." }, 502);
    }

    const review = result?.choices?.[0]?.message?.content;
    if (typeof review !== "string" || !review.trim()) {
      return json({ error: "AI returned an empty review. Please try again." }, 502);
    }

    return json({ review, tradesAnalysed: compactTrades.length, language });
  } catch (error) {
    console.error("AI Trade Coach error:", error);
    return json({ error: "Something went wrong while preparing your AI review." }, 500);
  }
});

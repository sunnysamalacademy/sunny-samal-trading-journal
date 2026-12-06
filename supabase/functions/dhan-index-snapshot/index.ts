// Supabase Edge Function: dhan-index-snapshot
// Fetches the last available index prices from Dhan without exposing Dhan REST calls to browser CORS.
// Credentials are used for this request only and are never stored.

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://www.sunnysamal.in",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!jwt || !supabaseUrl || !anonKey) return json(401, { error: "Please sign in again." });

  const authCheck = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${jwt}` },
  });
  if (!authCheck.ok) return json(401, { error: "Your session is invalid or expired. Please sign in again." });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "Invalid request." }); }
  const clientId = String(body.clientId || "").trim();
  const accessToken = String(body.accessToken || "").trim();
  if (!/^\d{8,12}$/.test(clientId)) return json(400, { error: "Please enter a valid Dhan Client ID." });
  if (accessToken.length < 30 || accessToken.length > 4096) return json(400, { error: "Please enter a valid Dhan Access Token." });

  try {
    const response = await fetch("https://api.dhan.co/v2/marketfeed/ltp", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "access-token": accessToken,
        "client-id": clientId,
      },
      body: JSON.stringify({ IDX_I: [13, 25, 51] }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const safePayload = payload && typeof payload === "object"
        ? Object.fromEntries(Object.entries(payload).filter(([key]) => !/token|secret|authorization|client.?id/i.test(key)))
        : payload;
      const message = payload?.message || payload?.errorMessage || payload?.error || ("Dhan API HTTP " + response.status);
      return json(502, {
        error: String(message),
        dhanHttpStatus: response.status,
        dhanResponse: safePayload ?? null,
      });
    }
    const group = payload?.data?.IDX_I || {};
    const prices: Record<string, number> = {};
    for (const id of [13, 25, 51]) {
      const item = group[String(id)] || group[id];
      const price = Number(item?.last_price ?? item?.LTP ?? item?.ltp);
      if (Number.isFinite(price) && price > 0) prices[String(id)] = price;
    }
    return json(200, { success: true, prices, count: Object.keys(prices).length });
  } catch {
    return json(502, { error: "Supabase could not connect to Dhan market data. Please retry." });
  }
});

// Supabase Edge Function: dhan-trade-preview
// Fetches Dhan trade history for the authenticated user without storing credentials
// or writing imported rows into the journal. This is a safe preview-only first phase.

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

function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value + "T00:00:00Z"));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!jwt || !supabaseUrl || !anonKey) {
    return json(401, { error: "Please sign in again before connecting Dhan." });
  }

  // Validate the caller's Supabase session. Never trust a user_id supplied by the browser.
  const authCheck = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${jwt}` },
  });
  if (!authCheck.ok) return json(401, { error: "Your session is invalid or expired. Please sign in again." });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "Invalid request." }); }

  const clientId = String(body.clientId || "").trim();
  const accessToken = String(body.accessToken || "").trim();
  const fromDate = body.fromDate;
  const toDate = body.toDate;

  if (!/^\d{8,12}$/.test(clientId)) return json(400, { error: "Please enter a valid Dhan Client ID." });
  if (accessToken.length < 30 || accessToken.length > 4096) return json(400, { error: "Please enter a valid Dhan Access Token." });
  if (!validDate(fromDate) || !validDate(toDate) || fromDate > toDate) {
    return json(400, { error: "Please select a valid date range." });
  }
  const days = (Date.parse(toDate + "T00:00:00Z") - Date.parse(fromDate + "T00:00:00Z")) / 86400000;
  if (days > 30) return json(400, { error: "For the first secure test, select a maximum 31-day date range." });

  const allTrades: unknown[] = [];
  try {
    // DhanHQ v2 trade-history endpoint. Page numbers start at 0; documented auth header is access-token.
    // Continue page-by-page until Dhan returns an empty page. Do not assume a
    // fixed page size: stopping when a page has fewer than 100 rows can omit trades.
    const maxPages = 100;
    let reachedLastPage = false;
    for (let page = 0; page < maxPages; page++) {
      const url = `https://api.dhan.co/v2/trades/${fromDate}/${toDate}/${page}`;
      const response = await fetch(url, {
        method: "GET",
        headers: { "Accept": "application/json", "access-token": accessToken },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const status = response.status;
        return json(status === 401 || status === 403 ? 401 : 502, {
          error: status === 401 || status === 403
            ? "Dhan rejected this Access Token. Generate a fresh token and try again."
            : "Dhan could not return trade history. Please try again later.",
        });
      }
      const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
      if (rows.length === 0) {
        reachedLastPage = true;
        break;
      }
      for (const row of rows) {
        if (row && typeof row === "object") {
          const item = row as Record<string, unknown>;
          if (item.dhanClientId && String(item.dhanClientId) !== clientId) {
            return json(403, { error: "The Client ID does not match the Dhan account returned by the API." });
          }
          allTrades.push(item);
        }
      }
    }
    if (!reachedLastPage) {
      return json(502, {
        error: "Trade history is larger than the safe preview limit. Please split the date range into smaller periods.",
      });
    }
  } catch {
    return json(502, { error: "Could not connect to Dhan. Please try again." });
  }

  // Deliberately return a preview only. Credentials are not persisted and no journal rows are changed.
  return json(200, {
    success: true,
    count: allTrades.length,
    trades: allTrades,
    message: "Dhan trade history loaded securely. Review the preview before importing.",
  });
});

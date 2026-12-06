# DhanHQ trade import — secure setup

## Current phase: authenticated preview only

The `dhan-trade-preview` Supabase Edge Function:
- requires a valid signed-in Supabase user session;
- sends the Dhan Access Token only from the browser to this function over HTTPS;
- calls DhanHQ v2 trade history for a maximum 31-day date range;
- does not save the Dhan token, Client ID, or imported trades;
- returns a preview only. It does not place, modify, or cancel orders.

## Deploy

1. In Supabase Dashboard, open the project connected to this website.
2. Open Edge Functions and create a function named `dhan-trade-preview`.
3. Copy the contents of `supabase/functions/dhan-trade-preview/index.ts` into its editor and deploy.
4. Keep JWT verification enabled. The function also verifies the caller's session against Supabase Auth.
5. Do not add the Dhan Access Token or Client ID as project secrets. The user enters them only when requesting a preview; they are not persisted.

## Dhan endpoint

Uses `GET https://api.dhan.co/v2/trades/{from-date}/{to-date}/{page-number}` with the `access-token` header.

## Important

This is not yet a production multi-customer broker integration. Dhan's personal access token belongs to its account holder and must not be shared between journal customers. A public customer-facing broker connection requires the appropriate Dhan partner/consent onboarding and a separate secure credential-storage design. The next phase is preview review, safe grouping of partial fills into completed trades, duplicate protection, and explicit import confirmation.

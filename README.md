# GaiRakshak (Goa Cattle Watch)

1. **Supabase:** create a project and run `supabase/schema.sql` in the SQL Editor (tables, RLS, photo bucket, Realtime).
2. **Zones:** replace the placeholder emails (and check coordinates) in `data/panchayats.json`.
3. **Vercel:** push to GitHub, import the repo (Vite preset), add every variable from `.env.example`, deploy.
4. **WhatsApp:** in Meta for Developers, set the webhook to `https://YOUR-APP.vercel.app/api/webhook` with your `WA_VERIFY_TOKEN`, and subscribe to `messages`. `WA_APP_SECRET` is under App settings > Basic. Use a permanent system user token.
5. **Gmail:** turn on 2-Step Verification and create an App Password.

Local: `npm install`, then `npx vercel dev` (runs the site and `/api`).

Before launch: check the current free-tier limits and terms of Vercel, Supabase, Gemini, Meta and CARTO.

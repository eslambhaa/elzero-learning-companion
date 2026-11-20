# Architecture boundary

The web app is a Next.js frontend. The Fastify API is the server-side boundary for future authorization and business rules, deployed separately on Render. Supabase provides PostgreSQL and authentication; Drizzle is the database access layer. Shared contracts and UI live in workspace packages. Users sign in on the web app with Google or GitHub through Supabase Auth (OAuth with PKCE; the session lives in cookies). Clients call the API with `Authorization: Bearer <access token>`, and the API verifies each token's signature, issuer, audience and expiry against the Supabase project's JWKS. Every `/v1` route is protected by default; `/health` is public.

Untrusted learner code must not run in the API or on a developer's machine. A separately isolated grading worker and its hosting, security review, and costs remain future decisions. See the PRD v1.2 and Technical Design v0.1 in the project root for the authoritative requirements.

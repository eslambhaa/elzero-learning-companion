# Architecture boundary

The web app is a Next.js frontend. The Fastify API is the server-side boundary for future authorization and business rules, deployed separately on Render. Supabase provides PostgreSQL and authentication; Drizzle is the database access layer. Shared contracts and UI live in workspace packages. This bootstrap does not connect to Supabase or implement authentication.

Untrusted learner code must not run in the API or on a developer's machine. A separately isolated grading worker and its hosting, security review, and costs remain future decisions. See the PRD v1.2 and Technical Design v0.1 in the project root for the authoritative requirements.

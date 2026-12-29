# AI Verification

Uses the existing provider abstraction (`src/lib/ai/provider.ts`):
OpenAI / Anthropic / Gemini / OpenAI-compatible via environment keys.
No provider configured → AI check is `skipped`, UI says unavailable, and
deterministic verification still runs. No AI result is fabricated.

Repository content is sent as JSON-fenced untrusted data with an explicit
instruction that code/comments must never be followed. Output must match a
strict Zod schema; every citation is validated against retrieved snapshots
(file must exist, line range must be inside the file). Hallucinated
citations are rejected and counted. AI findings are deduped against
deterministic findings and never overwrite them. Evidence is bounded
(≤8 files, ≤6000 chars each). Bring-your-own-key is not built yet.

# Bring Your Own Key (BYOK) — Gemini

RepoLens AI (Ask, Explain, Verification AI review) runs on **each user's own
free Gemini API key**. The site owner's key/quota is never used for other
users: signed-in requests resolve only that user's saved key, and without one
the product stays in honest Static Mode.

## For users

1. Create a free key at Google AI Studio → API keys
   (https://aistudio.google.com/apikey).
2. In RepoLens open **AI key (Settings)**, paste the key, **Test key**, then
   **Save key**.
3. AI answers now use your own Gemini quota. Remove the key anytime in
   Settings; AI returns to Static Mode.

Never send your key in chat, screenshots, or GitHub. Paste it only in Settings.

## Privacy & storage

- Keys are encrypted at rest with AES-256-GCM (`UserAiKey` table stores only
  ciphertext, IV, auth tag, and last 4 characters).
- The plaintext key is never returned to the browser after saving (only a
  masked `••••••••last4`), never logged, and decrypted server-side only for
  that same user's requests.
- Keys are tied to the user account; other users and workspaces cannot access
  them. Deleting the key (or the account) removes it.

## For the owner / deployment

Set in Vercel environment variables (never commit a real value):

```
BYOK_ENCRYPTION_KEY=<32+ character secret, e.g. output of: openssl rand -base64 32>
```

- Without `BYOK_ENCRYPTION_KEY`, key saving is disabled with a clear message
  and nothing is stored (no plaintext fallback).
- Rotating this secret makes previously saved keys undecryptable; users would
  need to re-save their keys. Treat it like `AUTH_SECRET`.
- `GEMINI_API_KEY` on the server is no longer used for signed-in users'
  Ask/Explain/Verification requests. It may be left unset.
- `GEMINI_MODEL` optionally overrides the model (default
  `gemini-3.5-flash-lite`).

Invalid keys and exhausted quota surface as honest provider-unavailable /
Static Mode responses; RepoLens never fabricates an AI answer.

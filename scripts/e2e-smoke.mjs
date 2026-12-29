/** Public smoke check only: landing + login reachable. Not authenticated E2E.
 *  Usage: BASE_URL=https://repolens-gray-chi.vercel.app node scripts/e2e-smoke.mjs */
const base = process.env.BASE_URL || "http://localhost:3000";
for (const path of ["/", "/login"]) {
  const res = await fetch(base + path, { redirect: "follow" });
  const text = await res.text();
  if (!res.ok || !/RepoLens/i.test(text)) { console.error(`FAIL ${path} ${res.status}`); process.exit(1); }
  console.log(`OK ${path} ${res.status}`);
}

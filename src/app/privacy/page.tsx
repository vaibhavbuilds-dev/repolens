import Link from "next/link";

export const metadata = { title: "Privacy & data retention — RepoLens" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-16 text-neutral-200">
      <p className="text-xs font-semibold uppercase tracking-[0.3em] text-blue-300">RepoLens</p>
      <h1 className="mt-4 text-4xl font-semibold text-white">Privacy &amp; data retention</h1>
      <p className="mt-4 text-sm text-neutral-400">Last updated: 2 January 2027. Plain words, no dark patterns.</p>
      <section className="mt-10 space-y-6 leading-relaxed">
        <div>
          <h2 className="text-xl font-semibold text-white">What we store</h2>
          <p className="mt-2">Your GitHub login identity (login, name, avatar, verified email), the repositories you import (file contents and static-analysis results, so search, graphs and citations work), workspace memberships, usage counts, and — only if you add one — your Gemini API key, encrypted at rest. Imported code is read statically and never executed.</p>
        </div>
        <div>
          <h2 className="text-xl font-semibold text-white">Private repositories</h2>
          <p className="mt-2">Private-repo import uses your own GitHub OAuth token. The token stays inside your encrypted session cookie, is never shown to the browser, is not stored in our database, and is used only server-side for your imports. Sign out, let the session expire, or revoke RepoLens in GitHub Settings to end that access. Private project data is visible only to you and workspace members you invite.</p>
        </div>
        <div>
          <h2 className="text-xl font-semibold text-white">Public demo</h2>
          <p className="mt-2">The demo at /demo is a bundled sample project, open to everyone without login, read-only. It contains no user data.</p>
        </div>
        <div>
          <h2 className="text-xl font-semibold text-white">AI answers</h2>
          <p className="mt-2">AI answers run on your own Gemini key from Settings. Relevant code snippets are sent to Google for that answer; nobody else uses your quota. Without a key, RepoLens works in static mode and sends nothing to an AI provider.</p>
        </div>
        <div>
          <h2 className="text-xl font-semibold text-white">Retention</h2>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            <li>Projects and account data: kept until you delete the project or your account.</li>
            <li>GitHub webhook delivery records: deleted after 90 days.</li>
            <li>Expired workspace invitations: deleted after 30 days.</li>
            <li>Analysis run history: deleted after 180 days.</li>
            <li>Workspace audit events: deleted after 365 days.</li>
          </ul>
        </div>
        <div>
          <h2 className="text-xl font-semibold text-white">Deletion</h2>
          <p className="mt-2">Deleting a project deletes its files, analysis, health scans, conversations and PR records. Deleting your account (DELETE /api/settings/account while signed in) deletes your projects, workspaces you own, saved AI key and memberships. Backups held by our hosting/database providers expire on their own schedules; we do not keep a separate copy.</p>
        </div>
        <div>
          <h2 className="text-xl font-semibold text-white">What we never do</h2>
          <p className="mt-2">We never ask for your GitHub password, never sell your data, and never execute imported code.</p>
        </div>
      </section>
      <p className="mt-12 text-sm"><Link href="/" className="text-blue-300 underline">Back to RepoLens</Link></p>
    </main>
  );
}

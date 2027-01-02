import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { prisma } from "@/lib/db";
import { fetchVerifiedEmails } from "@/lib/githubEmails";
import { GITHUB_OAUTH_SCOPE } from "@/lib/githubConnection";

type GitHubProfile = {
  id?: number | string;
  login?: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

export const { handlers, auth, signIn, signOut } = NextAuth({
  // repo scope lets a signed-in user import their own private repositories.
  // Existing users must sign in again once to grant the new scope.
  providers: [GitHub({ authorization: { params: { scope: GITHUB_OAUTH_SCOPE } } })],
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,
  },
  callbacks: {
    async jwt({ token, account, profile }) {
      if (account?.provider !== "github" || !profile) return token;

      const github = profile as GitHubProfile;
      const githubId = String(github.id ?? token.sub ?? "");
      const githubLogin = github.login?.trim();

      if (!githubId || !githubLogin) return token;

      // Keep the OAuth token only inside this encrypted JWT. It is never
      // copied into the session object, so the browser never sees it.
      // Server routes read it via getGitHubTokenFromRequest for private
      // repository import/reanalyze by this same user.
      if (account.access_token) token.githubAccessToken = account.access_token;

      const verifiedEmails = account.access_token ? await fetchVerifiedEmails(account.access_token) : [];
      const existing = await prisma.user.findUnique({ where: { githubId }, select: { email: true, emailVerified: true, verifiedEmailsJson: true } });
      const priorVerified: string[] = (() => { try { return JSON.parse(existing?.verifiedEmailsJson ?? "[]"); } catch { return []; } })();
      const allVerified = verifiedEmails.length ? verifiedEmails : priorVerified;
      const primaryVerified = allVerified[0] ?? null;
      const user = await prisma.user.upsert({
        where: { githubId },
        create: {
          githubId, githubLogin, name: github.name ?? githubLogin,
          email: primaryVerified ?? github.email ?? null,
          emailVerified: Boolean(primaryVerified),
          verifiedEmailsJson: JSON.stringify(allVerified),
          image: github.avatar_url ?? null,
        },
        update: {
          githubLogin, name: github.name ?? githubLogin,
          email: primaryVerified ?? existing?.email ?? github.email ?? null,
          emailVerified: Boolean(primaryVerified),
          verifiedEmailsJson: JSON.stringify(allVerified),
          image: github.avatar_url ?? null,
        },
        select: { id: true, githubLogin: true },
      });

      token.userId = user.id;
      token.githubLogin = user.githubLogin;

      const initialOwnerLogin = process.env.AUTH_INITIAL_OWNER_GITHUB_LOGIN?.trim();
      if (
        initialOwnerLogin &&
        initialOwnerLogin.toLowerCase() === user.githubLogin.toLowerCase()
      ) {
        await prisma.project.updateMany({
          where: { userId: null, sourceType: { not: "DEMO" } },
          data: { userId: user.id },
        });
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user && token.userId) {
        session.user.id = String(token.userId);
        session.user.githubLogin = String(token.githubLogin ?? "");
      }
      return session;
    },
  },
});

import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { prisma } from "@/lib/db";
import { fetchVerifiedEmails } from "@/lib/githubEmails";

type GitHubProfile = {
  id?: number | string;
  login?: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [GitHub({ authorization: { params: { scope: "read:user user:email" } } })],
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

      // Real verification only: ask GitHub which addresses it has verified.
      // A profile email string is never treated as verified. If the API
      // cannot establish verification, keep any previously verified address
      // instead of erasing it, and never mark unverified as verified.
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

      // Optional, explicit migration for a single trusted initial owner.
      // Set AUTH_INITIAL_OWNER_GITHUB_LOGIN to adopt pre-auth local projects.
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

import { credentialsSchema } from "@pulse/core";
import { getDb, users, verifyPassword } from "@pulse/db";
import { eq } from "drizzle-orm";
import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import GitHub from "next-auth/providers/github";
import type { Provider } from "next-auth/providers";

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}

const providers: Provider[] = [
  Credentials({
    name: "Email",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
    },
    async authorize(raw) {
      const parsed = credentialsSchema.safeParse(raw);
      if (!parsed.success) return null;
      const user = await getDb().query.users.findFirst({
        where: eq(users.email, parsed.data.email),
      });
      if (!user?.passwordHash) return null;
      if (!(await verifyPassword(parsed.data.password, user.passwordHash))) return null;
      return { id: user.id, email: user.email, name: user.name, image: user.image };
    },
  }),
];

// GitHub sign-in is enabled when its OAuth credentials are configured.
if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) {
  providers.push(GitHub);
}

export const githubEnabled = providers.length > 1;

/** Finds or creates the local user for an OAuth sign-in. */
async function upsertOAuthUser(profile: {
  email: string;
  name?: string | null;
  image?: string | null;
}) {
  const db = getDb();
  const existing = await db.query.users.findFirst({ where: eq(users.email, profile.email) });
  if (existing) return existing.id;
  const [created] = await db
    .insert(users)
    .values({ email: profile.email, name: profile.name ?? null, image: profile.image ?? null })
    .returning({ id: users.id });
  if (!created) throw new Error("Could not create user");
  return created.id;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers,
  callbacks: {
    async jwt({ token, user, account }) {
      if (user && account?.provider === "credentials") {
        token.uid = user.id;
      } else if (user?.email && account) {
        token.uid = await upsertOAuthUser({
          email: user.email,
          name: user.name,
          image: user.image,
        });
      }
      return token;
    },
    session({ session, token }) {
      if (typeof token.uid === "string") session.user.id = token.uid;
      return session;
    },
  },
});

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth, githubEnabled } from "@/auth";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { githubLoginAction } from "./actions";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl: raw } = await searchParams;
  // Only allow redirects within the app.
  const callbackUrl = raw?.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard";
  if ((await auth())?.user) redirect(callbackUrl);

  const demo =
    process.env.SHOW_DEMO_LOGIN !== "false"
      ? {
          email: process.env.DEMO_EMAIL ?? "demo@pulse.dev",
          password: process.env.DEMO_PASSWORD ?? "pulse-demo",
        }
      : null;

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted/30 px-4">
      <Logo />
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Sign in</CardTitle>
          <CardDescription>
            {demo ? "The demo account is filled in for you." : "Use your email and password."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <LoginForm callbackUrl={callbackUrl} demo={demo} />
          {githubEnabled && (
            <>
              <div className="relative text-center text-xs text-muted-foreground after:absolute after:inset-x-0 after:top-1/2 after:-z-10 after:border-t">
                <span className="bg-card px-2">or</span>
              </div>
              <form action={githubLoginAction}>
                <input type="hidden" name="callbackUrl" value={callbackUrl} />
                <Button type="submit" variant="outline" className="w-full">
                  Continue with GitHub
                </Button>
              </form>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

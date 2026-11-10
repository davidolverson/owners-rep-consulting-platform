import { redirect } from "next/navigation";
import { Suspense } from "react";

import { LoginForm } from "@/components/auth/login-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getSession } from "@/lib/auth/session";

export const metadata = {
  title: "Admin sign in",
};

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/admin");

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Admin sign in</CardTitle>
          <CardDescription>
            Restricted area. Acme Advisory staff only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/*
           * Same client-only shape as the public intake form: LoginForm reads
           * search params, so it is excluded from the server render and the
           * card body was empty until the JS landed. A sign-in card with a
           * title and nothing under it reads as a broken page, and this is the
           * screen Alex hits first.
           */}
          <Suspense
            fallback={
              <div className="space-y-6">
                <p role="status" className="sr-only">
                  Loading the sign-in form.
                </p>
                {[0, 1].map((row) => (
                  <div key={row} aria-hidden className="space-y-2">
                    <div className="h-3 w-20 bg-foreground/10" />
                    <div className="h-12 w-full border border-border bg-background" />
                  </div>
                ))}
                <div aria-hidden className="h-12 w-full bg-foreground/10" />
              </div>
            }
          >
            <LoginForm />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

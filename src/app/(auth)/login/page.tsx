"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LogIn } from "lucide-react";
import { getSession, signIn, signOut } from "next-auth/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthFormSkeleton, AuthHeader } from "@/components/scl/auth-header";
import { PasswordField } from "@/components/scl/password-field";
import { getDefaultWorkspace, getSafeCallbackPath } from "@/lib/auth-routing";
import { loginSchema, type LoginInput } from "@/lib/schemas/auth.schema";
import {
  AMBIGUOUS_LOGIN_CODE,
  AMBIGUOUS_LOGIN_MESSAGE,
} from "@/lib/auth-errors";

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = getSafeCallbackPath(params.get("callbackUrl"));
  // The verify screen passes the handle it just activated. Prefilling it keeps a
  // browser's saved login for another account (often an admin) from being the
  // one that gets submitted.
  const prefilledIdentifier =
    params.get("identifier")?.trim().slice(0, 254) ?? "";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: prefilledIdentifier, password: "" },
  });

  // Name the account this browser is already signed in as, so nobody is
  // carried into someone else's workspace without noticing.
  const [activeHandle, setActiveHandle] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getSession()
      .then((session) => {
        if (active) setActiveHandle(session?.user?.name ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function switchAccount() {
    await signOut({ redirect: false });
    setActiveHandle(null);
    router.refresh();
  }

  async function onSubmit(values: LoginInput) {
    try {
      const result = await Promise.race([
        signIn("credentials", {
          ...values,
          redirect: false,
        }),
        new Promise<null>((resolve) => {
          window.setTimeout(() => resolve(null), 15_000);
        }),
      ]);
      if (!result) {
        toast.error(
          "Sign-in is taking too long. Check your connection and try again.",
        );
        return;
      }
      if (result.error) {
        // The password was right, but it fits more than one account on this
        // inbox — telling them "wrong credentials" would send them to reset a
        // password that works.
        toast.error(
          result.code === AMBIGUOUS_LOGIN_CODE
            ? AMBIGUOUS_LOGIN_MESSAGE
            : "Unable to sign in with those credentials",
        );
        return;
      }

      let destination = callbackUrl;
      if (!destination) {
        const session = await getSession();
        destination = getDefaultWorkspace(session?.user?.role).href;
      }

      toast.success("Welcome back");
      router.replace(destination);
      router.refresh();
    } catch {
      toast.error("Couldn't sign you in. Please try again in a moment.");
    }
  }

  return (
    <>
      <AuthHeader
        icon={LogIn}
        eyebrow="Account access"
        title="Welcome back"
        description="Sign in with your username or email, and your password."
      />

      {activeHandle ? (
        <div
          role="status"
          className="border-border bg-muted/40 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
        >
          <span className="text-muted-foreground">
            Signed in as{" "}
            <span className="text-foreground font-medium">@{activeHandle}</span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            onClick={switchAccount}
          >
            Sign out to switch
          </Button>
        </div>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="identifier">Username or email</Label>
          <Input
            id="identifier"
            type="text"
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            className="min-h-11 rounded-[8px]"
            {...register("identifier")}
          />
          {errors.identifier ? (
            <p className="text-neg text-xs">{errors.identifier.message}</p>
          ) : null}
        </div>

        <PasswordField
          id="password"
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />

        <div className="flex justify-end">
          <Link
            href="/forgot-password"
            className="scl-link inline-flex min-h-11 items-center text-sm font-medium"
          >
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          className="min-h-11 w-full"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Signing in…" : "Log in"}
        </Button>
      </form>

      {/*
        Profiles carried over from the previous platform were imported without a
        password, so their first sign-in attempt can only fail. Nothing on this
        screen would tell them why, and "Forgot Password" reads as wrong to
        someone who never had one — so the claim route is named outright.
      */}
      <p className="border-border text-muted-foreground mt-6 border-t pt-5 text-center text-sm">
        Brought your record over from the previous platform?{" "}
        <Link
          href="/forgot-password"
          className="scl-link inline-flex min-h-11 items-center font-medium"
        >
          Claim your account
        </Link>{" "}
        to set a password.
      </p>

      <p className="text-muted-foreground mt-2 text-center text-sm">
        New to SCL?{" "}
        <Link
          href="/signup"
          className="scl-link inline-flex min-h-11 items-center font-medium"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, MailCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthHeader, AuthStatusNotice } from "@/components/scl/auth-header";
import {
  passwordResetRequestSchema,
  type PasswordResetRequestInput,
} from "@/lib/schemas/auth.schema";
import { requestPasswordResetAction } from "@/lib/actions/password-reset.action";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PasswordResetRequestInput>({
    resolver: zodResolver(passwordResetRequestSchema),
  });

  async function onSubmit(values: PasswordResetRequestInput) {
    const result = await requestPasswordResetAction(values);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <>
        <AuthHeader
          icon={MailCheck}
          eyebrow="Account Access"
          title="Check your email"
          description="If an eligible SCL account matches that username or email, a secure link to set your password is on the way."
        />
        <AuthStatusNotice
          tone="info"
          title="Request received"
          description="The link expires in one hour and can be used once."
        />
        <Button
          render={<Link href="/login" />}
          nativeButton={false}
          variant="outline"
          className="mt-5 min-h-11 w-full"
        >
          Return to log in
        </Button>
      </>
    );
  }

  return (
    <>
      <AuthHeader
        icon={KeyRound}
        eyebrow="Account Access"
        title="Set or reset your password"
        description="Request a single-use link. Use whichever you sign in with — your username or your email."
      />
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="identifier">Username or email</Label>
          <Input
            id="identifier"
            type="text"
            autoComplete="username"
            spellCheck={false}
            className="min-h-11 rounded-[8px]"
            {...register("identifier")}
          />
          {errors.identifier ? (
            <p className="text-neg text-xs">{errors.identifier.message}</p>
          ) : null}
        </div>
        <Button
          type="submit"
          className="min-h-11 w-full"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Requesting…" : "Send secure reset link"}
        </Button>
      </form>
      <p className="text-muted-foreground mt-6 text-center text-sm">
        Remembered it?{" "}
        <Link href="/login" className="scl-link font-medium">
          Return to login
        </Link>
      </p>
    </>
  );
}

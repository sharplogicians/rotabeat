"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { apiUrl } from "@/lib/api"
import {
  CheckCircle2,
  XCircle,
  Loader2,
  ArrowRight,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FieldLabel } from "@/components/ui/field"
import { RotaBeatLogo } from "@/components/brand/rotabeat-logo"
import { toast } from "sonner"

type VerifyStatus = "verifying" | "verified" | "error" | "missing"

function VerifyEmailContent() {
  const searchParams = useSearchParams()
  const token = searchParams.get("token")?.trim() || ""

  const [status, setStatus] = React.useState<VerifyStatus>(token ? "verifying" : "missing")
  const [message, setMessage] = React.useState<string>("")
  const [businessName, setBusinessName] = React.useState<string>("")
  const [resendEmail, setResendEmail] = React.useState("")
  const [resendLoading, setResendLoading] = React.useState(false)
  const [resendCooldown, setResendCooldown] = React.useState(0)
  const [resendSent, setResendSent] = React.useState(false)

  // Guard against React Strict Mode double-firing single-use token verification
  const attemptedTokenRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => clearInterval(timer)
  }, [resendCooldown])

  React.useEffect(() => {
    if (!token) {
      setStatus("missing")
      setMessage("No verification token was found in this link.")
      return
    }
    if (attemptedTokenRef.current === token) return
    attemptedTokenRef.current = token

    async function verify() {
      setStatus("verifying")
      try {
        const res = await fetch(apiUrl("/api/auth/verify-email"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        })
        const data = await res.json().catch(() => null)

        if (res.ok && data?.success) {
          setStatus("verified")
          setBusinessName(data.business?.name || "")
          setMessage(
            data.message || "Your email has been verified and your 7-day free trial is now active."
          )
        } else {
          setStatus("error")
          setMessage(
            data?.message || "This verification link is invalid, expired, or has already been used."
          )
        }
      } catch {
        setStatus("error")
        setMessage("Unable to verify your email right now. Please try again.")
      }
    }

    verify()
  }, [token])

  async function handleResend(e: React.FormEvent) {
    e.preventDefault()
    if (!resendEmail.trim() || resendLoading || resendCooldown > 0) return

    setResendLoading(true)
    try {
      const res = await fetch(apiUrl("/api/auth/resend-verification"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resendEmail.trim().toLowerCase() }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.message || "Please wait before requesting another email.")
        return
      }
      setResendSent(true)
      setResendCooldown(60)
      toast.success(
        data?.message || "If an unverified account matches this email, a new verification link has been sent."
      )
    } catch {
      toast.error("Unable to send verification email. Please try again.")
    } finally {
      setResendLoading(false)
    }
  }

  return (
    <div className="min-h-svh bg-slate-50 dark:bg-[#0b0f19] flex flex-col justify-between p-6 sm:p-10">
      <div className="max-w-md w-full mx-auto flex items-center justify-between">
        <Link href="/">
          <RotaBeatLogo size="md" priority />
        </Link>
        <Link
          href="/login"
          className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          Log In →
        </Link>
      </div>

      <main className="max-w-md w-full mx-auto my-10">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
          {status === "verifying" && (
            <div className="text-center space-y-4 py-4">
              <div className="size-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 mx-auto">
                <Loader2 className="size-6 animate-spin" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-heading text-xl font-bold text-foreground">
                  Verifying your email…
                </h1>
                <p className="text-sm text-muted-foreground">
                  Please wait a moment while we activate your RotaBeat workspace.
                </p>
              </div>
            </div>
          )}

          {status === "verified" && (
            <div className="text-center space-y-5 py-2">
              <div className="size-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mx-auto">
                <CheckCircle2 className="size-7" />
              </div>
              <div className="space-y-2">
                <h1 className="font-heading text-2xl font-bold text-foreground">Email verified!</h1>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {businessName ? (
                    <>
                      Your workspace for <strong className="text-foreground">{businessName}</strong> is now
                      active with a 7-day free trial.
                    </>
                  ) : (
                    message
                  )}
                </p>
              </div>
              <Link href="/login?verified=1" className="block w-full pt-1">
                <Button className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold h-10">
                  Continue to Login
                  <ArrowRight className="size-4 ml-2" />
                </Button>
              </Link>
            </div>
          )}

          {(status === "error" || status === "missing") && (
            <div className="space-y-5">
              <div className="text-center space-y-3">
                <div className="size-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center text-rose-600 dark:text-rose-400 mx-auto">
                  <XCircle className="size-6" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="font-heading text-xl font-bold text-foreground">
                    Verification link invalid or expired
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Mail className="size-3.5 text-indigo-500" />
                  Request a new verification link
                </p>
                <form onSubmit={handleResend} className="space-y-3">
                  <div className="space-y-1.5">
                    <FieldLabel htmlFor="resend-email">Registered Work Email</FieldLabel>
                    <Input
                      id="resend-email"
                      type="email"
                      placeholder="owner@yourbusiness.co.uk"
                      value={resendEmail}
                      onChange={(e) => setResendEmail(e.target.value)}
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={resendLoading || resendCooldown > 0 || !resendEmail.trim()}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white"
                  >
                    <RefreshCw className={`size-4 mr-2 ${resendLoading ? "animate-spin" : ""}`} />
                    {resendLoading
                      ? "Sending…"
                      : resendCooldown > 0
                        ? `Resend again in ${resendCooldown}s`
                        : "Send New Verification Link"}
                  </Button>
                </form>

                {resendSent && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 text-center">
                    If an unverified account exists for that email, a fresh link is on its way.
                  </p>
                )}
              </div>

              <div className="text-center pt-1">
                <Link
                  href="/login"
                  className="text-xs font-medium text-muted-foreground hover:text-indigo-600 underline"
                >
                  Already verified? Sign in to your account
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="max-w-md w-full mx-auto flex items-center justify-between text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="size-3.5 text-emerald-500" />
          RotaBeat Secure Verification
        </span>
        <div className="flex items-center gap-2">
          <Link href="/privacy-policy" className="hover:text-indigo-600 underline">
            Privacy
          </Link>
          <span>·</span>
          <Link href="/dpa" className="hover:text-indigo-600 underline">
            DPA
          </Link>
        </div>
      </footer>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-svh flex items-center justify-center bg-slate-50 dark:bg-[#0b0f19]">
          <Loader2 className="size-6 animate-spin text-indigo-600" />
        </div>
      }
    >
      <VerifyEmailContent />
    </React.Suspense>
  )
}

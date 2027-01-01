"use client"

import * as React from "react"
import Link from "next/link"
import { apiUrl } from "@/lib/api"
import {
  Building2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  Users,
  CalendarRange,
  ScanFace,
  AlertCircle,
  ArrowLeft,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { RotaBeatLogo, RotaBeatIcon } from "@/components/brand/rotabeat-logo"
import { toast } from "sonner"

type FieldErrors = Record<string, string>

const EMAIL_ERROR_MESSAGE = "Please enter a valid work email address."
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Returns an error message when the email is empty, incomplete (e.g. "owner" or "owner@x"), or malformed. */
function validateEmail(value: string): string {
  return EMAIL_REGEX.test(value.trim()) ? "" : EMAIL_ERROR_MESSAGE
}

function focusFieldSoon(id: string) {
  if (typeof window === "undefined") return
  window.setTimeout(() => document.getElementById(id)?.focus(), 0)
}

function evaluatePasswordStrength(password: string) {
  const checks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    special: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password),
  }
  const score = Object.values(checks).filter(Boolean).length
  const label =
    score === 0 ? "" : score <= 1 ? "Weak" : score === 2 ? "Fair" : score === 3 ? "Good" : "Strong"
  const barColor =
    score <= 1
      ? "bg-rose-500"
      : score === 2
        ? "bg-amber-500"
        : score === 3
          ? "bg-blue-500"
          : "bg-emerald-500"

  return { checks, score, label, barColor, valid: score === 4 }
}

export default function SignupPage() {
  // Form fields
  const [businessName, setBusinessName] = React.useState("")
  const [locationName, setLocationName] = React.useState("")
  const [locationAddress, setLocationAddress] = React.useState("")
  const [locationTown, setLocationTown] = React.useState("")
  const [locationPostalCode, setLocationPostalCode] = React.useState("")
  const [locationPhone, setLocationPhone] = React.useState("")
  const [ownerFirstName, setOwnerFirstName] = React.useState("")
  const [ownerLastName, setOwnerLastName] = React.useState("")
  const [ownerEmail, setOwnerEmail] = React.useState("")
  const [phone, setPhone] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [timeZone, setTimeZone] = React.useState("Europe/London")
  const [country, setCountry] = React.useState("UK")
  const [termsAccepted, setTermsAccepted] = React.useState(false)
  const [dpaAccepted, setDpaAccepted] = React.useState(false)

  // UI state
  const [showPassword, setShowPassword] = React.useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [step, setStep] = React.useState<1 | 2 | 3 | 4>(1)
  const lastStepChangeAt = React.useRef(0)
  // Post-signup confirmation state
  const [submittedState, setSubmittedState] = React.useState<{
    email: string
    businessName: string
    trialDays: number
    warning?: string
    devVerifyUrl?: string
  } | null>(null)
  const [resendLoading, setResendLoading] = React.useState(false)
  const [resendCooldown, setResendCooldown] = React.useState(0)

  const strength = React.useMemo(() => evaluatePasswordStrength(password), [password])

  React.useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => clearInterval(timer)
  }, [resendCooldown])

  const clearFieldError = (field: string) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
    if (formError) setFormError(null)
  }

  const setFieldError = (field: string, message: string) => {
    setFieldErrors((prev) => {
      const next = { ...prev }
      if (message) next[field] = message
      else delete next[field]
      return next
    })
  }

  // Validate when the user leaves a field (incomplete values like "owner" are caught immediately)
  function handleEmailBlur() {
    if (!ownerEmail.trim()) return // empty is reported on submit
    setFieldError("ownerEmail", validateEmail(ownerEmail))
  }

  function handlePasswordBlur() {
    if (!password) return
    setFieldError("password", strength.valid ? "" : "Password must meet all requirements below.")
    if (confirmPassword) {
      setFieldError("confirmPassword", password === confirmPassword ? "" : "Passwords do not match.")
    }
  }

  function handleConfirmPasswordBlur() {
    if (!confirmPassword) return
    setFieldError("confirmPassword", password === confirmPassword ? "" : "Passwords do not match.")
  }

  function handleNext() {
    const errs: FieldErrors = {}
    if (step === 1) {
      if (businessName.trim().length < 2) {
        errs.businessName = "Business name must be at least 2 characters."
      }
    }
    if (step === 2) {
      if (locationName.trim().length < 2) {
        errs["location.name"] = "Location name must be at least 2 characters."
      }
      if (locationAddress.trim().length < 2) {
        errs["location.address"] = "Street address is required."
      }
      if (locationTown.trim().length < 2) {
        errs["location.town"] = "City / Town is required."
      }
      if (locationPhone.trim() && !/^[+\d\s()-]{6,20}$/.test(locationPhone.trim())) {
        errs["location.phone"] = "Phone number must be 6–20 valid characters."
      }
    }
    if (step === 3) {
      if (!ownerFirstName.trim()) errs.ownerFirstName = "First name is required."
      if (!ownerLastName.trim()) errs.ownerLastName = "Last name is required."
    }
    if (Object.keys(errs).length > 0) {
      // Show the error inline on the field (no duplicate top banner) and focus it
      setFieldErrors(errs)
      setFormError(null)
      const firstKey = Object.keys(errs)[0]
      const idByKey: Record<string, string> = {
        "location.name": "locationName",
        "location.address": "locationAddress",
        "location.town": "locationTown",
        "location.phone": "locationPhone",
      }
      focusFieldSoon(idByKey[firstKey] ?? firstKey)
      return
    }
    setFieldErrors({})
    setFormError(null)
    lastStepChangeAt.current = Date.now()
    setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s))
  }

  function handleBack() {
    setFormError(null)
    setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    // Ignore a stray submit fired by the same click that moved us to the last step
    if (Date.now() - lastStepChangeAt.current < 400) return
    if (step < 4) {
      handleNext()
      return
    }

    const nextErrors: FieldErrors = {}
    if (businessName.trim().length < 2) {
      nextErrors.businessName = "Business name must be at least 2 characters."
    }
    if (locationName.trim().length < 2) {
      nextErrors["location.name"] = "Location name must be at least 2 characters."
    }
    if (locationAddress.trim().length < 2) {
      nextErrors["location.address"] = "Street address is required."
    }
    if (locationTown.trim().length < 2) {
      nextErrors["location.town"] = "City / Town is required."
    }
    if (locationPhone.trim() && !/^[+\d\s()-]{6,20}$/.test(locationPhone.trim())) {
      nextErrors["location.phone"] = "Phone number must be 6–20 valid characters."
    }
    if (!ownerFirstName.trim()) {
      nextErrors.ownerFirstName = "First name is required."
    }
    if (!ownerLastName.trim()) {
      nextErrors.ownerLastName = "Last name is required."
    }
    const emailError = validateEmail(ownerEmail)
    if (emailError) {
      nextErrors.ownerEmail = emailError
    }
    if (!strength.valid) {
      nextErrors.password = "Password must meet all requirements below."
    }
    if (password !== confirmPassword) {
      nextErrors.confirmPassword = "Passwords do not match."
    }
    if (!termsAccepted) {
      nextErrors.termsAccepted = "You must accept the Terms of Service and Privacy Policy."
    }
    if (!dpaAccepted) {
      nextErrors.dpaAccepted = "You must accept the Data Processing Agreement (DPA)."
    }

    if (Object.keys(nextErrors).length > 0) {
      // Field-level errors are shown inline under each field (no duplicate top banner)
      setFieldErrors(nextErrors)
      setFormError(null)
      const keys = Object.keys(nextErrors)
      if (keys.includes("businessName")) setStep(1)
      else if (keys.some((k) => k.startsWith("location."))) setStep(2)
      else if (keys.includes("ownerFirstName") || keys.includes("ownerLastName")) setStep(3)
      else {
        const focusOrder = ["ownerEmail", "password", "confirmPassword"]
        const firstFocusable = focusOrder.find((k) => keys.includes(k))
        if (firstFocusable) focusFieldSoon(firstFocusable)
      }
      return
    }

    setLoading(true)
    setFieldErrors({})
    setFormError(null)

    try {
      const res = await fetch(apiUrl("/api/auth/signup"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: businessName.trim(),
          location: {
            name: locationName.trim(),
            address: locationAddress.trim(),
            town: locationTown.trim(),
            postalCode: locationPostalCode.trim() || null,
            phone: locationPhone.trim() || null,
          },
          ownerFirstName: ownerFirstName.trim(),
          ownerLastName: ownerLastName.trim(),
          ownerEmail: ownerEmail.trim().toLowerCase(),
          phone: phone.trim() || null,
          password,
          confirmPassword,
          timeZone,
          country,
          termsAccepted: true,
          dpaAccepted: true,
        }),
      })

      const data = await res.json().catch(() => null)

      if (!res.ok || !data?.success) {
        if (data?.fieldErrors && typeof data.fieldErrors === "object") {
          setFieldErrors(data.fieldErrors)
          // Jump back to the step that owns the first server-reported error
          const keys = Object.keys(data.fieldErrors)
          if (keys.includes("businessName")) setStep(1)
          else if (keys.some((k) => k.startsWith("location."))) setStep(2)
          else if (keys.includes("ownerFirstName") || keys.includes("ownerLastName")) setStep(3)
        }
        const msg =
          data?.message ||
          (res.status === 429
            ? "Too many signup attempts. Please wait a few minutes and try again."
            : "Could not create your account. Please review the form and try again.")
        setFormError(msg)
        toast.error(msg)
        return
      }

      toast.success("Business account created! Check your email to verify.")
      setSubmittedState({
        email: data.owner?.email || ownerEmail.trim().toLowerCase(),
        businessName: data.business?.name || businessName.trim(),
        trialDays: data.subscription?.trialDays ?? 7,
        warning: data.warning,
        devVerifyUrl: data.devVerifyUrl,
      })
      setResendCooldown(60)
    } catch {
      const msg = "Unable to connect to the server. Please check your connection and try again."
      setFormError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  async function handleResendVerification() {
    if (!submittedState || resendLoading || resendCooldown > 0) return
    setResendLoading(true)
    try {
      const res = await fetch(apiUrl("/api/auth/resend-verification"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: submittedState.email }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error(data?.message || "Please wait before requesting another verification email.")
        return
      }
      toast.success(data?.message || "Verification email resent! Please check your inbox.")
      if (data?.devVerifyUrl) {
        setSubmittedState((prev) => (prev ? { ...prev, devVerifyUrl: data.devVerifyUrl } : prev))
      }
      setResendCooldown(60)
    } catch {
      toast.error("Could not resend email right now. Please try again.")
    } finally {
      setResendLoading(false)
    }
  }

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      {/* Left Column — Form or Confirmation */}
      <div className="flex flex-col justify-between p-6 sm:p-8 md:p-12">
        <div className="flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 hover:opacity-95 transition-opacity">
            <RotaBeatLogo size="md" priority />
          </Link>
          <Link
            href="/login"
            className="text-xs font-medium text-muted-foreground hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
          >
            Already have an account? <span className="font-semibold text-indigo-600 dark:text-indigo-400">Log in</span>
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-md flex-col gap-6 py-8">
          {submittedState ? (
            /* Post-Signup Verification Screen */
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
              <div className="size-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <Mail className="size-6" />
              </div>

              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  <Sparkles className="size-3" />
                  {submittedState.trialDays}-Day Free Trial Ready
                </span>
                <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
                  Verify your email address
                </h1>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  We&apos;ve created your workspace for{" "}
                  <strong className="text-foreground">{submittedState.businessName}</strong> and sent a verification
                  link to <strong className="text-foreground">{submittedState.email}</strong>.
                </p>
              </div>

              {submittedState.warning && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-3.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  <span>{submittedState.warning}</span>
                </div>
              )}

              {submittedState.devVerifyUrl && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 dark:bg-indigo-950/40 dark:border-indigo-900 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-indigo-800 dark:text-indigo-300">
                    Local Dev Mode (SMTP not configured)
                  </p>
                  <p className="text-[11px] text-indigo-700/90 dark:text-indigo-300/80">
                    Use this direct link to complete email verification locally:
                  </p>
                  <Link href={submittedState.devVerifyUrl} className="block">
                    <Button size="sm" className="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs">
                      Verify Email Now (Local Dev)
                      <ArrowRight className="size-3.5 ml-1.5" />
                    </Button>
                  </Link>
                </div>
              )}

              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-4 space-y-2 text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">What happens next?</p>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Open the verification email from RotaBeat (check spam/junk if needed).</li>
                  <li>Click the secure verification link (valid for 24 hours).</li>
                  <li>Sign in to launch your guided onboarding checklist.</li>
                </ol>
              </div>

              <div className="flex flex-col gap-2.5 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResendVerification}
                  disabled={resendLoading || resendCooldown > 0}
                  className="w-full"
                >
                  <RefreshCw className={`size-4 mr-2 ${resendLoading ? "animate-spin" : ""}`} />
                  {resendLoading
                    ? "Sending email…"
                    : resendCooldown > 0
                      ? `Resend verification email (${resendCooldown}s)`
                      : "Resend verification email"}
                </Button>

                <Link href="/login" className="w-full">
                  <Button className="w-full bg-indigo-600 hover:bg-indigo-700 text-white">
                    Go to Login
                    <ArrowRight className="size-4 ml-2" />
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            /* Signup Form */
            <>
              <div className="flex flex-col gap-1.5">
                <div className="inline-flex items-center gap-1.5 w-fit px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                  <Sparkles className="size-3.5" />
                  7-Day Free Trial
                </div>
                <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground mt-1">
                  Create your business account
                </h1>
                <p className="text-sm text-muted-foreground">
                  Set up your RotaBeat workspace in under 2 minutes.
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive flex items-start gap-2"
                >
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center gap-1.5" aria-label={`Step ${step} of 4`}>
                {([
                  { n: 1, label: "Business" },
                  { n: 2, label: "Location" },
                  { n: 3, label: "Your name" },
                  { n: 4, label: "Account" },
                ] as const).map((s, i) => (
                  <React.Fragment key={s.n}>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`flex size-6 items-center justify-center rounded-full text-[11px] font-bold transition-colors ${
                          step > s.n
                            ? "bg-emerald-500 text-white"
                            : step === s.n
                              ? "bg-indigo-600 text-white"
                              : "bg-slate-200 dark:bg-slate-800 text-muted-foreground"
                        }`}
                      >
                        {step > s.n ? <Check className="size-3.5" /> : s.n}
                      </span>
                      <span
                        className={`text-[11px] sm:text-xs font-medium whitespace-nowrap ${
                          step === s.n ? "text-foreground" : "text-muted-foreground hidden sm:inline"
                        }`}
                      >
                        {s.label}
                      </span>
                    </div>
                    {i < 3 && (
                      <div
                        className={`h-px flex-1 min-w-2 ${step > s.n ? "bg-emerald-500" : "bg-slate-200 dark:bg-slate-800"}`}
                      />
                    )}
                  </React.Fragment>
                ))}
              </div>

              <form onSubmit={handleSubmit} noValidate>
                <FieldGroup className="gap-4">
                  {step === 1 && (
                  <>
                  <Field>
                    <FieldLabel htmlFor="businessName">Business Name</FieldLabel>
                    <Input
                      id="businessName"
                      type="text"
                      placeholder="e.g. Northern Table Hospitality Ltd"
                      value={businessName}
                      onChange={(e) => {
                        setBusinessName(e.target.value)
                        clearFieldError("businessName")
                      }}
                      aria-invalid={Boolean(fieldErrors.businessName)}
                      required
                    />
                    {fieldErrors.businessName && (
                      <p className="text-xs text-destructive mt-1">{fieldErrors.businessName}</p>
                    )}
                  </Field>
                  </>
                  )}

                  {step === 2 && (
                  <>
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-foreground">Add your first location</p>
                      <p className="text-xs text-muted-foreground">
                        Tell us where your team works. You can add more branches later from Manage Locations.
                      </p>
                    </div>

                    <Field>
                      <FieldLabel htmlFor="locationName">Location Name *</FieldLabel>
                      <Input
                        id="locationName"
                        type="text"
                        placeholder="e.g. Bride Leeds Cafe"
                        value={locationName}
                        onChange={(e) => {
                          setLocationName(e.target.value)
                          clearFieldError("location.name")
                        }}
                        aria-invalid={Boolean(fieldErrors["location.name"])}
                        required
                      />
                      {fieldErrors["location.name"] && (
                        <p className="text-xs text-destructive mt-1">{fieldErrors["location.name"]}</p>
                      )}
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="locationAddress">Street Address *</FieldLabel>
                      <Input
                        id="locationAddress"
                        type="text"
                        placeholder="e.g. 14 Boar Lane"
                        value={locationAddress}
                        onChange={(e) => {
                          setLocationAddress(e.target.value)
                          clearFieldError("location.address")
                        }}
                        aria-invalid={Boolean(fieldErrors["location.address"])}
                        required
                      />
                      {fieldErrors["location.address"] && (
                        <p className="text-xs text-destructive mt-1">{fieldErrors["location.address"]}</p>
                      )}
                    </Field>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field>
                        <FieldLabel htmlFor="locationTown">City / Town *</FieldLabel>
                        <Input
                          id="locationTown"
                          type="text"
                          placeholder="Leeds"
                          value={locationTown}
                          onChange={(e) => {
                            setLocationTown(e.target.value)
                            clearFieldError("location.town")
                          }}
                          aria-invalid={Boolean(fieldErrors["location.town"])}
                          required
                        />
                        {fieldErrors["location.town"] && (
                          <p className="text-xs text-destructive mt-1">{fieldErrors["location.town"]}</p>
                        )}
                      </Field>

                      <Field>
                        <FieldLabel htmlFor="locationPostalCode">
                          Postal Code <span className="text-muted-foreground font-normal">(Optional)</span>
                        </FieldLabel>
                        <Input
                          id="locationPostalCode"
                          type="text"
                          placeholder="LS1 5EL"
                          value={locationPostalCode}
                          onChange={(e) => {
                            setLocationPostalCode(e.target.value)
                            clearFieldError("location.postalCode")
                          }}
                        />
                      </Field>
                    </div>

                    <Field>
                      <FieldLabel htmlFor="locationPhone">
                        Location Phone <span className="text-muted-foreground font-normal">(Optional)</span>
                      </FieldLabel>
                      <Input
                        id="locationPhone"
                        type="tel"
                        inputMode="numeric"
                        maxLength={13}
                        placeholder="Numbers only"
                        value={locationPhone}
                        onChange={(e) => {
                          setLocationPhone(e.target.value.replace(/\D/g, "").slice(0, 13))
                          clearFieldError("location.phone")
                        }}
                        aria-invalid={Boolean(fieldErrors["location.phone"])}
                      />
                      {fieldErrors["location.phone"] && (
                        <p className="text-xs text-destructive mt-1">{fieldErrors["location.phone"]}</p>
                      )}
                    </Field>
                  </>
                  )}

                  {step === 3 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field>
                      <FieldLabel htmlFor="ownerFirstName">First Name</FieldLabel>
                      <Input
                        id="ownerFirstName"
                        type="text"
                        autoComplete="given-name"
                        placeholder="Aisha"
                        value={ownerFirstName}
                        onChange={(e) => {
                          setOwnerFirstName(e.target.value)
                          clearFieldError("ownerFirstName")
                        }}
                        aria-invalid={Boolean(fieldErrors.ownerFirstName)}
                        required
                      />
                      {fieldErrors.ownerFirstName && (
                        <p className="text-xs text-destructive mt-1">{fieldErrors.ownerFirstName}</p>
                      )}
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="ownerLastName">Last Name</FieldLabel>
                      <Input
                        id="ownerLastName"
                        type="text"
                        autoComplete="family-name"
                        placeholder="Khan"
                        value={ownerLastName}
                        onChange={(e) => {
                          setOwnerLastName(e.target.value)
                          clearFieldError("ownerLastName")
                        }}
                        aria-invalid={Boolean(fieldErrors.ownerLastName)}
                        required
                      />
                      {fieldErrors.ownerLastName && (
                        <p className="text-xs text-destructive mt-1">{fieldErrors.ownerLastName}</p>
                      )}
                    </Field>
                  </div>
                  )}

                  {step === 4 && (
                  <>
                  <Field>
                    <FieldLabel htmlFor="ownerEmail">Work Email</FieldLabel>
                    <Input
                      id="ownerEmail"
                      type="email"
                      autoComplete="email"
                      placeholder="owner@yourbusiness.co.uk"
                      value={ownerEmail}
                      onChange={(e) => {
                        setOwnerEmail(e.target.value)
                        clearFieldError("ownerEmail")
                      }}
                      onBlur={handleEmailBlur}
                      aria-invalid={Boolean(fieldErrors.ownerEmail)}
                      required
                    />
                    {fieldErrors.ownerEmail && (
                      <p className="text-xs text-destructive mt-1">{fieldErrors.ownerEmail}</p>
                    )}
                  </Field>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field>
                      <FieldLabel htmlFor="phone">
                        Phone <span className="text-muted-foreground font-normal">(Optional)</span>
                      </FieldLabel>
                      <Input
                        id="phone"
                        type="tel"
                        autoComplete="tel"
                        placeholder="+44 7700 900123"
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value)
                          clearFieldError("phone")
                        }}
                        aria-invalid={Boolean(fieldErrors.phone)}
                      />
                      {fieldErrors.phone && (
                        <p className="text-xs text-destructive mt-1">{fieldErrors.phone}</p>
                      )}
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="timeZone">Time Zone</FieldLabel>
                      <select
                        id="timeZone"
                        value={timeZone}
                        onChange={(e) => setTimeZone(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <option value="Europe/London">UK (Europe/London)</option>
                        <option value="Europe/Dublin">Ireland (Europe/Dublin)</option>
                        <option value="Europe/Paris">Central Europe (Europe/Paris)</option>
                        <option value="UTC">UTC</option>
                      </select>
                    </Field>
                  </div>

                  <Field>
                    <FieldLabel htmlFor="password">Password</FieldLabel>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="At least 8 characters"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value)
                          clearFieldError("password")
                        }}
                        onBlur={handlePasswordBlur}
                        className="pr-10"
                        aria-invalid={Boolean(fieldErrors.password)}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        tabIndex={-1}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                        title={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>

                    {/* Password strength bar & requirements */}
                    <div className="mt-2 space-y-2">
                      {password.length > 0 && (
                        <div className="flex items-center gap-2">
                          <div className="flex-1 grid grid-cols-4 gap-1 h-1.5">
                            {[1, 2, 3, 4].map((step) => (
                              <div
                                key={step}
                                className={`rounded-full transition-colors ${strength.score >= step ? strength.barColor : "bg-slate-200 dark:bg-slate-800"
                                  }`}
                              />
                            ))}
                          </div>
                          <span className="text-[11px] font-medium text-muted-foreground">{strength.label}</span>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-1 text-[11px]">
                        {[
                          { ok: strength.checks.length, text: "8+ characters" },
                          { ok: strength.checks.upper, text: "Uppercase letter (A–Z)" },
                          { ok: strength.checks.lower, text: "Lowercase letter (a–z)" },
                          { ok: strength.checks.special, text: "Special character (!@#$...)" },
                        ].map((rule) => (
                          <span
                            key={rule.text}
                            className={`flex items-center gap-1 ${rule.ok ? "text-emerald-600 dark:text-emerald-400 font-medium" : "text-muted-foreground"
                              }`}
                          >
                            <Check className={`size-3 shrink-0 ${rule.ok ? "opacity-100" : "opacity-35"}`} />
                            {rule.text}
                          </span>
                        ))}
                      </div>
                    </div>
                    {fieldErrors.password && (
                      <p className="text-xs text-destructive mt-1">{fieldErrors.password}</p>
                    )}
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="confirmPassword">Confirm Password</FieldLabel>
                    <div className="relative">
                      <Input
                        id="confirmPassword"
                        type={showConfirmPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value)
                          clearFieldError("confirmPassword")
                        }}
                        onBlur={handleConfirmPasswordBlur}
                        className="pr-10"
                        aria-invalid={Boolean(fieldErrors.confirmPassword)}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        tabIndex={-1}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                        title={showConfirmPassword ? "Hide password" : "Show password"}
                      >
                        {showConfirmPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                    {fieldErrors.confirmPassword && (
                      <p className="text-xs text-destructive mt-1">{fieldErrors.confirmPassword}</p>
                    )}
                  </Field>

                  {/* Required Legal Agreements (unchecked by default) */}
                  <div className="space-y-3 pt-1">
                    <div>
                      <div className="flex items-start gap-2.5">
                        <Checkbox
                          id="termsAccepted"
                          checked={termsAccepted}
                          onCheckedChange={(checked) => {
                            setTermsAccepted(Boolean(checked))
                            clearFieldError("termsAccepted")
                          }}
                          className="mt-0.5"
                        />
                        <label
                          htmlFor="termsAccepted"
                          className="text-xs text-muted-foreground leading-relaxed cursor-pointer select-none"
                        >
                          I agree to the{" "}
                          <Link
                            href="/terms-of-service"
                            target="_blank"
                            className="font-medium text-indigo-600 dark:text-indigo-400 underline"
                          >
                            Terms of Service
                          </Link>{" "}
                          and{" "}
                          <Link
                            href="/privacy-policy"
                            target="_blank"
                            className="font-medium text-indigo-600 dark:text-indigo-400 underline"
                          >
                            Privacy Policy
                          </Link>
                          .
                        </label>
                      </div>
                      {fieldErrors.termsAccepted && (
                        <p className="text-xs text-destructive mt-1 pl-6">{fieldErrors.termsAccepted}</p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-start gap-2.5">
                        <Checkbox
                          id="dpaAccepted"
                          checked={dpaAccepted}
                          onCheckedChange={(checked) => {
                            setDpaAccepted(Boolean(checked))
                            clearFieldError("dpaAccepted")
                          }}
                          className="mt-0.5"
                        />
                        <label
                          htmlFor="dpaAccepted"
                          className="text-xs text-muted-foreground leading-relaxed cursor-pointer select-none"
                        >
                          I accept the{" "}
                          <Link
                            href="/dpa"
                            target="_blank"
                            className="font-medium text-indigo-600 dark:text-indigo-400 underline"
                          >
                            UK GDPR Data Processing Agreement (DPA)
                          </Link>{" "}
                          on behalf of my organisation.
                        </label>
                      </div>
                      {fieldErrors.dpaAccepted && (
                        <p className="text-xs text-destructive mt-1 pl-6">{fieldErrors.dpaAccepted}</p>
                      )}
                    </div>
                  </div>

                  {/* Hidden default country field kept in state for future expansion */}
                  <input type="hidden" name="country" value={country} onChange={(e) => setCountry(e.target.value)} />

                  </>
                  )}

                  <div className="flex items-center gap-2.5 pt-1">
                    {step > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleBack}
                        disabled={loading}
                        className="h-10"
                      >
                        <ArrowLeft className="size-4 mr-1.5" />
                        Back
                      </Button>
                    )}
                    {step < 4 ? (
                      <Button
                        key="btn-continue"
                        type="button"
                        onClick={handleNext}
                        className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold h-10"
                      >
                        Continue
                        <ArrowRight className="size-4 ml-2" />
                      </Button>
                    ) : (
                      <Button
                        key="btn-submit"
                        type="submit"
                        disabled={loading}
                        className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold h-10"
                      >
                        {loading ? "Creating your workspace…" : "Start 7-Day Free Trial"}
                        {!loading && <ArrowRight className="size-4 ml-2" />}
                      </Button>
                    )}
                  </div>
                </FieldGroup>
              </form>
            </>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>RotaBeat Workforce System</span>
          <div className="flex items-center gap-2">
            <Link href="/terms-of-service" className="hover:text-indigo-600 underline">
              Terms
            </Link>
            <span>·</span>
            <Link href="/privacy-policy" className="hover:text-indigo-600 underline">
              Privacy
            </Link>
            <span>·</span>
            <Link href="/dpa" className="hover:text-indigo-600 underline">
              DPA
            </Link>
          </div>
        </div>
      </div>

      {/* Right Column — Value Prop & Pay-As-You-Go Overview */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#4F46E5] via-[#4338CA] to-[#312E81] p-12 text-white lg:flex shadow-2xl">
        <div
          className="absolute inset-0 opacity-[0.08]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)",
            backgroundSize: "36px 36px",
          }}
        />
        <div className="absolute -right-16 -top-16 opacity-15 pointer-events-none">
          <RotaBeatIcon size={340} />
        </div>

        <div className="relative z-10 flex flex-col gap-3">
          <span className="w-fit rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-indigo-100 backdrop-blur-sm">
            7-Day Free Trial
          </span>
          <h2 className="font-heading text-3xl font-extrabold tracking-tight text-white leading-tight">
            Launch your isolated workforce portal in minutes.
          </h2>
          <p className="text-sm text-indigo-100/85 max-w-md leading-relaxed">
            Every business gets its own dedicated locations, staff profiles, rotas, biometric clock-in app, and payroll
            exports — with zero setup fees.
          </p>
        </div>

        <div className="relative z-10 flex flex-col gap-3.5 my-auto">
          {[
            {
              icon: Building2,
              title: "Multi-Branch Ready",
              text: "Add locations, assign site managers, and oversee all branches from one owner login.",
            },
            {
              icon: ScanFace,
              title: "Biometric FaceNet Clock-In App",
              text: "Eliminate buddy punching with 128-dimensional facial verification and audit photos.",
            },
            {
              icon: CalendarRange,
              title: "Rota to Payroll in One Flow",
              text: "Publish weekly shifts, resolve late arrivals, approve hours, and export clean CSVs.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="flex items-start gap-3.5 rounded-xl bg-white/10 p-4 border border-white/10 backdrop-blur-md"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/20 text-white">
                <item.icon className="size-4" />
              </div>
              <div>
                <p className="text-sm font-bold text-white">{item.title}</p>
                <p className="text-xs leading-relaxed text-indigo-100/85 mt-0.5">{item.text}</p>
              </div>
            </div>
          ))}

          {/* Transparent Pay-As-You-Go Summary */}
          <div className="rounded-xl bg-white/15 p-4 border border-white/20 backdrop-blur-md mt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-indigo-100 flex items-center gap-1.5">
                <Users className="size-3.5" />
                Simple Pay-As-You-Go After Trial
              </span>
              <span className="text-xs font-bold bg-emerald-400/20 text-emerald-200 px-2 py-0.5 rounded-full">
                £4 / active staff / mo
              </span>
            </div>
            <p className="text-xs text-indigo-100/85 mt-2 leading-relaxed">
              No minimum employee count — add 1, 3, 5, or 100+ staff and pay only £4/month per active employee after your
              7-day free trial. Owner &amp; Head Office accounts are free.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-indigo-200/80 border-t border-white/10 pt-4">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="size-4 text-emerald-300" />
            UK GDPR &amp; DPA 2018 Compliant
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5 text-emerald-300" />
            Cancel anytime
          </span>
        </div>
      </div>
    </div>
  )
}

"use client"

import * as React from "react"
import Link from "next/link"
import { apiUrl } from "@/lib/api"
import {
  CheckCircle2,
  Circle,
  Sparkles,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Rocket,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

interface OnboardingStep {
  step: number
  key: string
  title: string
  description: string
  href: string
  optional: boolean
  completed: boolean
}

interface OnboardingPayload {
  business: {
    id: string
    name: string
    status: string
  }
  subscription: {
    planCode: string
    status: string
    trialEndsAt: string | null
  } | null
  trialDaysRemaining: number | null
  progress: {
    welcomeViewed: boolean
    percentComplete: number
    dismissedAt: string | null
    completedAt: string | null
  }
  percentComplete: number
  steps: OnboardingStep[]
}

export function OnboardingWizard({ isOwner }: { isOwner: boolean }) {
  const [data, setData] = React.useState<OnboardingPayload | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [collapsed, setCollapsed] = React.useState(false)
  const [updating, setUpdating] = React.useState(false)

  const loadOnboarding = React.useCallback(async () => {
    if (!isOwner) {
      setLoading(false)
      return
    }
    try {
      const res = await fetch(apiUrl("/api/onboarding"))
      if (!res.ok) {
        setLoading(false)
        return
      }
      const json = await res.json()
      if (json.success) {
        setData(json)
        setCollapsed(Boolean(json.progress?.dismissedAt))
      }
    } catch {
      // Non-blocking widget
    } finally {
      setLoading(false)
    }
  }, [isOwner])

  React.useEffect(() => {
    loadOnboarding()
  }, [loadOnboarding])

  async function patchOnboarding(body: Record<string, any>) {
    if (updating) return
    setUpdating(true)
    try {
      const res = await fetch(apiUrl("/api/onboarding"), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (res.ok) {
        const json = await res.json()
        if (json.success && data) {
          setData({
            ...data,
            progress: json.progress,
            percentComplete: json.percentComplete,
            steps: json.steps,
          })
        }
      }
    } catch {
    } finally {
      setUpdating(false)
    }
  }

  if (!isOwner || loading || !data) return null

  // Once 100% complete and dismissed, hide permanently
  if (data.percentComplete >= 100 && data.progress.dismissedAt) {
    return null
  }

  const nextStep = data.steps.find((s) => !s.completed && !s.optional) || data.steps.find((s) => !s.completed)

  // Compact resume pill when collapsed
  if (collapsed) {
    return (
      <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="size-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Rocket className="size-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">
              Workspace Setup: {data.percentComplete}% complete
            </p>
            <p className="text-xs text-muted-foreground">
              {nextStep ? `Next: ${nextStep.title}` : "All setup steps complete!"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {data.subscription?.status === "trial" && data.trialDaysRemaining !== null && (
            <Badge variant="outline" className="text-xs bg-white dark:bg-slate-900">
              <Clock className="size-3 mr-1 text-indigo-600" />
              {data.trialDaysRemaining} {data.trialDaysRemaining === 1 ? "day" : "days"} left in trial
            </Badge>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={updating}
            onClick={() => {
              setCollapsed(false)
              patchOnboarding({ dismiss: false })
            }}
          >
            Resume Checklist
            <ChevronDown className="size-4 ml-1" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Card className="border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-br from-indigo-50/60 via-white to-white dark:from-indigo-950/30 dark:via-slate-900 dark:to-slate-900 shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-indigo-600 hover:bg-indigo-600 text-white text-[11px]">
                <Sparkles className="size-3 mr-1" />
                Getting Started
              </Badge>
              {data.subscription?.status === "trial" && data.trialDaysRemaining !== null && (
                <Badge variant="outline" className="text-[11px] bg-white dark:bg-slate-900">
                  <Clock className="size-3 mr-1 text-indigo-600" />
                  {data.trialDaysRemaining} {data.trialDaysRemaining === 1 ? "day" : "days"} left in 7-day free trial
                </Badge>
              )}
            </div>
            <CardTitle className="text-lg font-bold">
              Welcome to {data.business.name}
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Complete these steps to launch your locations, biometric clock-in kiosk, and weekly payroll workflow.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            {!data.progress.welcomeViewed && (
              <Button
                size="sm"
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs"
                disabled={updating}
                onClick={() => patchOnboarding({ welcomeViewed: true, currentStep: 2 })}
              >
                Acknowledge Welcome
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={updating}
              onClick={() => {
                setCollapsed(true)
                patchOnboarding({ dismiss: true })
              }}
              className="text-xs text-muted-foreground"
            >
              {data.percentComplete >= 100 ? "Dismiss" : "Hide for now"}
              <ChevronUp className="size-4 ml-1" />
            </Button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="pt-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground">Setup Progress</span>
            <span className="font-bold text-indigo-600 dark:text-indigo-400">
              {data.percentComplete}% Complete
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all duration-300"
              style={{ width: `${data.percentComplete}%` }}
            />
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {data.steps.map((step) => {
            const isWelcome = step.key === "welcomeViewed"
            return (
              <div
                key={step.key}
                className={`rounded-xl border p-3 flex items-start justify-between gap-3 transition-colors ${
                  step.completed
                    ? "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                    : "border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/80"
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {step.completed ? (
                    <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="size-4 text-slate-300 dark:text-slate-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p
                        className={`text-xs font-semibold ${
                          step.completed ? "text-emerald-800 dark:text-emerald-300 line-through" : "text-foreground"
                        }`}
                      >
                        {step.step}. {step.title}
                      </p>
                      {step.optional && (
                        <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-muted-foreground">
                          Optional
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                      {step.description}
                    </p>
                  </div>
                </div>

                {!step.completed && (
                  isWelcome ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px] shrink-0"
                      disabled={updating}
                      onClick={() => patchOnboarding({ welcomeViewed: true, currentStep: 2 })}
                    >
                      Done
                    </Button>
                  ) : (
                    <Link href={step.href} className="shrink-0">
                      <Button size="sm" variant="outline" className="h-7 text-[11px] px-2.5">
                        Open
                        <ArrowRight className="size-3 ml-1" />
                      </Button>
                    </Link>
                  )
                )}
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

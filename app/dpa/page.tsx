import type { Metadata } from "next"
import Link from "next/link"
import {
  ShieldCheck,
  Lock,
  ScanFace,
  Server,
  FileText,
  ArrowLeft,
  CheckCircle2,
  Building2,
  Database,
  Clock,
  AlertCircle,
  Mail,
} from "lucide-react"
import { RotaBeatIcon } from "@/components/brand/rotabeat-logo"

export const metadata: Metadata = {
  title: "Data Processing Agreement (DPA) | RotaBeat",
  description:
    "RotaBeat UK GDPR & Data Protection Act 2018 Data Processing Agreement governing workforce, attendance, payroll, and biometric facial recognition data.",
}

export default function DataProcessingAgreementPage() {
  const lastUpdated = "28 December 2026"
  const policyVersion = "2026-12-28"

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0b0f19] dark:text-slate-100 antialiased selection:bg-indigo-500 selection:text-white">
      {/* Header / Hero */}
      <header className="relative overflow-hidden bg-gradient-to-br from-[#4338CA] via-[#4F46E5] to-[#312E81] text-white pt-12 pb-24 px-4 sm:px-6 lg:px-8 rounded-b-[2rem] shadow-xl">
        <div
          className="absolute inset-0 opacity-10 pointer-events-none"
          style={{
            backgroundImage:
              "linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)",
            backgroundSize: "32px 32px",
          }}
        />
        <div className="absolute -right-16 -top-20 opacity-10 pointer-events-none">
          <RotaBeatIcon size={340} />
        </div>

        <div className="relative z-10 max-w-4xl mx-auto">
          <div className="flex items-center justify-between gap-4 mb-8">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/90 text-xs font-medium border border-white/15 backdrop-blur-md transition-all"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Signup</span>
            </Link>

            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-xs font-semibold backdrop-blur-md">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              UK GDPR Article 28 Compliant
            </div>
          </div>

          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/15 border border-white/20 backdrop-blur-md mb-5 shadow-sm">
            <div className="w-6 h-6 rounded-md bg-white text-indigo-600 flex items-center justify-center font-bold text-xs shadow-sm">
              <RotaBeatIcon size={18} />
            </div>
            <span className="text-xs sm:text-sm font-semibold tracking-wide text-white">
              RotaBeat Legal &amp; Compliance
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight font-heading leading-tight text-white mb-3">
            Data Processing Agreement (DPA)
          </h1>

          <p className="text-sm sm:text-base text-indigo-100/90 max-w-2xl font-normal leading-relaxed">
            Effective Date: <strong className="text-white">{lastUpdated}</strong> · Policy Version{" "}
            <strong className="text-white">{policyVersion}</strong>
            <br />
            Standard contractual terms under Article 28 of the UK GDPR and the Data Protection Act 2018 between your
            organisation (&ldquo;Data Controller&rdquo;) and RotaBeat Ltd (&ldquo;Data Processor&rdquo;).
          </p>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 -mt-12 pb-20 space-y-8">
        {/* Highlights */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="rounded-2xl p-4 sm:p-5 bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 shadow-lg shadow-indigo-950/5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                Tenant Isolation
              </span>
              <Database className="w-4 h-4 text-indigo-500" />
            </div>
            <strong className="block text-base font-bold text-slate-900 dark:text-white">
              Strict Business Scoping
            </strong>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Every record is partitioned by your unique business identifier and enforced server-side.
            </p>
          </div>

          <div className="rounded-2xl p-4 sm:p-5 bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 shadow-lg shadow-indigo-950/5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Special Category Data
              </span>
              <ScanFace className="w-4 h-4 text-emerald-500" />
            </div>
            <strong className="block text-base font-bold text-slate-900 dark:text-white">
              Biometric Safeguards
            </strong>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Facial verification uses irreversible 128-dimensional mathematical vectors solely for attendance.
            </p>
          </div>

          <div className="rounded-2xl p-4 sm:p-5 bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 shadow-lg shadow-indigo-950/5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                Incident SLA
              </span>
              <ShieldCheck className="w-4 h-4 text-violet-500" />
            </div>
            <strong className="block text-base font-bold text-slate-900 dark:text-white">
              48-Hour Breach Notice
            </strong>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Prompt notification of any confirmed personal data breach to support your 72-hour ICO obligation.
            </p>
          </div>
        </div>

        {/* Section 1: Roles & Scope */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Building2 className="size-5" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">1. Parties, Roles &amp; Scope</h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            This Data Processing Agreement (&ldquo;DPA&rdquo;) forms part of the RotaBeat Terms of Service between the
            subscribing business (&ldquo;Customer&rdquo; or &ldquo;Data Controller&rdquo;) and{" "}
            <strong>RotaBeat Ltd</strong> (&ldquo;RotaBeat&rdquo; or &ldquo;Data Processor&rdquo;). By creating a
            RotaBeat business account and accepting this DPA, the Customer instructs RotaBeat to process personal data
            solely as necessary to provide workforce scheduling, time &amp; attendance, biometric clock-in verification,
            and payroll export services.
          </p>
          <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Data Subjects:</strong> Business Owners, Head Office administrators, Site Managers, and
                Employees/Workers scheduled or tracked within the Customer&apos;s workspace.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Categories of Personal Data:</strong> Names, work emails, phone numbers, job roles, site
                assignments, shift schedules, clock-in/out timestamps, break durations, pay rates, attendance audit
                notes, and optional clock-in verification photos.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="size-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Special Category Data (Article 9 UK GDPR):</strong> 128-dimensional FaceNet biometric templates
                used exclusively to verify employee identity during kiosk or mobile clock-in.
              </span>
            </li>
          </ul>
        </section>

        {/* Section 2: Controller Responsibilities */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <FileText className="size-5" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              2. Customer (Controller) Responsibilities
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            As the Data Controller of its workforce data, the Customer is responsible for:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <li>
              Providing appropriate privacy notices to employees before enrolling them in RotaBeat, including clear
              explanation of biometric clock-in verification.
            </li>
            <li>
              Establishing and documenting a lawful basis under UK GDPR Articles 6 and 9 (such as explicit consent or
              applicable employment law obligations) and offering a non-biometric alternative where required.
            </li>
            <li>
              Maintaining accurate employee statuses (marking leavers promptly so access and billing are updated) and
              controlling manager permissions within its workspace.
            </li>
          </ul>
        </section>

        {/* Section 3: Technical & Organisational Security */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Lock className="size-5" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              3. Technical &amp; Organisational Security Measures
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-slate-600 dark:text-slate-300">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
              <p className="font-semibold text-slate-900 dark:text-white mb-1">Multi-Tenant Access Control</p>
              <p className="text-xs leading-relaxed">
                Signed HttpOnly session cookies bind every authenticated request to a verified tenant identifier,
                preventing cross-business data access.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
              <p className="font-semibold text-slate-900 dark:text-white mb-1">Encryption &amp; Credential Hashing</p>
              <p className="text-xs leading-relaxed">
                TLS encryption in transit, bcrypt password hashing, SHA-256 hashed verification tokens, and immutable
                audit logs for sensitive account actions.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
              <p className="font-semibold text-slate-900 dark:text-white mb-1">Biometric Minimisation</p>
              <p className="text-xs leading-relaxed">
                Face matching operates on irreversible 128-dimensional embeddings. RotaBeat never sells, rents, or uses
                biometric data to train third-party models.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
              <p className="font-semibold text-slate-900 dark:text-white mb-1">Role-Based Permissions</p>
              <p className="text-xs leading-relaxed">
                Granular separation between Business Owners, Site Managers, and Employees ensures staff only view data
                needed for their role.
              </p>
            </div>
          </div>
        </section>

        {/* Section 4: Sub-processors, Retention & Breach Notice */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Server className="size-5" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              4. Sub-Processors, Retention, Deletion &amp; Breaches
            </h2>
          </div>
          <div className="space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>Sub-Processors:</strong> RotaBeat only engages vetted infrastructure, transactional email, and
              payment sub-processors bound by written data protection obligations equivalent to this DPA.
            </p>
            <p className="flex items-start gap-2">
              <Clock className="size-4 text-indigo-500 shrink-0 mt-1" />
              <span>
                <strong>Retention &amp; Deletion:</strong> Upon account termination or written Controller instruction,
                RotaBeat deletes or exports all Customer personal data (including biometric embeddings) within 30 days,
                except where UK statutory payroll or tax retention rules require longer storage.
              </span>
            </p>
            <p className="flex items-start gap-2">
              <AlertCircle className="size-4 text-amber-500 shrink-0 mt-1" />
              <span>
                <strong>Personal Data Breaches:</strong> RotaBeat will notify the Customer without undue delay (and
                within 48 hours of confirmation) of any security incident affecting Customer personal data, providing
                details needed for ICO or Data Subject notifications.
              </span>
            </p>
            <p>
              <strong>Data Subject Rights:</strong> RotaBeat provides tools and reasonable assistance to help the
              Customer fulfil UK GDPR access, rectification, restriction, portability, and erasure requests.
            </p>
          </div>
        </section>

        {/* Footer / Contact */}
        <section className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-900/60 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Mail className="size-4 text-indigo-600 dark:text-indigo-400" />
              Data Protection Enquiries
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Questions regarding this DPA or UK GDPR compliance? Contact{" "}
              <a
                href="mailto:privacy@rotabeat.com"
                className="font-semibold text-indigo-600 dark:text-indigo-400 underline"
              >
                privacy@rotabeat.com
              </a>
              .
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-medium">
            <Link href="/privacy-policy" className="text-indigo-600 dark:text-indigo-400 hover:underline">
              Privacy Policy
            </Link>
            <span className="text-slate-400">·</span>
            <Link href="/terms-of-service" className="text-indigo-600 dark:text-indigo-400 hover:underline">
              Terms of Service
            </Link>
            <span className="text-slate-400">·</span>
            <Link href="/signup" className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold">
              Start Free Trial →
            </Link>
          </div>
        </section>
      </main>
    </div>
  )
}

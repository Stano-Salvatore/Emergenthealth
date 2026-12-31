"use client"

import { useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { ChevronDown, ChevronRight, Mail, MessageSquarePlus } from "lucide-react"
import { FeedbackForm } from "@/components/dashboard/FeedbackForm"
import { cn } from "@/lib/utils"

const SUPPORT_EMAIL = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "").trim()

const FAQS = [
  {
    q: "How do I sync my Oura Ring data?",
    a: "Go to Settings → Health & Wearables → Oura Ring and tap 'Connect'. You'll be redirected to Oura's authorization page. Once connected, data syncs automatically every morning. You can also trigger a manual sync by tapping 'Sync now'.",
  },
  {
    q: "How does the habit streak work?",
    a: "A streak counts consecutive scheduled days where you completed the habit. Days the habit isn't scheduled for don't count against it, and a day you skip on purpose (\"not today, because…\") bridges the streak without adding to it. Missing a scheduled day resets it to 0. Use Vacation Mode (on the Habits page) to freeze streaks for a set period — perfect for holidays or illness.",
  },
  {
    q: "What is the wellness score?",
    a: "The daily score (0–100) is measured against you, not a poster in a gym: 50 is your typical day, higher is better. It combines four parts — Sleep, Recovery, Movement and Mind — each scored against your own recent median, so a person who runs on 7 hours can still score well. A metric that didn't sync is left out rather than counted as zero, and the card says how much of the score it could cover.",
  },
  {
    q: "How do I install the app on my phone?",
    a: "On Android, install Emergenthealth from Google Play to get home-screen widgets, notifications and voice. Otherwise, or on iOS (Safari): tap the Share icon, then 'Add to Home Screen'. Either way the app needs a connection for anything live; only a placeholder page is cached for offline.",
  },
  {
    q: "How do I cancel my Pro subscription?",
    a: "If you subscribed on the web, go to Settings → Account & Permissions → Manage Billing. This opens the billing portal where you can cancel, update payment methods, or download invoices. If you subscribed in the Android app, manage or cancel the subscription in Google Play. Your Pro access continues until the end of your billing period.",
  },
  {
    q: "My morning reminder isn't arriving — why?",
    a: "In the Android app, check that notifications are allowed for Emergenthealth in the phone's own Settings → Apps. In a browser, Settings → Notifications has the push toggle. Reminders go out at the hour you picked, in your own timezone — not a fixed UTC time — and only if you haven't done your check-in yet that day.",
  },
  {
    q: "Can I export my data?",
    a: "Yes, all of it. Settings → Privacy & Data → Export gives you CSVs per area and a Full Backup (JSON) covering every table your account has — nothing is held back or capped at 90 days. Prefer it in your inbox? 'Email me the backup' in the same menu, and one goes out automatically on the 1st of every month.",
  },
]

function FAQItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="border-b border-border/40 last:border-0">
      <button
        className="w-full flex items-center gap-2 py-3 text-left hover:text-foreground transition-colors"
        onClick={() => setOpen(v => !v)}
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        )}
        <span className={cn("text-sm font-medium", open ? "text-foreground" : "text-muted-foreground")}>{q}</span>
      </button>
      {open && (
        <p className="text-xs text-muted-foreground leading-relaxed pb-3 pl-5.5">{a}</p>
      )}
    </div>
  )
}

export function HelpCard() {
  const [showFaq, setShowFaq] = useState(false)
  const [showFeedback, setShowFeedback] = useState(false)

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-4">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Help &amp; Support</p>

        <div className="flex flex-col sm:flex-row gap-3">
          {SUPPORT_EMAIL && (
            <a
              href={"mailto:" + SUPPORT_EMAIL}
              className="flex items-center gap-2.5 flex-1 rounded-xl border border-border hover:border-primary/40 bg-secondary/20 hover:bg-secondary/40 px-4 py-3 transition-all"
            >
              <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
              <div>
                <p className="text-sm font-medium">Email support</p>
                <p className="text-[11px] text-muted-foreground">{SUPPORT_EMAIL}</p>
              </div>
            </a>
          )}
          {/* In-app, not a GitHub issue: a tester on a phone has no GitHub
              account to hand, and the inbox this feeds is where the owner
              actually looks. The floating "Suggest" button is desktop-only,
              so on a phone this is the feedback path. */}
          <button
            type="button"
            onClick={() => setShowFeedback(v => !v)}
            aria-expanded={showFeedback}
            className={cn(
              "flex items-center gap-2.5 flex-1 rounded-xl border bg-secondary/20 hover:bg-secondary/40 px-4 py-3 transition-all text-left",
              showFeedback ? "border-primary/40" : "border-border hover:border-primary/40",
            )}
          >
            <MessageSquarePlus className="h-4 w-4 text-muted-foreground shrink-0" />
            <div>
              <p className="text-sm font-medium">Send feedback</p>
              <p className="text-[11px] text-muted-foreground">A bug, an idea, or what works</p>
            </div>
          </button>
        </div>

        {showFeedback && (
          <div className="rounded-xl border border-border/60 bg-secondary/10 p-3">
            <FeedbackForm autoFocus onSent={() => setShowFeedback(false)} />
          </div>
        )}

        <div>
          <button
            onClick={() => setShowFaq(v => !v)}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {showFaq ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Frequently asked questions
          </button>

          {showFaq && (
            <div className="mt-3 space-y-0">
              {FAQS.map(({ q, a }) => <FAQItem key={q} q={q} a={a} />)}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

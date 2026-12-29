"use client"

import { useState } from "react"
import { ChevronDown } from "lucide-react"
import { CredentialsSignInForm } from "./CredentialsSignInForm"
import { PasskeySignIn } from "./PasskeySignIn"
import { cn } from "@/lib/utils"

/** Username/password and passkey, tucked under Google so reviewers can still reach them. */
export function SignInOthers({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <div className="rounded-xl border border-border bg-background">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className="flex h-11 w-full items-center justify-between px-4 text-sm font-medium text-foreground"
      >
        Other ways to sign in
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-border px-4 py-4">
          <CredentialsSignInForm />
          <PasskeySignIn />
        </div>
      )}
    </div>
  )
}

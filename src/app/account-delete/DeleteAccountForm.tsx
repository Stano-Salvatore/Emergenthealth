"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { signOut } from "next-auth/react"

export function DeleteAccountForm({ userEmail }: { userEmail: string }) {
  const [confirm, setConfirm] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const canDelete = confirm === "DELETE"

  async function handleDelete() {
    if (!canDelete || deleting) return
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch("/api/account", { method: "DELETE" })
      if (!res.ok) throw new Error("Deletion failed")
      await signOut({ redirect: false })
      router.push("/?deleted=1")
    } catch {
      setError("Something went wrong. Please try again or contact support.")
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground mb-2">
          Signed in as <span className="text-foreground font-medium">{userEmail}</span>.
          Type <span className="font-mono text-status-off font-medium">DELETE</span> to confirm.
        </p>
        <input
          type="text"
          value={confirm}
          onChange={e => setConfirm(e.target.value)}
          placeholder='Type "DELETE" to confirm'
          className="w-full rounded-xl border border-border bg-secondary px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-status-off/40 min-h-11"
          autoComplete="off"
        />
      </div>

      {error && (
        <p className="text-sm text-status-off">{error}</p>
      )}

      <button
        onClick={handleDelete}
        disabled={!canDelete || deleting}
        className="w-full rounded-xl bg-destructive py-3 text-sm font-semibold text-destructive-foreground hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed min-h-11"
      >
        {deleting ? "Deleting everything…" : "Permanently delete my account"}
      </button>
    </div>
  )
}

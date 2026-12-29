'use client'

import { useState, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"

export function CredentialsSignInForm() {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setLoading(true)
    const username = usernameRef.current?.value ?? ""
    const password = passwordRef.current?.value ?? ""
    try {
      const res = await fetch("/api/credentials-signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      })
      if (res.ok) {
        // 200: HTML body with window.location.replace('/dashboard')
        // The Set-Cookie header is processed by the browser automatically.
        // Execute the body so the JS redirect fires.
        const html = await res.text()
        document.open()
        document.write(html)
        document.close()
      } else {
        // 401/404: JSON error from the server
        const data = await res.json().catch(() => ({}))
        setError((data as { error?: string }).error ?? "Invalid username or password.")
        setLoading(false)
      }
    } catch {
      setError("Connection error. Please try again.")
      setLoading(false)
    }
  }

  const inputClass =
    "mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-3">
        <div>
          <Label htmlFor="signin-username">Username</Label>
          <input
            ref={usernameRef}
            id="signin-username"
            name="username"
            type="text"
            autoComplete="username"
            placeholder="Username"
            required
            className={inputClass}
          />
        </div>
        <div>
          <Label htmlFor="signin-password">Password</Label>
          <input
            ref={passwordRef}
            id="signin-password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Password"
            required
            className={inputClass}
          />
        </div>
      </div>
      {error && (
        <p className="text-xs text-status-off text-center" role="alert">{error}</p>
      )}
      <Button
        type="submit"
        disabled={loading}
        className="w-full h-11 text-sm font-semibold rounded-xl"
        size="lg"
      >
        {loading ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  )
}

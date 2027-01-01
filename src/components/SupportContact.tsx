const SUPPORT_EMAIL = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "").trim()

/** A contact address only when one is configured. Otherwise neutral wording. */
export function SupportContact({ lead }: { lead: string }) {
  if (!SUPPORT_EMAIL) return <>{lead ? lead + " " : ""}{lead ? "Contact via the app." : "contact via the app."}</>
  return (
    <>
      {lead}{" "}
      <a href={"mailto:" + SUPPORT_EMAIL} className="text-primary hover:underline">{SUPPORT_EMAIL}</a>.
    </>
  )
}

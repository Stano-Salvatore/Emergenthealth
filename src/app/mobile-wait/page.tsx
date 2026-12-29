import { isAuthKey } from "@/lib/session-code"
import { EmergyPortrait } from "@/components/emergy/EmergyPortrait"

export default async function MobileWait({
  searchParams,
}: {
  searchParams: Promise<{ auth_key?: string }>
}) {
  const sp = await searchParams
  // Only a UUID ever reaches the inline script below. JSON.stringify does not
  // escape "</script>", so a crafted auth_key used to run on this origin.
  const authKey = isAuthKey(sp.auth_key) ? sp.auth_key : ""

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-8 text-center">
        <div className="flex justify-center">
          <EmergyPortrait size={56} />
        </div>
        <p className="text-lg font-semibold tracking-tight text-foreground">
          Signing in&hellip;
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Complete sign-in in the browser window — the app will open automatically.
        </p>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){
  var k=${JSON.stringify(authKey)},n=0,iv;
  function redeem(){window.location.replace('/api/mobile-set-cookie?key='+encodeURIComponent(k));}
  function tick(){
    if(++n>150){clearInterval(iv);return;}
    fetch('/api/mobile-auth-poll?key='+encodeURIComponent(k))
      .then(function(r){return r.json();})
      .then(function(d){if(d&&d.done){clearInterval(iv);redeem();}})
      .catch(function(){});
  }
  if(k) iv=setInterval(tick,2000);
})();`,
        }}
      />
    </div>
  )
}

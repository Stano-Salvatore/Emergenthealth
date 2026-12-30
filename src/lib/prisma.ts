import { PrismaClient } from "@prisma/client"
import { PrismaNeon } from "@prisma/adapter-neon"
import { neonConfig } from "@neondatabase/serverless"
import { currentAiScope, scopeQuery } from "@/lib/ai-scope-filter"

// Local development against a plain Postgres.
//
// The Neon driver speaks the Postgres protocol inside a WebSocket, so without
// this there is no way to run the app without a Neon account — which is why it
// had never actually been run locally. Rather than swap in a different client
// for local dev (and stop exercising the one production uses), the driver is
// pointed at a small bridge that unwraps the frames; see .ci/dev-wsproxy.mjs
// and docs/local-dev.md.
//
// Guarded by an env var that appears only in .env.local and in the self-hosted
// local-database setup (docker/selfhost/compose.localdb.yml), where the bridge
// runs as its own container and WSPROXY_HOST names it. Set anywhere else, the
// connection would simply fail to reach the bridge — loudly, and without
// touching data.
if (process.env.LOCAL_PG === "1") {
  neonConfig.wsProxy = (host: string, port: number | string) =>
    `${process.env.WSPROXY_HOST ?? "127.0.0.1"}:${process.env.WSPROXY_PORT ?? 5434}/v1?address=${host}:${port}`
  neonConfig.useSecureWebSocket = false
  neonConfig.pipelineTLS = false
  neonConfig.pipelineConnect = false
  // Node 22 has a global WebSocket, so no node-only import reaches any bundle.
  neonConfig.webSocketConstructor = globalThis.WebSocket as never
}

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL!
  const adapter = new PrismaNeon({ connectionString })
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  })
}

const basePrisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = basePrisma

// While an AI prompt is built with Oura data excluded (lib/ai-data-scope),
// queries go through a filtering client. Everywhere else this is the plain one.
let scopedPrisma: PrismaClient | null = null
function scoped(): PrismaClient {
  scopedPrisma ??= basePrisma.$extends({
    query: {
      $allOperations({ model, operation, args, query }) {
        const scope = currentAiScope()
        if (!scope) return query(args)
        const delegate = model ? (basePrisma as unknown as Record<string, Record<string, (a: unknown) => Promise<unknown>>>)[model[0].toLowerCase() + model.slice(1)] : null
        return scopeQuery(scope, model, operation, args, (a, op) => (delegate ? delegate[op ?? operation](a) : query(a)))
      },
    },
  }) as unknown as PrismaClient
  return scopedPrisma
}

export const prisma = new Proxy(basePrisma, {
  get(target, prop) {
    const client = currentAiScope() ? scoped() : target
    const value = Reflect.get(client, prop)
    return typeof value === "function" && typeof prop === "string" && prop.startsWith("$") ? value.bind(client) : value
  },
})

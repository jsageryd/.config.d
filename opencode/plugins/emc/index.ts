import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { Plugin } from "@opencode/plugin"

const run = promisify(execFile)

const HOSTS: Record<string, string> = {
  fi: "http://espresso-metadata-cache-fi.prd.localhost:2793",
  no: "http://espresso-metadata-cache-no.prd.localhost:2793",
  se: "http://espresso-metadata-cache-se.prd.localhost:2793",
}

const ENDPOINTS = ["medias", "series", "series-media-ids", "universal-medias", "universal-series", "invalidations"]
const MAX_OUTPUT = 100_000

type Input = {
  market: string
  endpoint: string
  ids?: string[]
  format?: "slim" | "full"
  since?: string
}

const keys = new Map<string, string>()

// Each market has its own key, stored in Keychain as emc-api-key-<market>.
async function apiKey(market: string): Promise<string> {
  const cached = keys.get(market)
  if (cached) return cached
  const service = `emc-api-key-${market}`
  try {
    const { stdout } = await run("security", ["find-generic-password", "-s", service, "-w"])
    const key = stdout.trim()
    if (key) {
      keys.set(market, key)
      return key
    }
  } catch {}
  throw new Error(
    `No EMC API key for ${market} in Keychain. Add one with: security add-generic-password -a "$USER" -s ${service} -w`,
  )
}

function buildURL(input: Input): URL {
  const url = new URL(`${HOSTS[input.market]}/${input.endpoint}`)
  switch (input.endpoint) {
    case "invalidations":
      if (!input.since) throw new Error("since is required for invalidations")
      url.searchParams.set("since", input.since)
      break
    case "series-media-ids":
      if (!input.ids?.length) throw new Error("ids is required")
      url.searchParams.set("series_ids", input.ids.join(","))
      break
    default:
      if (!input.ids?.length) throw new Error("ids is required")
      url.searchParams.set("ids", input.ids.join(","))
      url.searchParams.set("format", input.endpoint.startsWith("universal-") ? "slim" : (input.format ?? "slim"))
  }
  return url
}

export default Plugin.define({
  id: "emc",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: "emc",
        description: `Fetch metadata from EMC (espresso-metadata-cache) for the fi, no or se market.

Endpoints:
- medias: media metadata by media IDs (m-...)
- series: series metadata by series IDs (s-...)
- series-media-ids: media IDs of the episodes in the given series IDs (s-...)
- universal-medias: media IDs for universal media IDs (um-...), slim only
- universal-series: series IDs for universal series IDs (us-...), slim only
- invalidations: NDJSON of items invalidated after the RFC3339Nano timestamp in "since"; can be very large, keep "since" recent

ID lookups return JSON arrays of {id, updated, data}. Use format "slim" for a subset of fields or "full" for everything from metadata-gateway. If you don't know the market, try all of them.`,
        input: {
          type: "object",
          properties: {
            market: { type: "string", enum: Object.keys(HOSTS), description: "Market/country instance to query" },
            endpoint: { type: "string", enum: ENDPOINTS, description: "EMC endpoint" },
            ids: { type: "array", items: { type: "string" }, description: "IDs to look up (not used for invalidations)" },
            format: { type: "string", enum: ["slim", "full"], description: "Response format for medias/series (default slim)" },
            since: { type: "string", description: "RFC3339Nano timestamp, required for invalidations" },
          },
          required: ["market", "endpoint"],
          additionalProperties: false,
        },
        options: { codemode: false },
        execute: async (raw, context) => {
          const input = raw as Input
          const url = buildURL(input)
          const res = await fetch(url, {
            headers: { client: "opencode", "x-api-key": await apiKey(input.market) },
            signal: context.signal,
          })
          const body = await res.text()
          if (!res.ok) throw new Error(`EMC ${res.status} ${res.statusText} for ${url}: ${body}`)

          let text = body
          if (input.endpoint !== "invalidations") {
            try {
              text = JSON.stringify(JSON.parse(body), null, 2)
            } catch {}
          }
          if (text.length > MAX_OUTPUT) {
            text = `${text.slice(0, MAX_OUTPUT)}\n... truncated (${text.length} chars total). Use format "slim", fewer ids or a later "since".`
          }
          return { content: text }
        },
      })
    })
  },
})

import { Plugin } from "@opencode/plugin"

const BASE_URL = "http://unified-search-gateway.prd.localhost:2793"
const MAX_OUTPUT = 100_000

type Input = {
  endpoint: string
  site: string
  params?: Record<string, string | number | boolean | string[]>
  debug?: boolean
}

export default Plugin.define({
  id: "usg",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: "usg",
        description: `Search Telia Play content via unified-search-gateway (USG). Hits have id (m-... media, s-... series, um-/us-... universal; all usable with the emc tool), id_type, type, age_group and title.

Endpoints and their params (pass in "params"; lists may be arrays or comma-separated strings):
- search: free text search. q (required), types (movie, scripted_series, sport, news, program), age_group (baby, child, grown-up), store_ids, channel_ids, size (max 100), from, include_upcoming, include_vod, include_linear, include_pages, include_npvr, device_type (mob, stb, tab, web, all), use_universal_id.
- more-like-this: similar titles. ids (required, media/series IDs), plus the search filters except q.
- ai-search: structured search. At least one of title, actor, director, genres; size, from, include_upcoming, include_linear, include_pages, include_npvr.
- ai-searchv2: like ai-search with more filters. title, actor, director, genres (hint), query (the user's own words), keywords, descriptors (Gracenote IDs), sort (relevance, popularity_1d, popularity_7d, popularity_30d, newest), include_vod/linear/upcoming/pages/npvr, store_ids, exclude_store_ids, channel_ids, types, id_types (media, series), leagues, countries, year_from, year_to, filter_genres, exclude_genres, age_group, device_type, broadcast_from, broadcast_to, on_air_now, available_until, published_after, available_after (RFC 3339 with offset), asset_types (SVOD, TVOD, VOD, LINEAR, DEEP_LINK, NPVR), uhd, offline. Without any of title/actor/director/genres/query/keywords/descriptors it needs a narrowing filter such as channel_ids, store_ids, a date filter or a popularity sort.

Set debug to include the raw Elasticsearch query and response.`,
        input: {
          type: "object",
          properties: {
            endpoint: {
              type: "string",
              enum: ["search", "more-like-this", "ai-search", "ai-searchv2"],
              description: "USG endpoint",
            },
            site: {
              type: "string",
              enum: ["teliaplay.se", "teliaplay.no", "teliaplay.fi"],
              description: "Site/market to search",
            },
            params: {
              type: "object",
              additionalProperties: {
                anyOf: [
                  { type: "string" },
                  { type: "number" },
                  { type: "boolean" },
                  { type: "array", items: { type: "string" } },
                ],
              },
              description: "Query parameters for the endpoint, e.g. {\"q\": \"idol\", \"size\": 5}",
            },
            debug: { type: "boolean", description: "Include raw Elasticsearch query and response" },
          },
          required: ["endpoint", "site"],
          additionalProperties: false,
        },
        options: { codemode: false },
        execute: async (raw, context) => {
          const input = raw as Input
          const url = new URL(`${BASE_URL}/${input.endpoint}`)
          url.searchParams.set("site", input.site)
          for (const [key, value] of Object.entries(input.params ?? {})) {
            url.searchParams.set(key, Array.isArray(value) ? value.join(",") : String(value))
          }

          const headers: Record<string, string> = { Client: "opencode" }
          if (input.debug) headers.Debug = "true"
          const res = await fetch(url, { headers, signal: context.signal })
          const body = await res.text()
          if (!res.ok) throw new Error(`USG ${res.status} ${res.statusText} for ${url}: ${body}`)

          let text = body
          try {
            text = JSON.stringify(JSON.parse(body), null, 2)
          } catch {}
          if (text.length > MAX_OUTPUT) {
            text = `${text.slice(0, MAX_OUTPUT)}\n... truncated (${text.length} chars total). Use a smaller size.`
          }
          return { content: text }
        },
      })
    })
  },
})

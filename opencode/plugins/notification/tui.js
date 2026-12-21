import { execFile } from "node:child_process"
import { Plugin } from "@opencode/plugin/tui"

const BELL_EVENTS = [
  "permission.asked",
  "form.created",
  "session.execution.succeeded",
  "session.execution.failed",
]

const ringTmuxBell = () => {
  const pane = process.env.TMUX_PANE
  if (!process.env.TMUX || !pane) return
  execFile("tmux", ["display-message", "-p", "-t", pane, "#{pane_tty}"], (error, stdout) => {
    if (error) return
    execFile("sh", ["-c", `printf '\\a' > "$1"`, "sh", stdout.trim()], () => {})
  })
}

export default Plugin.define({
  id: "notification",
  setup(context) {
    const openSessions = () => {
      const ids = new Set()
      const route = context.ui.router.current()
      if (route?.type === "session" && route.sessionID) ids.add(route.sessionID)
      if (context.ui.tabs.enabled()) {
        for (const tab of context.ui.tabs.list()) ids.add(typeof tab === "string" ? tab : (tab.sessionID ?? tab.id))
      }
      return ids
    }

    const handle = (event) => {
      const sessionID = event.data?.sessionID ?? event.data?.form?.sessionID
      if (!sessionID) return
      const root = context.data.session.root(sessionID) ?? sessionID
      if (!openSessions().has(root)) return
      if (event.type === "session.execution.succeeded" && root !== sessionID) return
      ringTmuxBell()
    }

    const stops = BELL_EVENTS.map((type) => context.data.on(type, handle))
    return () => stops.forEach((stop) => stop())
  },
})

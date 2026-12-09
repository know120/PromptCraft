import { Plugin } from "@opencode/plugin/tui"

const isReport = (description: string | undefined) =>
  typeof description === "string" && description.startsWith("PromptCraft")

/**
 * The server part posts reports as synthetic messages. OpenCode renders a
 * synthetic message as one line built from `description`, so the report body
 * never appears in the transcript. Add a TUI part that reads the queued
 * synthetic item and shows the report where it can be read.
 */
export default Plugin.define({
  id: "promptcraft.tui",
  setup(context) {
    const seen = new Set<string>()

    const show = (key: string, title: string | undefined, text: string) => {
      if (!isReport(title) || !text) return
      if (seen.has(key)) return
      seen.add(key)
      if (seen.size > 100) seen.clear()
      void context.ui.dialog.alert({
        title: title ?? "PromptCraft review",
        message: text,
      })
    }

    // A report is queued immediately, whether or not `resume` lets it start a
    // turn. Listen for the queue so the dialog opens right after the review.
    const stopEnqueued = context.data.on("session.inbox.enqueued", (event) => {
      const item = event.data.item
      if (item.type !== "synthetic") return
      show(event.data.inboxID, item.payload.description, item.payload.text)
    })

    // Some releases admit the message instead of queueing it; cover that path.
    const stopSynthetic = context.data.on("session.synthetic", (event) => {
      show(event.id, event.data.description, event.data.text)
    })

    return () => {
      stopEnqueued()
      stopSynthetic()
    }
  },
})

---
name: promptcraft
description: >-
  Review and rate a coding-agent prompt before running it, rewrite weak prompts
  into a ready-to-apply prompt with no placeholders, and execute the improved
  prompt directly when the user says apply. Use when the user asks to review,
  rate, critique, or improve a prompt, or invokes $promptcraft. Do not use to
  review code, diffs, pull requests, or finished work.
---

# PromptCraft for Antigravity (`agy`)

PromptCraft reviews the prompt itself, not the task inside it. During a review, score the prompt, surface concrete issues, craft a directly applicable rewrite when the prompt is weak, and wait for the user to say `apply` before running the task.

## 1. Review a prompt

1. Take the prompt under review exactly as written. If the user gave no prompt, ask for it and stop.
2. Run the PromptCraft engine once with `--json` using a quoted heredoc so the shell does not expand the prompt:

```sh
{{CLI}} review --json <<'PROMPTCRAFT'
<the prompt under review, exactly as written>
PROMPTCRAFT
```

If the command is not found, tell the user the PromptCraft CLI is missing and show the command above so they can fix the path.

3. **Do not start or implement the task during the review.** Only read-only inspection (for example locating relevant files or checking test/build scripts in the repo) is allowed to make a weak prompt's rewrite concrete.
4. Present the deterministic rating and review using the exact `score`, `grade`, `findings`, and `strengths` from the JSON output (do not alter the score or invent rule findings):
   - Heading: `## PromptCraft — <score>/100 (<grade>)`
   - Findings under `### What to fix` (ordered as returned, showing title, severity, detail, and fix)
   - Strengths under `### What already works` (when non-empty)

## 2. Rewrite weak prompts so they can be applied directly

- Check `isWeak` in the JSON output (true when `score < 85`, or whatever `--weak-threshold` was configured).
- **If `isWeak` is `true`:**
  - Do **not** output a template with `<placeholders>` such as `<path/to/file>` or `<test command>`.
  - Using the PromptCraft findings plus any relevant files, symbols, or test commands you verified via read-only workspace lookup, rewrite the prompt into a complete, self-contained prompt that can be executed directly as-is.
  - Preserve the user's intent without adding unrequested scope. If an essential detail cannot be inferred from the workspace, phrase the prompt so the executing turn inspects/locates it cleanly (or state the exact assumption explicitly) rather than leaving raw `<...>` placeholders.
  - Print the rewrite under `### Ready-to-apply prompt` inside a fenced ````text```` block.
  - End your reply with:
    `Reply **apply** to execute this improved prompt directly, or tell me what to adjust.`
- **If `isWeak` is `false`:**
  - Note that the prompt already meets the quality bar (include any minor suggestions if `findings` is non-empty).
  - End your reply with:
    `This prompt is already strong — reply **apply** to execute it directly, or edit it first.`

## 3. Apply directly

When the user replies `apply` (or asks to apply/run the suggested prompt), immediately execute the latest `### Ready-to-apply prompt` (or the approved original prompt if no rewrite was needed) as the task in the workspace.

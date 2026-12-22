import * as vscode from "vscode"
import { PromptCraftVsCodeController, type VsCodeReviewSettings } from "./controller.js"

function readSettings(): VsCodeReviewSettings {
  const cfg = vscode.workspace.getConfiguration("promptcraft")
  const rulesFile = cfg.get<string>("rulesFile", "").trim()
  const historyFile = cfg.get<string>("historyFile", "").trim()
  const repoRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  return {
    weakThreshold: cfg.get<number>("weakThreshold", 85),
    maxFindings: cfg.get<number>("maxFindings", 8),
    ...(rulesFile ? { rulesFile } : {}),
    recordHistory: cfg.get<boolean>("recordHistory", false),
    ...(historyFile ? { historyFile } : {}),
    ...(repoRoot ? { repoRoot } : {}),
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const controller = new PromptCraftVsCodeController()
  let panel: vscode.WebviewPanel | undefined

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100)
  statusBar.text = "$(checklist) PromptCraft"
  statusBar.tooltip = "Review selected prompt with PromptCraft"
  statusBar.command = "promptcraft.reviewSelection"
  statusBar.show()
  context.subscriptions.push(statusBar)

  const applySuggested = async (): Promise<void> => {
    const suggested = controller.getLastSuggested()
    if (!suggested) {
      await vscode.window.showInformationMessage(
        "No suggested PromptCraft rewrite is available yet. Run a review first.",
      )
      return
    }
    const editor = vscode.window.activeTextEditor
    if (!editor) {
      await vscode.window.showWarningMessage("Open an editor to apply the suggested prompt.")
      return
    }
    await editor.edit((builder) => {
      builder.replace(editor.selection, suggested)
    })
  }

  const showReview = async (text: string): Promise<void> => {
    try {
      const result = await controller.review(text, readSettings())
      statusBar.text = `$(checklist) PromptCraft ${result.analysis.score} (${result.analysis.grade})`
      statusBar.tooltip = result.summary

      if (!panel) {
        panel = vscode.window.createWebviewPanel(
          "promptcraft.review",
          "PromptCraft Review",
          vscode.ViewColumn.Beside,
          { enableScripts: true, retainContextWhenHidden: true },
        )
        panel.onDidDispose(() => {
          panel = undefined
        })
        panel.webview.onDidReceiveMessage((message) => {
          if (
            typeof message === "object" &&
            message !== null &&
            (message as { type?: unknown }).type === "applySuggested"
          ) {
            void applySuggested()
          }
        })
      }
      panel.webview.html = result.html
      panel.reveal(vscode.ViewColumn.Beside)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await vscode.window.showErrorMessage(`PromptCraft: ${message}`)
    }
  }

  context.subscriptions.push(
    vscode.commands.registerCommand("promptcraft.reviewSelection", async () => {
      const editor = vscode.window.activeTextEditor
      if (!editor) {
        await vscode.window.showWarningMessage("Open a file and select a prompt to review.")
        return
      }
      const selected = editor.selection.isEmpty
        ? editor.document.getText()
        : editor.document.getText(editor.selection)
      await showReview(selected)
    }),
    vscode.commands.registerCommand("promptcraft.reviewInput", async () => {
      const text = await vscode.window.showInputBox({
        prompt: "Enter the prompt to review with PromptCraft",
        placeHolder: "Add rate limiting to src/api/login.ts...",
      })
      if (text !== undefined) await showReview(text)
    }),
    vscode.commands.registerCommand("promptcraft.applySuggested", applySuggested),
    vscode.commands.registerCommand("promptcraft.showHistory", async () => {
      const settings = readSettings()
      const html = await controller.renderHistory(settings.historyFile)
      const historyPanel = vscode.window.createWebviewPanel(
        "promptcraft.history",
        "PromptCraft History",
        vscode.ViewColumn.One,
        { enableScripts: false },
      )
      historyPanel.webview.html = html
    }),
  )
}

export function deactivate(): void {}

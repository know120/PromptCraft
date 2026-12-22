declare module "vscode" {
  export interface Disposable {
    dispose(): unknown
  }

  export interface Position {
    readonly line: number
    readonly character: number
  }

  export interface Range {
    readonly start: Position
    readonly end: Position
  }

  export interface Selection extends Range {
    readonly isEmpty: boolean
  }

  export interface TextDocument {
    readonly fileName: string
    getText(range?: Range): string
  }

  export interface TextEditor {
    readonly document: TextDocument
    readonly selection: Selection
    edit(callback: (editBuilder: { replace(location: Range, value: string): void }) => void): Thenable<boolean>
  }

  export interface WorkspaceFolder {
    readonly uri: { readonly fsPath: string }
  }

  export interface WorkspaceConfiguration {
    get<T>(section: string, defaultValue: T): T
  }

  export interface Webview {
    html: string
    onDidReceiveMessage(listener: (message: unknown) => unknown): Disposable
    postMessage(message: unknown): Thenable<boolean>
  }

  export interface WebviewPanel {
    readonly webview: Webview
    reveal(viewColumn?: number): void
    dispose(): void
    onDidDispose(listener: () => unknown): Disposable
  }

  export interface StatusBarItem extends Disposable {
    text: string
    tooltip?: string
    command?: string
    show(): void
    hide(): void
  }

  export interface ExtensionContext {
    readonly subscriptions: Disposable[]
  }

  export enum ViewColumn {
    One = 1,
    Two = 2,
    Beside = -2,
  }

  export enum StatusBarAlignment {
    Left = 1,
    Right = 2,
  }

  export namespace commands {
    export function registerCommand(
      command: string,
      callback: (...args: unknown[]) => unknown,
    ): Disposable
  }

  export namespace window {
    export const activeTextEditor: TextEditor | undefined
    export function showInputBox(options?: {
      prompt?: string
      placeHolder?: string
      value?: string
    }): Thenable<string | undefined>
    export function showInformationMessage(message: string): Thenable<string | undefined>
    export function showWarningMessage(message: string): Thenable<string | undefined>
    export function showErrorMessage(message: string): Thenable<string | undefined>
    export function createWebviewPanel(
      viewType: string,
      title: string,
      showOptions: ViewColumn,
      options?: { enableScripts?: boolean; retainContextWhenHidden?: boolean },
    ): WebviewPanel
    export function createStatusBarItem(
      alignment?: StatusBarAlignment,
      priority?: number,
    ): StatusBarItem
  }

  export namespace workspace {
    export const workspaceFolders: readonly WorkspaceFolder[] | undefined
    export function getConfiguration(section?: string): WorkspaceConfiguration
  }
}

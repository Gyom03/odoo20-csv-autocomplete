/**
 * VS Code CustomTextEditorProvider rendering an interactive spreadsheet table
 * for CSV files (with live proximity-first Odoo 20 autocomplete in cells).
 */

'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { parseCsv, serializeCsv } = require('./csvUtils');
const { collectOdooProjectContext } = require('./odooScanner');
const { COLUMN_DOCS, getCellSuggestions } = require('./odooAccessSchema');

class OdooCsvEditorProvider {
  /**
   * @param {typeof import('vscode')} vscode
   * @param {import('vscode').ExtensionContext} context
   */
  constructor(vscode, context) {
    this.vscode = vscode;
    this.context = context;
  }

  /**
   * @param {import('vscode').TextDocument} document
   * @param {import('vscode').WebviewPanel} webviewPanel
   */
  async resolveCustomTextEditor(document, webviewPanel) {
    const { vscode, context } = this;

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
    };

    webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview);

    const workspaceRoots = () =>
      (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
    const filePath = document.uri.scheme === 'file' ? document.uri.fsPath : '';

    let projectContext = filePath ? collectOdooProjectContext(filePath, workspaceRoots()) : null;
    let isApplyingEdit = false;
    let lastSyncedText = document.getText();
    let rescanTimer = null;
    let fileWatchers = [];
    let watcherSubscriptions = [];

    const sendDocumentToWebview = () => {
      const currentText = document.getText();
      lastSyncedText = currentText;
      const parsed = parseCsv(currentText);
      const isOdooAccess =
        parsed.headers.includes('model_id') ||
        parsed.headers.includes('model_id:id') ||
        parsed.headers.includes('group_id/id') ||
        parsed.headers.includes('operation');

      webviewPanel.webview.postMessage({
        type: 'update',
        headers: parsed.headers,
        rows: parsed.rows,
        isOdooAccess,
        moduleName: projectContext?.currentModule?.moduleName || '',
        columnDocs: COLUMN_DOCS,
      });
    };

    const rescanProjectContext = () => {
      projectContext = filePath ? collectOdooProjectContext(filePath, workspaceRoots()) : null;
      webviewPanel.webview.postMessage({ type: 'contextUpdated' });
    };

    const scheduleProjectRescan = () => {
      if (rescanTimer) clearTimeout(rescanTimer);
      rescanTimer = setTimeout(() => {
        rescanTimer = null;
        rescanProjectContext();
      }, 300);
    };

    const rebuildFileWatchers = () => {
      watcherSubscriptions.forEach((sub) => sub.dispose());
      fileWatchers.forEach((watcher) => watcher.dispose());
      watcherSubscriptions = [];
      fileWatchers = [];

      const roots = new Set(workspaceRoots());
      if (projectContext?.currentModule?.moduleDir) {
        roots.add(path.dirname(projectContext.currentModule.moduleDir));
      } else if (filePath) {
        roots.add(path.dirname(path.resolve(filePath)));
      }

      for (const root of roots) {
        const baseUri = vscode.Uri.file(root);
        for (const pattern of ['**/*.py', '**/*.xml']) {
          const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(baseUri, pattern)
          );
          watcherSubscriptions.push(
            watcher.onDidChange(scheduleProjectRescan),
            watcher.onDidCreate(scheduleProjectRescan),
            watcher.onDidDelete(scheduleProjectRescan)
          );
          fileWatchers.push(watcher);
        }
      }
    };

    const changeDocSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== document.uri.toString() || isApplyingEdit) {
        return;
      }
      if (e.document.getText() === lastSyncedText) {
        return;
      }
      sendDocumentToWebview();
    });

    const msgSub = webviewPanel.webview.onDidReceiveMessage(async (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ready') {
        sendDocumentToWebview();
        return;
      }

      if (msg.type === 'rescan') {
        rescanProjectContext();
        rebuildFileWatchers();
        sendDocumentToWebview();
        return;
      }

      if (msg.type === 'openAsText') {
        await vscode.commands.executeCommand('vscode.openWith', document.uri, 'default');
        return;
      }

      if (msg.type === 'requestSuggestions') {
        const items = getCellSuggestions({
          columnName: msg.columnName || '',
          rowValues: msg.rowValues || {},
          query: msg.query || '',
          projectContext,
          existingRows: msg.existingRows || [],
        });
        webviewPanel.webview.postMessage({
          type: 'suggestions',
          requestId: msg.requestId,
          items: items.slice(0, 80),
        });
        return;
      }

      if (msg.type === 'edit') {
        const nextText = serializeCsv(msg.headers || [], msg.rows || []);
        if (nextText === document.getText()) return;

        isApplyingEdit = true;
        lastSyncedText = nextText;
        try {
          const edit = new vscode.WorkspaceEdit();
          const fullRange = new vscode.Range(
            document.positionAt(0),
            document.positionAt(document.getText().length)
          );
          edit.replace(document.uri, fullRange, nextText);
          await vscode.workspace.applyEdit(edit);
        } finally {
          isApplyingEdit = false;
        }
      }
    });

    const workspaceFoldersSub = vscode.workspace.onDidChangeWorkspaceFolders(() => {
      rebuildFileWatchers();
      scheduleProjectRescan();
    });
    rebuildFileWatchers();

    webviewPanel.onDidDispose(() => {
      if (rescanTimer) clearTimeout(rescanTimer);
      watcherSubscriptions.forEach((sub) => sub.dispose());
      fileWatchers.forEach((watcher) => watcher.dispose());
      changeDocSub.dispose();
      msgSub.dispose();
      workspaceFoldersSub.dispose();
    });
  }

  /**
   * @param {import('vscode').Webview} webview
   */
  getHtmlForWebview(webview) {
    const nonce = crypto.randomBytes(16).toString('hex');
    const styleUri = webview.asWebviewUri(
      this.vscode.Uri.joinPath(this.context.extensionUri, 'media', 'csvEditor.css')
    );
    const scriptUri = webview.asWebviewUri(
      this.vscode.Uri.joinPath(this.context.extensionUri, 'media', 'csvEditor.js')
    );

    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>Odoo Access CSV</title>
</head>
<body>
  <div class="toolbar">
    <div class="toolbar-left">
      <span class="title-badge" id="title-badge">Odoo CSV</span>
      <span class="module-pill" id="module-pill" hidden></span>
      <span class="hint-text">Ctrl+Espace / Maj+Espace : autocomplétion · Tab / Entrée : naviguer</span>
    </div>
    <div class="toolbar-actions">
      <button id="btn-add-row" class="btn primary">+ Ligne</button>
      <button id="btn-del-row" class="btn" title="Supprimer la ligne sélectionnée">Supprimer ligne</button>
      <button id="btn-rescan" class="btn" title="Re-scanner les modèles et groupes du module">↻ Rescan</button>
      <button id="btn-open-text" class="btn" title="Ouvrir en éditeur texte brut">Texte brut</button>
    </div>
  </div>

  <div class="table-container" id="table-container">
    <table class="csv-table" id="csv-table">
      <thead id="csv-thead"></thead>
      <tbody id="csv-tbody"></tbody>
    </table>
  </div>

  <div class="ac-popup" id="ac-popup" hidden></div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

module.exports = {
  OdooCsvEditorProvider,
};

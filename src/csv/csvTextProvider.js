/**
 * Plain-text VS Code Completion & Hover providers for Odoo CSV files (e.g. `ir.access.csv`).
 */

'use strict';

const { collectOdooProjectContext } = require('./odooScanner');
const { COLUMN_DOCS, getCellSuggestions } = require('./odooAccessSchema');
const { formatCsvCell, analyzeCsvCursor } = require('./csvUtils');

/**
 * Pure descriptor helper for raw CSV text completion.
 */
function getCsvCompletionDescriptors(text, offset, filePath, workspaceRoots = []) {
  const ctx = analyzeCsvCursor(text, offset);
  if (!ctx || ctx.isHeader || !ctx.columnName) {
    return [];
  }

  const projectContext = filePath ? collectOdooProjectContext(filePath, workspaceRoots) : null;
  const suggestions = getCellSuggestions({
    columnName: ctx.columnName,
    rowValues: ctx.rowValues,
    query: ctx.prefix,
    projectContext,
    existingRows: ctx.existingRows,
  });

  return suggestions.map((s, idx) => {
    // If value contains commas (e.g. domain) and user isn't already inside quotes, quote it
    const insertText = ctx.inQuotes ? s.value : formatCsvCell(s.value);
    return {
      label: s.value,
      detail: `${s.badge} — ${s.description}`,
      documentation: `**\`${ctx.columnName}\`** (${s.badge})\n\n${s.description}`,
      insertText,
      filterText: s.value,
      sortText: String(idx).padStart(4, '0'),
      replaceStart: ctx.replaceStart,
      replaceEnd: ctx.replaceEnd,
    };
  });
}

/**
 * Wire CSV CompletionItemProvider and HoverProvider to VS Code API.
 * @param {typeof import('vscode')} vscode
 */
function createCsvVSCodeProviders(vscode) {
  const completionProvider = {
    provideCompletionItems(document, position) {
      const text = document.getText();
      const offset = document.offsetAt(position);
      const workspaceRoots = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
      const filePath = document.uri.scheme === 'file' ? document.uri.fsPath : '';

      const items = getCsvCompletionDescriptors(text, offset, filePath, workspaceRoots);
      if (items.length === 0) return undefined;

      return items.map((d) => {
        const item = new vscode.CompletionItem(d.label, vscode.CompletionItemKind.Value);
        item.detail = d.detail;
        item.filterText = d.filterText;
        item.sortText = d.sortText;
        item.insertText = d.insertText;
        item.range = new vscode.Range(
          document.positionAt(d.replaceStart),
          document.positionAt(d.replaceEnd)
        );
        item.documentation = new vscode.MarkdownString(d.documentation);
        return item;
      });
    },
  };

  const hoverProvider = {
    provideHover(document, position) {
      const ctx = analyzeCsvCursor(document.getText(), document.offsetAt(position));
      if (!ctx) return undefined;
      const docText = COLUMN_DOCS[ctx.columnName];
      if (!docText) return undefined;
      return new vscode.Hover(new vscode.MarkdownString(`**\`${ctx.columnName}\`**\n\n${docText}`));
    },
  };

  return { completionProvider, hoverProvider };
}

module.exports = {
  getCsvCompletionDescriptors,
  createCsvVSCodeProviders,
};

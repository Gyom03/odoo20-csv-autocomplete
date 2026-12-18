'use strict';

const vscode = require('vscode');
const { createCsvVSCodeProviders } = require('./csv/csvTextProvider');
const { OdooCsvEditorProvider } = require('./csv/csvEditorProvider');

/** @param {vscode.ExtensionContext} context */
function activate(context) {
  const csvProviders = createCsvVSCodeProviders(vscode);
  const csvSelector = { pattern: '**/*.csv' };

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      csvSelector,
      csvProviders.completionProvider,
      ',',
      '"',
      "'",
      '.',
      '_'
    ),
    vscode.languages.registerHoverProvider(csvSelector, csvProviders.hoverProvider),
    vscode.window.registerCustomEditorProvider(
      'odooCsv.accessCsvEditor',
      new OdooCsvEditorProvider(vscode, context),
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );
}

function deactivate() {}

module.exports = { activate, deactivate };

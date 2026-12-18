/**
 * Scans Odoo modules (current module first, then workspace modules) for:
 * - Models (`_name`, `_inherit`, `_description`) and their `fields.*`
 * - Security groups (`<record model="res.groups" id="...">`)
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const IGNORED_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  '__pycache__',
  'node_modules',
  '.venv',
  'venv',
  '.tox',
  'dist',
  'build',
]);

/**
 * Walk upward from `filePath` to find the nearest Odoo module root (`__manifest__.py`).
 * @param {string} filePath
 * @returns {{ moduleDir: string, moduleName: string } | null}
 */
function findModuleRoot(filePath) {
  if (!filePath) return null;
  let dir = path.dirname(path.resolve(filePath));
  while (true) {
    if (
      fs.existsSync(path.join(dir, '__manifest__.py')) ||
      fs.existsSync(path.join(dir, '__openerp__.py'))
    ) {
      return {
        moduleDir: dir,
        moduleName: path.basename(dir),
      };
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Discover Odoo modules under `roots` (excluding `currentModuleDir`).
 * @param {string[]} roots
 * @param {string | null} currentModuleDir
 * @param {number} [maxDepth=4]
 * @returns {Array<{ moduleDir: string, moduleName: string }>}
 */
function findWorkspaceModules(roots, currentModuleDir, maxDepth = 4) {
  const found = [];
  const seenDirs = new Set();

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let resolved;
    try {
      resolved = fs.realpathSync(dir);
    } catch {
      return;
    }
    if (seenDirs.has(resolved)) return;
    seenDirs.add(resolved);

    if (
      fs.existsSync(path.join(resolved, '__manifest__.py')) ||
      fs.existsSync(path.join(resolved, '__openerp__.py'))
    ) {
      if (!currentModuleDir || resolved !== fs.realpathSync(currentModuleDir)) {
        found.push({
          moduleDir: resolved,
          moduleName: path.basename(resolved),
        });
      }
      return; // Odoo modules are not nested inside other Odoo modules
    }

    let entries;
    try {
      entries = fs.readdirSync(resolved, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      walk(path.join(resolved, entry.name), depth + 1);
    }
  }

  for (const root of roots || []) {
    if (root && fs.existsSync(root)) {
      walk(root, 0);
    }
  }
  return found;
}

/**
 * Recursively collect files with given extension(s) inside a directory.
 * @param {string} dir
 * @param {string[]} exts
 * @returns {string[]}
 */
function collectFiles(dir, exts) {
  const results = [];
  function walk(current) {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (exts.some((ext) => entry.name.endsWith(ext))) {
        results.push(full);
      }
    }
  }
  walk(dir);
  return results;
}

/**
 * Parse Python source for Odoo model classes (`_name`, `_inherit`, `_description`, `fields.*`).
 * @param {string} source
 * @param {string} moduleName
 * @param {number} tier
 */
function parsePythonModels(source, moduleName, tier) {
  const models = [];
  // Split roughly by top-level `class ...:` blocks
  const classMatches = [...source.matchAll(/^class\s+[A-Za-z_]\w*\s*\([^)]*\)\s*:/gm)];
  for (let idx = 0; idx < classMatches.length; idx++) {
    const start = classMatches[idx].index;
    const end = idx + 1 < classMatches.length ? classMatches[idx + 1].index : source.length;
    const block = source.slice(start, end);

    const nameMatch = /^\s+_name\s*=\s*['"]([a-zA-Z0-9_.]+)['"]/m.exec(block);
    const inheritSingle = /^\s+_inherit\s*=\s*['"]([a-zA-Z0-9_.]+)['"]/m.exec(block);
    const modelName = nameMatch ? nameMatch[1] : inheritSingle ? inheritSingle[1] : null;
    if (!modelName) continue;

    const descMatch = /^\s+_description\s*=\s*['"]([^'"]*)['"]/m.exec(block);
    const description = descMatch ? descMatch[1] : '';

    const fields = [];
    const fieldRe = /^\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*fields\.([A-Z][A-Za-z0-9_]*)\s*\(([\s\S]*?)^\s*(?=[a-zA-Z_@#\n]|\Z)/gm;
    // Simpler line-by-line / paren-balanced scan for fields.*
    const fieldStartRe = /^\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*fields\.([A-Z][A-Za-z0-9_]*)\s*\(/gm;
    let fm;
    while ((fm = fieldStartRe.exec(block)) !== null) {
      const fieldName = fm[1];
      const fieldType = fm[2];
      // Extract args snippet up to closing ')' or 240 chars
      const rest = block.slice(fm.index + fm[0].length, fm.index + fm[0].length + 240);
      let comodel = '';
      if (fieldType === 'Many2one' || fieldType === 'One2many' || fieldType === 'Many2many') {
        const cm = /^\s*['"]([a-zA-Z0-9_.]+)['"]/.exec(rest) || /comodel_name\s*=\s*['"]([a-zA-Z0-9_.]+)['"]/.exec(rest);
        if (cm) comodel = cm[1];
      }
      const strMatch = /string\s*=\s*['"]([^'"]*)['"]/.exec(rest);
      fields.push({
        name: fieldName,
        type: fieldType,
        comodel,
        label: strMatch ? strMatch[1] : '',
      });
    }
    void fieldRe;

    models.push({
      name: modelName,
      isNewModel: Boolean(nameMatch),
      description,
      moduleName,
      tier,
      fields,
    });
  }
  return models;
}

/**
 * Parse XML source for `<record model="res.groups" id="...">`.
 * @param {string} source
 * @param {string} moduleName
 * @param {number} tier
 */
function parseXmlGroups(source, moduleName, tier) {
  const groups = [];
  const recRe = /<record\b([^>]*)>([\s\S]*?)<\/record>/g;
  let m;
  while ((m = recRe.exec(source)) !== null) {
    const attrs = m[1];
    const body = m[2];
    if (!/\bmodel\s*=\s*["']res\.groups["']/.test(attrs)) continue;
    const idMatch = /\bid\s*=\s*["']([^"']+)["']/.exec(attrs);
    if (!idMatch) continue;
    const rawId = idMatch[1];
    const xmlId = rawId.includes('.') ? rawId : `${moduleName}.${rawId}`;

    const nameMatch = /<field\b[^>]*\bname\s*=\s*["']name["'][^>]*>([\s\S]*?)<\/field>/.exec(body);
    const commentMatch = /<field\b[^>]*\bname\s*=\s*["']comment["'][^>]*>([\s\S]*?)<\/field>/.exec(body);

    groups.push({
      id: xmlId,
      label: nameMatch ? nameMatch[1].trim() : rawId,
      description: commentMatch ? commentMatch[1].trim().replace(/\s+/g, ' ') : '',
      moduleName,
      tier,
    });
  }
  return groups;
}

/**
 * Scan one Odoo module directory for its models, fields, and groups.
 */
function scanModule(moduleDir, moduleName, tier) {
  const pyFiles = collectFiles(moduleDir, ['.py']);
  const xmlFiles = collectFiles(moduleDir, ['.xml']);

  const models = [];
  for (const py of pyFiles) {
    try {
      const src = fs.readFileSync(py, 'utf8');
      models.push(...parsePythonModels(src, moduleName, tier));
    } catch {
      // ignore unreadable files
    }
  }

  const groups = [];
  for (const xml of xmlFiles) {
    try {
      const src = fs.readFileSync(xml, 'utf8');
      groups.push(...parseXmlGroups(src, moduleName, tier));
    } catch {
      // ignore unreadable files
    }
  }

  return { models, groups };
}

/**
 * Collect proximity-ranked Odoo context for a given CSV file path and workspace folders.
 * Tier 0 = current module, Tier 1 = other workspace modules.
 *
 * @param {string} filePath
 * @param {string[]} [workspaceFolders]
 */
function collectOdooProjectContext(filePath, workspaceFolders = []) {
  const currentModule = findModuleRoot(filePath);
  const searchRoots = new Set(workspaceFolders || []);
  if (currentModule) {
    searchRoots.add(path.dirname(currentModule.moduleDir));
  } else if (filePath) {
    searchRoots.add(path.dirname(path.resolve(filePath)));
  }

  const otherModules = findWorkspaceModules(
    [...searchRoots],
    currentModule ? currentModule.moduleDir : null
  );

  /** @type {Map<string, any>} */
  const modelsMap = new Map();
  /** @type {Map<string, any>} */
  const groupsMap = new Map();

  function mergeScan(scanResult) {
    for (const m of scanResult.models) {
      const existing = modelsMap.get(m.name);
      if (!existing) {
        modelsMap.set(m.name, {
          name: m.name,
          description: m.description,
          moduleName: m.moduleName,
          tier: m.tier,
          isNewModel: m.isNewModel,
          fields: new Map(m.fields.map((f) => [f.name, f])),
        });
      } else {
        // Keep lowest tier (closest module), merge fields & description
        if (m.tier < existing.tier && m.isNewModel) {
          existing.tier = m.tier;
          existing.moduleName = m.moduleName;
        }
        if (!existing.description && m.description) {
          existing.description = m.description;
        }
        for (const f of m.fields) {
          if (!existing.fields.has(f.name)) {
            existing.fields.set(f.name, f);
          }
        }
      }
    }

    for (const g of scanResult.groups) {
      const existing = groupsMap.get(g.id);
      if (!existing || g.tier < existing.tier) {
        groupsMap.set(g.id, g);
      }
    }
  }

  if (currentModule) {
    mergeScan(scanModule(currentModule.moduleDir, currentModule.moduleName, 0));
  }
  for (const mod of otherModules) {
    mergeScan(scanModule(mod.moduleDir, mod.moduleName, 1));
  }

  return {
    currentModule,
    otherModules,
    modelsMap,
    groupsMap,
  };
}

module.exports = {
  findModuleRoot,
  findWorkspaceModules,
  parsePythonModels,
  parseXmlGroups,
  scanModule,
  collectOdooProjectContext,
};

/**
 * Odoo 20.0 `ir.access.csv` schema, built-in groups/operations/models,
 * and proximity-first + alphabetical cell suggestion builder.
 */

'use strict';

/**
 * Exact CRUD_SELECTION from Odoo 20.0 `odoo/addons/base/models/ir_access.py`.
 */
const ODOO_20_OPERATIONS = [
  { value: 'crud', label: 'Create, Read, Update, Delete', description: 'Full access (c, r, u, d)' },
  { value: 'cru', label: 'Create, Read, Update', description: 'Create, read, and update without delete' },
  { value: 'crd', label: 'Create, Read, Delete', description: 'Create, read, and delete without update' },
  { value: 'cud', label: 'Create, Update, Delete', description: 'Write operations without read' },
  { value: 'rud', label: 'Read, Update, Delete', description: 'Read, update, and delete without create' },
  { value: 'cr', label: 'Create, Read', description: 'Create and read only' },
  { value: 'cu', label: 'Create, Update', description: 'Create and update only' },
  { value: 'cd', label: 'Create, Delete', description: 'Create and delete only' },
  { value: 'ru', label: 'Read, Update', description: 'Read and update only' },
  { value: 'rd', label: 'Read, Delete', description: 'Read and delete only' },
  { value: 'ud', label: 'Update, Delete', description: 'Update and delete only' },
  { value: 'c', label: 'Create', description: 'Create only' },
  { value: 'r', label: 'Read', description: 'Read only' },
  { value: 'u', label: 'Update', description: 'Update / write only' },
  { value: 'd', label: 'Delete', description: 'Delete / unlink only' },
];

/**
 * Exact `res.groups` XMLIDs from Odoo 20.0 `odoo/addons/base/security/base_groups.xml`.
 */
const ODOO_20_BASE_GROUPS = [
  { id: 'base.default_user_group', label: 'Default access for new users', description: 'Template group copied to newly created users.' },
  { id: 'base.group_allow_export', label: 'Allowed (Export)', description: 'Allows exporting records.' },
  { id: 'base.group_erp_manager', label: 'Access Rights', description: 'Manage users and access rights (implies base.group_user).' },
  { id: 'base.group_everyone', label: 'Role / Everyone', description: 'Includes all users (internal, portal, and public).' },
  { id: 'base.group_multi_company', label: 'Multi Companies', description: 'Enables multi-company features.' },
  { id: 'base.group_multi_currency', label: 'Multi Currencies', description: 'Enables multi-currency features.' },
  { id: 'base.group_no_one', label: 'Technical Features', description: 'Shows technical fields and developer menus.' },
  { id: 'base.group_partner_manager', label: 'Creation (Contact)', description: 'Allows creating/managing partner records.' },
  { id: 'base.group_portal', label: 'Role / Portal', description: 'Portal users with restricted access rights.' },
  { id: 'base.group_public', label: 'Role / Public', description: 'Unauthenticated public website visitors.' },
  { id: 'base.group_sanitize_override', label: 'Bypass HTML Field Sanitize', description: 'Allows bypassing HTML sanitization.' },
  { id: 'base.group_system', label: 'Role / Administrator', description: 'Access to settings to configure apps.' },
  { id: 'base.group_user', label: 'Role / User', description: 'Standard internal user with access to the home menu.' },
  { id: 'base.group_user_regular', label: 'Is regular user', description: 'Base group for regular privilege tier (higher than light user).' },
];

/**
 * Common built-in Odoo 20 models (Tier 2 fallback, sorted alphabetically when displayed).
 */
const ODOO_20_BUILTIN_MODELS = [
  { name: 'account.move', description: 'Journal Entry' },
  { name: 'crm.lead', description: 'Lead/Opportunity' },
  { name: 'hr.employee', description: 'Employee' },
  { name: 'ir.access', description: 'Access' },
  { name: 'ir.attachment', description: 'Attachment' },
  { name: 'ir.config_parameter', description: 'System Parameter' },
  { name: 'ir.cron', description: 'Scheduled Actions' },
  { name: 'ir.default', description: 'Default Values' },
  { name: 'ir.model', description: 'Models' },
  { name: 'ir.module.module', description: 'Module' },
  { name: 'ir.sequence', description: 'Sequence' },
  { name: 'ir.ui.menu', description: 'Menu' },
  { name: 'ir.ui.view', description: 'View' },
  { name: 'mail.activity', description: 'Activity' },
  { name: 'mail.message', description: 'Message' },
  { name: 'product.product', description: 'Product Variant' },
  { name: 'product.template', description: 'Product' },
  { name: 'project.project', description: 'Project' },
  { name: 'project.task', description: 'Task' },
  { name: 'purchase.order', description: 'Purchase Order' },
  { name: 'res.company', description: 'Companies' },
  { name: 'res.country', description: 'Country' },
  { name: 'res.currency', description: 'Currency' },
  { name: 'res.groups', description: 'Access Groups' },
  { name: 'res.lang', description: 'Languages' },
  { name: 'res.partner', description: 'Contact' },
  { name: 'res.users', description: 'User' },
  { name: 'sale.order', description: 'Sales Order' },
  { name: 'stock.picking', description: 'Transfer' },
];

const STANDARD_DOMAIN_PATTERNS = [
  { value: "[(1, '=', 1)]", description: 'Match all records (unrestricted).' },
  { value: "[('active', '=', True)]", description: 'Only active records.' },
  { value: "[('company_id', 'in', company_ids)]", description: 'Records belonging to allowed companies.' },
  { value: "[('create_uid', '=', user.id)]", description: 'Records created by the current user.' },
  { value: "[('user_id', '=', user.id)]", description: 'Records assigned to the current user.' },
  { value: "[('user_id', 'in', [user.id, False])]", description: 'Records assigned to current user or unassigned.' },
];

const COLUMN_DOCS = {
  id: 'Identifiant externe (XMLID) unique de la règle `ir.access` (ex. `access_estate_property_user`).',
  name: 'Nom descriptif de la règle d’accès (ex. `access.estate.property.user`).',
  model_id: 'Nom technique du modèle Odoo 20 cible (ex. `estate.property`, sans préfixe `model_`).',
  'model_id:id': 'Identifiant XMLID du modèle (format Odoo <= 19 : `model_estate_property`).',
  'group_id/id': 'Groupe de sécurité (`res.groups`, ex. `base.group_user`). Laisser vide pour une règle globale.',
  operation: "Opérations autorisées dans Odoo 20 : combinaison de `c` (create), `r` (read), `u` (update), `d` (delete).",
  domain: "Domaine Python filtrant les enregistrements accessibles (ex. `[('user_id', '=', user.id)]`).",
};

function shortGroupSuffix(groupId) {
  if (!groupId) return 'all';
  const raw = groupId.includes('.') ? groupId.split('.')[1] : groupId;
  return raw.replace(/^group_/, '');
}

function compareSuggestions(a, b) {
  if (a.tier !== b.tier) return a.tier - b.tier;
  const subA = a.subTier ?? 0;
  const subB = b.subTier ?? 0;
  if (subA !== subB) return subA - subB;
  return a.value.localeCompare(b.value, 'en', { sensitivity: 'base' });
}

function tierBadge(tier, moduleName) {
  if (tier === 0) return moduleName ? `Module (${moduleName})` : 'Module actuel';
  if (tier === 1) return moduleName ? `Workspace (${moduleName})` : 'Workspace';
  return 'Odoo 20';
}

/**
 * Build proximity-first, alphabetically-sorted suggestions for a given CSV column & row.
 *
 * @param {object} opts
 * @param {string} opts.columnName
 * @param {Record<string, string>} opts.rowValues
 * @param {string} [opts.query='']
 * @param {ReturnType<import('./odooScanner').collectOdooProjectContext> | null} opts.projectContext
 * @param {Array<Record<string, string>>} [opts.existingRows=[]]
 */
function getCellSuggestions({
  columnName,
  rowValues = {},
  query = '',
  projectContext = null,
  existingRows = [],
}) {
  const modelsMap = projectContext ? projectContext.modelsMap : new Map();
  const groupsMap = projectContext ? projectContext.groupsMap : new Map();
  const currentModName = projectContext?.currentModule?.moduleName || '';

  const items = [];
  const seen = new Set();

  function add(item) {
    if (!item.value || seen.has(item.value)) return;
    seen.add(item.value);
    items.push(item);
  }

  const rowModel = (rowValues.model_id || '').trim() ||
    ((rowValues['model_id:id'] || '').startsWith('model_')
      ? rowValues['model_id:id'].slice(6).replace(/_/g, '.')
      : '');
  const rowGroup = (rowValues['group_id/id'] || '').trim();

  if (columnName === 'model_id' || columnName === 'model_id:id') {
    const isLegacy = columnName === 'model_id:id';
    const formatModel = (name) => (isLegacy ? `model_${name.replace(/\./g, '_')}` : name);

    for (const m of modelsMap.values()) {
      add({
        value: formatModel(m.name),
        tier: m.tier,
        badge: tierBadge(m.tier, m.moduleName),
        description: m.description || `Model ${m.name}`,
      });
    }
    for (const m of ODOO_20_BUILTIN_MODELS) {
      add({
        value: formatModel(m.name),
        tier: 2,
        badge: 'Odoo 20',
        description: m.description,
      });
    }
  } else if (columnName === 'group_id/id') {
    for (const g of groupsMap.values()) {
      add({
        value: g.id,
        tier: g.tier,
        badge: tierBadge(g.tier, g.moduleName),
        description: g.description ? `${g.label} — ${g.description}` : g.label,
      });
    }
    for (const g of ODOO_20_BASE_GROUPS) {
      add({
        value: g.id,
        tier: 2,
        badge: 'Odoo 20',
        description: `${g.label} — ${g.description}`,
      });
    }
  } else if (columnName === 'operation') {
    ODOO_20_OPERATIONS.forEach((op, index) => {
      add({
        value: op.value,
        tier: 0,
        subTier: index,
        badge: 'Odoo 20',
        description: `${op.label} — ${op.description}`,
      });
    });
  } else if (columnName === 'id' || columnName === 'name') {
    const isNameCol = columnName === 'name';
    const groupSuffix = shortGroupSuffix(rowGroup);

    // Highest priority: derived directly from current row's model_id
    if (rowModel) {
      const under = rowModel.replace(/\./g, '_');
      if (isNameCol) {
        add({
          value: `access.${rowModel}.${groupSuffix}`,
          tier: 0,
          subTier: 0,
          badge: currentModName ? `Module (${currentModName})` : 'Ligne',
          description: `Nom standard pour ${rowModel} (${rowGroup || 'global'})`,
        });
        add({
          value: `${under} ${groupSuffix}`,
          tier: 0,
          subTier: 0,
          badge: 'Convention Odoo',
          description: `Style Odoo base pour ${rowModel}`,
        });
      } else {
        add({
          value: `access_${under}_${groupSuffix}`,
          tier: 0,
          subTier: 0,
          badge: currentModName ? `Module (${currentModName})` : 'Ligne',
          description: `XMLID standard pour ${rowModel} (${rowGroup || 'global'})`,
        });
      }
    }

    // All models in current module (tier 0) & workspace (tier 1), alphabetically
    for (const m of modelsMap.values()) {
      const under = m.name.replace(/\./g, '_');
      for (const suffix of ['user', 'manager']) {
        const val = isNameCol ? `access.${m.name}.${suffix}` : `access_${under}_${suffix}`;
        add({
          value: val,
          tier: m.tier,
          subTier: 1,
          badge: tierBadge(m.tier, m.moduleName),
          description: m.description ? `${m.description} (${suffix})` : `${m.name} (${suffix})`,
        });
      }
    }

    // Existing row names/ids as reference patterns (tier 2)
    for (const row of existingRows) {
      const val = (row[columnName] || '').trim();
      if (val) {
        add({
          value: val,
          tier: 2,
          subTier: 0,
          badge: 'Existant',
          description: 'Déjà présent dans ce fichier CSV',
        });
      }
    }
  } else if (columnName === 'domain') {
    // Tier 0: fields from the row's model (subTier 0), then all current module models (subTier 1)
    const targetModels = [];
    if (rowModel && modelsMap.has(rowModel)) {
      targetModels.push({ model: modelsMap.get(rowModel), subTier: 0, tierOverride: 0 });
    }
    for (const m of modelsMap.values()) {
      if (m.name !== rowModel) {
        targetModels.push({ model: m, subTier: 1, tierOverride: m.tier });
      }
    }

    for (const { model, subTier, tierOverride } of targetModels) {
      for (const f of model.fields.values()) {
        let rhs = 'True';
        let op = '=';
        if (f.type === 'Boolean') {
          rhs = 'True';
        } else if (f.type === 'Integer' || f.type === 'Float' || f.type === 'Monetary') {
          op = '>';
          rhs = '0';
        } else if (f.type === 'Many2one' && (f.comodel === 'res.users' || f.name === 'user_id')) {
          rhs = 'user.id';
        } else if (f.type === 'Many2one' && (f.comodel === 'res.company' || f.name === 'company_id')) {
          op = 'in';
          rhs = 'company_ids';
        } else if (f.type === 'Many2one') {
          op = '!=';
          rhs = 'False';
        } else {
          op = '!=';
          rhs = 'False';
        }

        add({
          value: `[('${f.name}', '${op}', ${rhs})]`,
          tier: tierOverride,
          subTier,
          badge: `${model.name} · ${f.type}`,
          description: f.label ? `${f.label} (${model.moduleName})` : `Champ ${f.name} de ${model.name}`,
        });
      }
    }

    // Tier 2: standard Odoo 20 domain templates (alphabetical)
    for (const pat of STANDARD_DOMAIN_PATTERNS) {
      add({
        value: pat.value,
        tier: 2,
        subTier: 0,
        badge: 'Odoo 20',
        description: pat.description,
      });
    }
  } else if (['perm_read', 'perm_write', 'perm_create', 'perm_unlink'].includes(columnName)) {
    add({ value: '1', tier: 0, subTier: 0, badge: 'Odoo <= 19', description: 'Permission accordée' });
    add({ value: '0', tier: 0, subTier: 1, badge: 'Odoo <= 19', description: 'Permission refusée' });
  }

  // Filter by query (case-insensitive substring)
  const q = (query || '').trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (it) =>
          it.value.toLowerCase().includes(q) ||
          (it.description && it.description.toLowerCase().includes(q))
      )
    : items;

  // Sort: proximity tier first, then alphabetical (except operation which preserves logical CRUD order when unfiltered)
  if (columnName !== 'operation' || q) {
    filtered.sort(compareSuggestions);
  }

  return filtered;
}

module.exports = {
  ODOO_20_OPERATIONS,
  ODOO_20_BASE_GROUPS,
  ODOO_20_BUILTIN_MODELS,
  STANDARD_DOMAIN_PATTERNS,
  COLUMN_DOCS,
  getCellSuggestions,
};

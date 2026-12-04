// Catalogo persistente de convocatorias abiertas y pertinentes.
//
// Permite reevaluar en cada ciclo oportunidades ya inspeccionadas aunque su fuente
// falle o no vuelva a listarlas (por ejemplo, paginas ya visitadas). Se guarda en el
// archivo de estado del agente y se depura por fecha limite y por antiguedad.

const MAX_CATALOG_ENTRIES = 300;
// Las fuentes con API se consultan en cada ciclo: si una convocatoria deja de aparecer
// durante este plazo, se presume cerrada, cancelada o adjudicada.
const REFRESHABLE_STALE_DAYS = 3;
const MAX_DETAILS_LENGTH = 1500;
const MAX_ELIGIBILITY_LENGTH = 1500;

const STORED_FIELDS = [
  "id",
  "sourceId",
  "sourceName",
  "sourceTier",
  "region",
  "geography",
  "kind",
  "url",
  "title",
  "summary",
  "deadlineIso",
  "amountUsd",
  "detectedAmount",
  "detectedCurrency",
  "publicationNumber",
  "categoryCode",
  "applicantTypeIds",
  "openToForeignApplicants",
  "partnerRequired",
  "refreshable",
  "discoveredAt",
];

function compactOpportunity(opportunity) {
  const compact = {};
  for (const field of STORED_FIELDS) {
    if (opportunity[field] !== undefined) {
      compact[field] = opportunity[field];
    }
  }
  compact.detailsText = String(opportunity.detailsText || "").slice(0, MAX_DETAILS_LENGTH);
  if (opportunity.eligibilityText) {
    compact.eligibilityText = String(opportunity.eligibilityText).slice(0, MAX_ELIGIBILITY_LENGTH);
  }
  return compact;
}

function ensureCatalog(state) {
  if (!state.catalog || typeof state.catalog !== "object" || Array.isArray(state.catalog)) {
    state.catalog = {};
  }
  return state.catalog;
}

function mergeIntoCatalog(state, opportunities, now = new Date()) {
  const catalog = ensureCatalog(state);
  const nowIso = now.toISOString();
  for (const opportunity of opportunities) {
    if (!opportunity?.id) {
      continue;
    }
    const existing = catalog[opportunity.id];
    catalog[opportunity.id] = {
      ...compactOpportunity(opportunity),
      firstSeenAt: existing?.firstSeenAt || nowIso,
      lastSeenAt: nowIso,
    };
  }
  return catalog;
}

function pruneCatalog(state, now = new Date()) {
  const catalog = ensureCatalog(state);
  const nowTime = now.getTime();
  for (const [id, entry] of Object.entries(catalog)) {
    const deadline = new Date(entry.deadlineIso || "").getTime();
    const lastSeen = new Date(entry.lastSeenAt || 0).getTime();
    const expired = !Number.isFinite(deadline) || deadline <= nowTime;
    const stale = entry.refreshable && (nowTime - lastSeen) / 86400000 > REFRESHABLE_STALE_DAYS;
    if (expired || stale) {
      delete catalog[id];
    }
  }

  const entries = Object.entries(catalog);
  if (entries.length > MAX_CATALOG_ENTRIES) {
    entries
      .sort((a, b) => new Date(b[1].lastSeenAt || 0).getTime() - new Date(a[1].lastSeenAt || 0).getTime())
      .slice(MAX_CATALOG_ENTRIES)
      .forEach(([id]) => delete catalog[id]);
  }
  return catalog;
}

function listCatalogOpportunities(state) {
  return Object.values(ensureCatalog(state)).map((entry) => ({ ...entry }));
}

function removeFromCatalog(state, ids) {
  const catalog = ensureCatalog(state);
  for (const id of ids) {
    delete catalog[id];
  }
  return catalog;
}

module.exports = {
  MAX_CATALOG_ENTRIES,
  compactOpportunity,
  mergeIntoCatalog,
  removeFromCatalog,
  pruneCatalog,
  listCatalogOpportunities,
};

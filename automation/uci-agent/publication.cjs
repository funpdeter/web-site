// Publicacion diaria UCI v2: listado de oportunidades recomendadas e historico.
//
// Reglas:
// - El listado publico solo contiene oportunidades viables (recomendacion distinta
//   de "No aplicar") con fecha limite vigente.
// - El listado se fija por dia de Bogota. Ciclos posteriores del mismo dia conservan
//   lo publicado, retiran lo vencido y completan cupos con nuevas recomendaciones.
// - El historico acumula unicamente oportunidades que llegaron a publicarse.

const fs = require("fs");
const { repairText } = require("./text.cjs");
const { normalizeText } = require("./profile.cjs");
const {
  RECOMMENDATION_IMMEDIATE,
  RECOMMENDATION_PARTNER,
} = require("./eligibility.cjs");

const SNAPSHOT_FORMAT_VERSION = 2;
const MAX_PUBLISHED_OPPORTUNITIES = 10;
const MAX_HISTORY_OPPORTUNITIES = 250;
const MAX_PER_SOURCE = 4;
const PUBLICATION_TIME_ZONE = "America/Bogota";
const REGION_ORDER = ["COLOMBIA", "USA", "EUROPA", "INTERNACIONAL"];
const MIN_REGION_QUOTAS = { COLOMBIA: 3, USA: 1, EUROPA: 1 };

const USA_REGION_HINTS = ["grants.gov", "united states", "usaid"];
const EUROPE_REGION_HINTS = ["ted-europa", "europeaid", "europa.eu", "eu-funding"];
const COLOMBIA_REGION_HINTS = ["secop", "minciencias", "mintic", "minambiente", "prosperidadsocial", "gov.co"];

function readJsonFile(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return null;
    }
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (_error) {
    return null;
  }
}

function getPublicationDateKey(value) {
  if (!value) {
    return "";
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: PUBLICATION_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch (_error) {
    return date.toISOString().slice(0, 10);
  }
}

function inferOpportunityRegion(opportunity) {
  const explicit = String(opportunity.region || "").toUpperCase();
  if (REGION_ORDER.includes(explicit)) {
    return explicit;
  }
  if (String(opportunity.sourceTier || "").toLowerCase() === "nacional") {
    return "COLOMBIA";
  }
  const blob = normalizeText(
    `${opportunity.sourceId || ""} ${opportunity.sourceName || ""} ${opportunity.url || ""}`
  );
  if (COLOMBIA_REGION_HINTS.some((hint) => blob.includes(hint))) {
    return "COLOMBIA";
  }
  if (USA_REGION_HINTS.some((hint) => blob.includes(hint))) {
    return "USA";
  }
  if (EUROPE_REGION_HINTS.some((hint) => blob.includes(hint))) {
    return "EUROPA";
  }
  return "INTERNACIONAL";
}

function getPublicOpportunityKey(record) {
  if (!record || typeof record !== "object") {
    return "";
  }
  return String(
    record.id || record.publicationNumber || record.url || `${record.source || ""}|${record.title || ""}`
  ).trim();
}

function recommendationRank(recommendation) {
  if (recommendation === RECOMMENDATION_IMMEDIATE) {
    return 0;
  }
  if (recommendation === RECOMMENDATION_PARTNER) {
    return 1;
  }
  return 2;
}

function getTimestamp(value) {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

// Orden de calidad: recomendacion, puntaje total, alineacion y cierre mas proximo.
function rankCandidates(candidates) {
  return candidates.slice().sort((a, b) => {
    const tier = recommendationRank(a.evaluation.matrix.recommendation) -
      recommendationRank(b.evaluation.matrix.recommendation);
    if (tier !== 0) {
      return tier;
    }
    const total = b.evaluation.matrix.total - a.evaluation.matrix.total;
    if (total !== 0) {
      return total;
    }
    const alignment = b.evaluation.matrix.criteria.alineacionObjetoSocial -
      a.evaluation.matrix.criteria.alineacionObjetoSocial;
    if (alignment !== 0) {
      return alignment;
    }
    return getTimestamp(a.opportunity.deadlineIso) - getTimestamp(b.opportunity.deadlineIso);
  });
}

function toNumberOrNull(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toPublicOpportunityRecord(candidate) {
  const { opportunity, evaluation } = candidate;
  const detectedAmount = toNumberOrNull(opportunity.detectedAmount);
  const amountUsd = toNumberOrNull(opportunity.amountUsd);
  const currency = String(opportunity.detectedCurrency || "").toUpperCase() ||
    (amountUsd !== null ? "USD" : "");

  return {
    id: opportunity.id,
    sourceId: opportunity.sourceId,
    title: repairText(opportunity.title),
    source: repairText(opportunity.sourceName),
    sourceTier: opportunity.sourceTier,
    region: inferOpportunityRegion(opportunity),
    deadline: opportunity.deadlineIso,
    amount: detectedAmount !== null ? detectedAmount : amountUsd,
    currency,
    amountUsd,
    scoreTotal: evaluation.matrix.total,
    recommendation: evaluation.matrix.recommendation,
    isViable: Boolean(candidate.viable),
    themes: (evaluation.matrix.themes || []).slice(0, 3),
    url: opportunity.url,
    publicationNumber: opportunity.publicationNumber || null,
  };
}

function isRecordOpen(record, now) {
  const deadline = new Date(record.deadline || "");
  return !Number.isNaN(deadline.getTime()) && deadline.getTime() > now.getTime();
}

function buildPublishedMemory(previousHistory, previousSnapshot) {
  const keys = new Set();
  for (const source of [previousHistory, previousSnapshot]) {
    const records = Array.isArray(source?.opportunities) ? source.opportunities : [];
    for (const record of records) {
      if (source === previousSnapshot && previousSnapshot?.version !== SNAPSHOT_FORMAT_VERSION) {
        continue;
      }
      const key = getPublicOpportunityKey(record);
      if (key) {
        keys.add(key);
      }
    }
  }
  return keys;
}

// Selecciona hasta `limit` oportunidades: primero las no publicadas antes, luego las
// que ya se publicaron y siguen vigentes; respeta cupos por region y diversidad por fuente.
function selectForPublication(viableCandidates, { alreadyPublished, preselected = [], limit }) {
  const ranked = rankCandidates(viableCandidates);
  const fresh = ranked.filter((item) => !alreadyPublished.has(item.opportunity.id));
  const repeated = ranked.filter((item) => alreadyPublished.has(item.opportunity.id));
  const ordered = [...fresh, ...repeated];

  const selected = preselected.slice();
  const usedIds = new Set(selected.map((item) => item.id));
  const regionCount = {};
  const sourceCount = {};
  for (const record of selected) {
    regionCount[record.region] = (regionCount[record.region] || 0) + 1;
    sourceCount[record.sourceId] = (sourceCount[record.sourceId] || 0) + 1;
  }

  const take = (candidate) => {
    const record = toPublicOpportunityRecord(candidate);
    selected.push(record);
    usedIds.add(record.id);
    regionCount[record.region] = (regionCount[record.region] || 0) + 1;
    sourceCount[record.sourceId] = (sourceCount[record.sourceId] || 0) + 1;
  };

  for (const region of REGION_ORDER) {
    const quota = MIN_REGION_QUOTAS[region] || 0;
    for (const candidate of ordered) {
      if (selected.length >= limit || (regionCount[region] || 0) >= quota) {
        break;
      }
      if (usedIds.has(candidate.opportunity.id) || inferOpportunityRegion(candidate.opportunity) !== region) {
        continue;
      }
      if ((sourceCount[candidate.opportunity.sourceId] || 0) >= MAX_PER_SOURCE) {
        continue;
      }
      take(candidate);
    }
  }

  for (const respectSourceCap of [true, false]) {
    for (const candidate of ordered) {
      if (selected.length >= limit) {
        break;
      }
      if (usedIds.has(candidate.opportunity.id)) {
        continue;
      }
      if (respectSourceCap && (sourceCount[candidate.opportunity.sourceId] || 0) >= MAX_PER_SOURCE) {
        continue;
      }
      take(candidate);
    }
  }

  return selected;
}

function sortForDisplay(records) {
  return records.slice().sort((a, b) => {
    const region = REGION_ORDER.indexOf(a.region) - REGION_ORDER.indexOf(b.region);
    if (region !== 0) {
      return region;
    }
    const tier = recommendationRank(a.recommendation) - recommendationRank(b.recommendation);
    if (tier !== 0) {
      return tier;
    }
    return (b.scoreTotal || 0) - (a.scoreTotal || 0);
  });
}

function summarizeRegions(records) {
  return REGION_ORDER.filter((region) => region !== "INTERNACIONAL" || records.some((r) => r.region === region))
    .map((region) => `${region}: ${records.filter((record) => record.region === region).length}`)
    .join(" | ");
}

function buildPublicSnapshot(viableCandidates, options = {}) {
  const now = options.now || new Date();
  const updatedAt = now.toISOString();
  const todayKey = getPublicationDateKey(now);
  const previousSnapshot = options.previousSnapshot || null;
  const previousHistory = options.previousHistory || null;
  const viable = (viableCandidates || []).filter((item) => item.viable);
  const viableById = new Map(viable.map((item) => [item.opportunity.id, item]));

  // publicationDate ya es la fecha de Bogota (AAAA-MM-DD); no se reinterpreta como UTC.
  const previousDateKey = /^\d{4}-\d{2}-\d{2}$/.test(String(previousSnapshot?.publicationDate || ""))
    ? previousSnapshot.publicationDate
    : getPublicationDateKey(previousSnapshot?.updatedAt);
  const canReuse =
    !options.forceRefresh &&
    previousSnapshot?.version === SNAPSHOT_FORMAT_VERSION &&
    previousDateKey === todayKey &&
    Array.isArray(previousSnapshot.opportunities);

  let preselected = [];
  if (canReuse) {
    preselected = previousSnapshot.opportunities
      .filter((record) => isRecordOpen(record, now))
      .map((record) => {
        const fresh = viableById.get(record.id);
        // Se actualizan datos y puntaje, pero se conserva la seleccion del dia.
        return fresh ? { ...record, ...toPublicOpportunityRecord(fresh) } : record;
      });
  }

  // Al reiniciar el historico la seleccion parte de cero: solo cuenta la calidad.
  const alreadyPublished = options.ignorePublicationMemory
    ? new Set()
    : buildPublishedMemory(previousHistory, previousSnapshot);
  const selected = selectForPublication(viable, {
    alreadyPublished,
    preselected,
    limit: MAX_PUBLISHED_OPPORTUNITIES,
  });
  const opportunities = sortForDisplay(selected);

  return {
    version: SNAPSHOT_FORMAT_VERSION,
    hasOpportunities: opportunities.length > 0,
    updatedAt,
    publicationDate: todayKey,
    reusedForPublicationDay: canReuse,
    opportunities,
    message: opportunities.length
      ? `Oportunidades recomendadas por el agente UCI-F v2 y evaluadas con la matriz de elegibilidad de FUNDETER. ${summarizeRegions(opportunities)}`
      : "Hoy no hay oportunidades que superen la matriz de elegibilidad de FUNDETER.",
  };
}

function buildPublicHistory(snapshot, options = {}) {
  const now = options.now || new Date();
  const updatedAt = now.toISOString();
  const todayKey = getPublicationDateKey(now);
  const previousRecords = !options.reset && Array.isArray(options.previousHistory?.opportunities)
    ? options.previousHistory.opportunities
    : [];
  const currentRecords = Array.isArray(snapshot?.opportunities) ? snapshot.opportunities : [];
  const currentKeys = new Set(currentRecords.map(getPublicOpportunityKey).filter(Boolean));
  const merged = new Map();

  for (const record of previousRecords) {
    const key = getPublicOpportunityKey(record);
    if (!key) {
      continue;
    }
    merged.set(key, { ...record, isArchived: !currentKeys.has(key) });
  }

  for (const record of currentRecords) {
    const key = getPublicOpportunityKey(record);
    if (!key) {
      continue;
    }
    const previous = merged.get(key);
    const firstPublishedAt = previous?.firstPublishedAt || previous?.firstSeenAt || updatedAt;
    const alreadyCountedToday = previous?.lastPublishedOn === todayKey;
    merged.set(key, {
      ...previous,
      ...record,
      firstPublishedAt,
      firstSeenAt: previous?.firstSeenAt || firstPublishedAt,
      lastSeenAt: updatedAt,
      lastPublishedAt: updatedAt,
      lastPublishedOn: todayKey,
      publishCount: alreadyCountedToday
        ? Number(previous.publishCount || 1)
        : Number(previous?.publishCount || 0) + 1,
      isArchived: false,
    });
  }

  const opportunities = Array.from(merged.values())
    .sort((a, b) => {
      if (Boolean(a.isArchived) !== Boolean(b.isArchived)) {
        return a.isArchived ? 1 : -1;
      }
      return new Date(b.lastPublishedAt || 0).getTime() - new Date(a.lastPublishedAt || 0).getTime();
    })
    .slice(0, MAX_HISTORY_OPPORTUNITIES);

  const startedOn = options.reset
    ? todayKey
    : options.previousHistory?.startedOn || options.previousHistory?.historyStartedOn || "";

  return {
    version: SNAPSHOT_FORMAT_VERSION,
    updatedAt,
    startedOn: startedOn || todayKey,
    opportunities,
  };
}

module.exports = {
  SNAPSHOT_FORMAT_VERSION,
  MAX_PUBLISHED_OPPORTUNITIES,
  MAX_HISTORY_OPPORTUNITIES,
  readJsonFile,
  getPublicationDateKey,
  inferOpportunityRegion,
  getPublicOpportunityKey,
  rankCandidates,
  toPublicOpportunityRecord,
  buildPublicSnapshot,
  buildPublicHistory,
};

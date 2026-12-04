const fs = require("fs");
const path = require("path");
const { SOURCE_CATALOG, DISCOVERY_KEYWORDS, OPPORTUNITY_URL_HINTS } = require("./sources.cjs");
const { fetchText, fetchTextWithRetry, sleep } = require("./http.cjs");
const {
  stripHtml,
  extractTitle,
  extractLinks,
  extractDuckDuckGoLinks,
  extractAmount,
  extractDeadline,
  summarizeText,
  hashString,
} = require("./parsers.cjs");
const { repairText } = require("./text.cjs");
const { evaluateOpportunity } = require("./eligibility.cjs");
const { loadState, saveState, hasSeen, markSeen } = require("./state.cjs");
const {
  writeOpportunityPackage,
  writePublicOpportunitySnapshot,
  writePublicOpportunityHistory,
} = require("./generator.cjs");
const { sendOpportunityEmail } = require("./mailer.cjs");
const {
  readJsonFile,
  inferOpportunityRegion,
  rankCandidates,
  buildPublicSnapshot,
  buildPublicHistory,
} = require("./publication.cjs");
const { mergeIntoCatalog, removeFromCatalog, pruneCatalog, listCatalogOpportunities } = require("./catalog.cjs");
const { scanEuFundingTendersConnector, scanWorldBankConnector } = require("./connectors-intl.cjs");

const AGENT_VERSION = "2.0.0";
const TED_API_URL = "https://api.ted.europa.eu/v3/notices/search";
const SECOP_OPEN_DATA_URL = "https://www.datos.gov.co/resource/p6dx-8zbt.json";
const MINCIENCIAS_ACTEI_PLAN_URL =
  "https://minciencias.gov.co/plan-convocatorias-actei-2025-2026-0";
// SECOP publica fechas en hora local de Colombia sin zona horaria.
const BOGOTA_UTC_OFFSET = "-05:00";
// Familias UNSPSC de servicios afines a FUNDETER: agro (70), ambiente (77), gestion y
// consultoria (80), ingenieria, investigacion y TIC (81), comunicacion (82),
// educacion y formacion (86) y servicios comunitarios y sociales (93).
const SECOP_SERVICE_CATEGORY_PREFIXES = ["V1.70", "V1.77", "V1.80", "V1.81", "V1.82", "V1.86", "V1.93"];
const SECOP_TEXT_HINTS = [
  "EDUCA",
  "FORMACI",
  "CAPACITACI",
  "PLAN DE DESARROLLO",
  "ORDENAMIENTO TERRITORIAL",
  "COMUNIDAD",
  "COMUNITARI",
  "GESTION DEL RIESGO",
  "GESTIÓN DEL RIESGO",
  "CAMBIO CLIM",
  "AMBIENTAL",
  "INNOVACI",
  "TECNOLOG",
  "TRANSFORMACI",
  "AGROPECUARI",
  "ENERG",
  "POBLACI",
  "VICTIMAS",
  "VÍCTIMAS",
  "JOVENES",
  "JÓVENES",
  "MUJERES",
];
// Agencias de EE. UU. con programas de cooperacion abiertos a organizaciones extranjeras.
// Las agencias domesticas (NSF, NASA, HHS, HUD, USDA-NIFA...) se excluyen aunque admitan
// socios extranjeros en casos puntuales.
const INTERNATIONAL_US_AGENCY_PREFIXES = ["IAF", "USAID", "MCC", "DOL-ILAB", "USDA-FAS", "PC", "DOI-FWS"];
// En el Departamento de Estado el sufijo indica oficina o embajada: se aceptan las
// oficinas globales o del hemisferio occidental y la embajada en Colombia.
const STATE_DEPARTMENT_COMPATIBLE_UNITS = [
  "COL",
  "WHA",
  "DRL",
  "ECA",
  "INL",
  "PRM",
  "OES",
  "GTIP",
  "GHSD",
  "ENR",
  "GEC",
  "CDP",
];
const FOREIGN_MENTION = /\b(foreign|non-u\.?s\.?|international organi[sz]ations?|non-governmental organi[sz]ations?|ngos?)\b/i;
const NEGATIVE_ELIGIBILITY = /\b(not eligible|ineligible|are not|is not|may not|cannot|can not|excluded|not allowed|no foreign)\b/i;

const TEXT_KEYWORDS = [
  "convocatoria",
  "grant",
  "funding",
  "call for proposals",
  "open call",
  "request for proposals",
  "rfp",
  "tender",
  "procurement",
  "licitacion",
  "contratacion",
  "proposal",
  "cooperacion",
  "subvencion",
  "donor",
  "ngo",
  "organizacion",
];

const NAVIGATION_HINTS = [
  "quienes-somos",
  "contacto",
  "contact",
  "home",
  "inicio",
  "facebook",
  "twitter",
  "instagram",
  "youtube",
  "linkedin",
  "rss",
  "menu",
  "politica",
  "privacy",
  "terminos",
  "about",
];

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function withinWindow(deadlineIso, maxDaysAhead) {
  if (!deadlineIso) {
    return false;
  }
  const deadline = new Date(deadlineIso);
  if (Number.isNaN(deadline.getTime())) {
    return false;
  }
  const now = new Date();
  const delta = deadline.getTime() - now.getTime();
  const days = delta / 86400000;
  return days >= 0 && days <= maxDaysAhead;
}

function toIsoDateTime(value) {
  if (!value) {
    return null;
  }
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

function parseNumberLoose(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const raw = String(value).replace(/[^\d.,]/g, "");
  if (!raw) {
    return null;
  }

  let normalized = raw;
  const hasComma = normalized.includes(",");
  const hasDot = normalized.includes(".");

  if (hasComma && hasDot) {
    if (normalized.lastIndexOf(",") > normalized.lastIndexOf(".")) {
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = normalized.replace(/,/g, "");
    }
  } else if (hasComma) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseWholeCurrencyAmount(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const digits = String(value).replace(/[^\d]/g, "");
  if (!digits) {
    return null;
  }
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function toAmount(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const normalized = String(value).replace(/[^\d.]/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function linkLooksRelevant(url, text) {
  const blob = normalize(`${url} ${text}`);
  return OPPORTUNITY_URL_HINTS.some((hint) => blob.includes(hint));
}

function pageLooksRelevant(title, text) {
  const blob = normalize(`${title} ${text}`);
  const matches = TEXT_KEYWORDS.reduce((acc, keyword) => (blob.includes(keyword) ? acc + 1 : acc), 0);
  return matches >= 2;
}

function scoreLink(link) {
  const blob = normalize(`${link.href} ${link.text || ""}`);
  let score = 0;

  if (OPPORTUNITY_URL_HINTS.some((hint) => blob.includes(hint))) {
    score += 3;
  }
  const keywordMatches = DISCOVERY_KEYWORDS.reduce(
    (acc, keyword) => (blob.includes(normalize(keyword)) ? acc + 1 : acc),
    0
  );
  score += Math.min(4, keywordMatches);
  if (NAVIGATION_HINTS.some((hint) => blob.includes(hint))) {
    score -= 3;
  }
  if (blob.includes("http")) {
    score += 1;
  }
  return score;
}

function buildSearchQueries(source, config) {
  if (!config.useSearchEngine || !Array.isArray(source.domains) || !source.domains.length) {
    return [];
  }
  const baseKeywords = Array.isArray(source.searchKeywords) && source.searchKeywords.length
    ? source.searchKeywords
    : [
        "convocatoria",
        "grant",
        "call for proposals",
        "funding",
        "request for proposals",
        "procurement",
      ];
  const filters = [
    "fundacion",
    "foundation",
    "ngo",
    "nonprofit",
    "social",
    "territorial",
    "education",
    "innovation",
    "sustainable development",
  ];
  const queries = [];

  for (const domain of source.domains) {
    for (const keyword of baseKeywords) {
      const query = `site:${domain} "${keyword}" (${filters.join(" OR ")})`;
      queries.push(query);
      if (queries.length >= config.searchQueriesPerSource) {
        return queries;
      }
    }
  }

  return queries;
}

function parseUsDateToIso(value) {
  if (!value) {
    return null;
  }
  const normalized = String(value).trim();
  const match = normalized.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) {
    return null;
  }
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

function toAbsoluteUrl(value, baseUrl) {
  if (!value) {
    return "";
  }
  try {
    return new URL(String(value), baseUrl).toString();
  } catch (_error) {
    return "";
  }
}

function parseTextDateToIso(value) {
  if (!value) {
    return null;
  }

  const normalized = normalize(String(value))
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const monthMap = {
    enero: 1,
    january: 1,
    febrero: 2,
    february: 2,
    marzo: 3,
    march: 3,
    abril: 4,
    april: 4,
    mayo: 5,
    may: 5,
    junio: 6,
    june: 6,
    julio: 7,
    july: 7,
    agosto: 8,
    august: 8,
    septiembre: 9,
    september: 9,
    setiembre: 9,
    octubre: 10,
    october: 10,
    noviembre: 11,
    november: 11,
    diciembre: 12,
    december: 12,
  };

  const patterns = [
    /(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)?\s*(\d{1,2})\s+(enero|january|febrero|february|marzo|march|abril|april|mayo|may|junio|june|julio|july|agosto|august|septiembre|september|setiembre|octubre|october|noviembre|november|diciembre|december)\s+(\d{4})/i,
    /(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)?\s*(enero|january|febrero|february|marzo|march|abril|april|mayo|may|junio|june|julio|july|agosto|august|septiembre|september|setiembre|octubre|october|noviembre|november|diciembre|december)\s+(\d{1,2})\s+(\d{4})/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) {
      continue;
    }
    const monthText = pattern === patterns[0] ? match[2] : match[1];
    const day = Number(pattern === patterns[0] ? match[1] : match[2]);
    const year = Number(match[3]);
    const month = monthMap[monthText];
    if (!month || !Number.isFinite(day) || !Number.isFinite(year)) {
      continue;
    }
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  return null;
}

function parseDeadlineFromRemainingDays(text) {
  if (!text) {
    return null;
  }
  const match = normalize(String(text)).match(/cierra\s+en:\s*(\d+)\s*dia/iu);
  if (!match) {
    return null;
  }
  const remainingDays = Number(match[1]);
  if (!Number.isFinite(remainingDays) || remainingDays < 0) {
    return null;
  }
  const deadline = new Date(Date.now() + remainingDays * 86400000);
  if (Number.isNaN(deadline.getTime())) {
    return null;
  }
  return deadline.toISOString();
}

function parseMincienciasStatus(text) {
  const blob = normalize(text);
  if (blob.includes("convocatoria abierta")) {
    return "abierta";
  }
  if (blob.includes("en evaluacion")) {
    return "evaluacion";
  }
  if (blob.includes("cerrada")) {
    return "cerrada";
  }
  return "desconocido";
}

function extractMincienciasPlanRows(planHtml) {
  const html = String(planHtml || "");
  const tableMatch = html.match(
    /<table[^>]*class="[^"]*tabla-convocatorias-final[^"]*"[^>]*>[\s\S]*?<\/table>/i
  );
  if (!tableMatch) {
    return [];
  }

  const tableHtml = tableMatch[0];
  const rows = [];
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch = rowRegex.exec(tableHtml);

  while (rowMatch) {
    const rowHtml = rowMatch[1];
    const cells = [];
    const cellRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let cellMatch = cellRegex.exec(rowHtml);
    while (cellMatch) {
      cells.push(stripHtml(cellMatch[1]).replace(/\s+/g, " ").trim());
      cellMatch = cellRegex.exec(rowHtml);
    }

    if (cells.length >= 5) {
      const linkMatch = rowHtml.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const url = toAbsoluteUrl(linkMatch?.[1] || "", MINCIENCIAS_ACTEI_PLAN_URL);
      const linkedTitle = stripHtml(linkMatch?.[2] || "").replace(/\s+/g, " ").trim();
      if (url) {
        rows.push({
          number: cells[0],
          title: linkedTitle || cells[1],
          description: cells[2],
          amountText: cells[3],
          openingDateText: cells[4],
          url,
        });
      }
    }

    rowMatch = rowRegex.exec(tableHtml);
  }

  return rows;
}

function extractSecopNoticeUid(opportunityUrl) {
  if (!opportunityUrl) {
    return "";
  }
  try {
    const parsed = new URL(opportunityUrl);
    return parsed.searchParams.get("noticeUID") || "";
  } catch (_error) {
    return "";
  }
}

function flattenXmlText(xmlBody) {
  return repairText(
    String(xmlBody || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function pickTedXmlUrl(links) {
  return links?.xml?.MUL || links?.xml?.ENG || links?.xml?.SPA || "";
}

function pickTedHtmlUrl(links, publicationNumber) {
  const byLanguage =
    links?.html?.ENG ||
    links?.html?.SPA ||
    links?.html?.FRA ||
    links?.htmlDirect?.ENG ||
    links?.htmlDirect?.SPA;

  if (byLanguage) {
    return byLanguage;
  }

  if (!publicationNumber) {
    return "";
  }

  return `https://ted.europa.eu/en/notice/-/detail/${publicationNumber}`;
}

function pickNoticeTitle(rawTitle, fallback) {
  if (!rawTitle) {
    return repairText(fallback);
  }

  if (typeof rawTitle === "string") {
    return repairText(rawTitle);
  }

  if (typeof rawTitle === "object") {
    const preferred = ["eng", "spa", "fra", "deu", "ita", "por"];
    for (const key of preferred) {
      if (rawTitle[key]) {
        return repairText(String(rawTitle[key]));
      }
    }

    const firstValue = Object.values(rawTitle).find(Boolean);
    if (firstValue) {
      return repairText(String(firstValue));
    }
  }

  return repairText(fallback);
}

function extractTedDeadlineIso(xmlBody) {
  const deadlinePattern =
    /<cac:TenderSubmissionDeadlinePeriod>[\s\S]*?<cbc:EndDate>([^<]+)<\/cbc:EndDate>/i;
  const match = String(xmlBody || "").match(deadlinePattern);
  if (!match || !match[1]) {
    return null;
  }
  return toIsoDateTime(match[1]);
}

function extractTedAmount(xmlBody, config) {
  const pattern =
    /<cbc:(?:Amount|EstimatedOverallContractAmount|MaximumAmount|TaxExclusiveAmount|ValueAmount)[^>]*currencyID="([A-Z]{3})"[^>]*>([^<]+)<\/cbc:(?:Amount|EstimatedOverallContractAmount|MaximumAmount|TaxExclusiveAmount|ValueAmount)>/gi;

  const amounts = [];
  let match = pattern.exec(String(xmlBody || ""));
  while (match) {
    const currency = String(match[1] || "").toUpperCase();
    const value = parseNumberLoose(match[2]);
    if (value && ["USD", "EUR"].includes(currency)) {
      amounts.push({ currency, value });
    }
    match = pattern.exec(String(xmlBody || ""));
  }

  if (!amounts.length) {
    return {
      detectedCurrency: "",
      detectedAmount: null,
      amountUsd: null,
    };
  }

  const inRange = amounts.filter(
    (item) => item.value >= config.minAmountUsd && item.value <= config.maxAmountUsd
  );
  const strongest = (inRange.length ? inRange : amounts).sort((a, b) => b.value - a.value)[0];

  return {
    detectedCurrency: strongest.currency,
    detectedAmount: strongest.value,
    amountUsd:
      strongest.currency === "EUR"
        ? strongest.value * (config.eurToUsdRate || 1.08)
        : strongest.value,
  };
}

async function fetchGrantsGovSearch(keyword, rows, config, logger) {
  try {
    const payload = JSON.stringify({
      keyword,
      rows,
      oppStatuses: "forecasted|posted",
      // 99 = sin restriccion de postulante; 25 = otros (suele incluir organizaciones extranjeras).
      eligibilities: "99|25",
      sortBy: "",
    });
    const response = await fetchTextWithRetry("https://api.grants.gov/v1/api/search2", {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
      body: payload,
    });
    const parsed = JSON.parse(response.body);
    return Array.isArray(parsed?.data?.oppHits) ? parsed.data.oppHits : [];
  } catch (error) {
    logger.warn("Busqueda Grants.gov fallida.", { keyword, error: error.message });
    return [];
  }
}

async function fetchGrantsGovDetail(opportunityId, config, logger) {
  try {
    const payload = JSON.stringify({ opportunityId: Number(opportunityId) });
    const response = await fetchTextWithRetry("https://api.grants.gov/v1/api/fetchOpportunity", {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
      body: payload,
    });
    const parsed = JSON.parse(response.body);
    return parsed?.data || null;
  } catch (error) {
    logger.debug("Detalle Grants.gov no disponible.", { opportunityId, error: error.message });
    return null;
  }
}

function isInternationalUsAgency(agencyCode) {
  const code = String(agencyCode || "").toUpperCase();
  if (code === "DOS" || code.startsWith("DOS-")) {
    return STATE_DEPARTMENT_COMPATIBLE_UNITS.includes(code.slice(4));
  }
  return INTERNATIONAL_US_AGENCY_PREFIXES.some((prefix) => code === prefix || code.startsWith(`${prefix}-`));
}

// Una convocatoria de EE. UU. se considera abierta a FUNDETER si la publica una agencia
// de cooperacion compatible y su texto de elegibilidad no excluye a los extranjeros.
function isGrantsGovOpenToForeign(agencyCode, eligibilityText) {
  const sentences = String(eligibilityText || "").split(/(?<=[.;])\s+/);
  const excludesForeign = sentences.some(
    (sentence) => FOREIGN_MENTION.test(sentence) && NEGATIVE_ELIGIBILITY.test(sentence)
  );
  return !excludesForeign && isInternationalUsAgency(agencyCode);
}

async function scanGrantsGovConnector(source, config, logger) {
  const keywords = Array.isArray(source.connectorKeywords) && source.connectorKeywords.length
    ? source.connectorKeywords
    : ["Colombia", "Latin America", "community development", "education"];
  const hitsById = new Map();

  for (const keyword of keywords.slice(0, 10)) {
    const hits = await fetchGrantsGovSearch(keyword, 25, config, logger);
    for (const hit of hits) {
      if (hit?.id && !hitsById.has(String(hit.id))) {
        hitsById.set(String(hit.id), hit);
      }
    }
    await sleep(180);
  }

  // Solo se consulta el detalle de las que cierran dentro de la ventana de analisis.
  const selectedHits = Array.from(hitsById.values())
    .filter((hit) => withinWindow(parseUsDateToIso(hit.closeDate), config.maxDaysAhead))
    .slice(0, 40);
  const opportunities = [];

  for (const hit of selectedHits) {
    const detail = await fetchGrantsGovDetail(hit.id, config, logger);
    const synopsis = detail?.synopsis || {};
    const deadlineIso = parseUsDateToIso(hit.closeDate);
    const title = repairText(hit.title || `Opportunity ${hit.id}`);
    const eligibilityText = repairText(stripHtml(String(synopsis.applicantEligibilityDesc || "")));
    const synopsisText = repairText(stripHtml(String(synopsis.synopsisDesc || "")));
    const agencyCode = String(hit.agencyCode || synopsis.agencyCode || "");
    const applicantTypeIds = Array.isArray(synopsis.applicantTypes)
      ? synopsis.applicantTypes.map((type) => String(type?.id || "")).filter(Boolean)
      : [];
    const detailsText = [title, synopsisText, synopsis.agencyName, synopsis.fundingDescLinkDesc]
      .filter(Boolean)
      .join(" ")
      .slice(0, 12000);
    const awardCeiling = toAmount(synopsis.awardCeiling);

    opportunities.push({
      id: hashString(`grantsgov|${hit.id}`),
      sourceId: source.id,
      sourceName: source.name,
      sourceTier: source.tier,
      region: source.region || "USA",
      kind: "grant",
      url: `https://www.grants.gov/search-results-detail/${hit.id}`,
      title,
      summary: summarizeText(synopsisText || title, 640),
      detailsText,
      eligibilityText,
      deadlineIso,
      amountUsd: awardCeiling || toAmount(synopsis.awardFloor) || null,
      detectedAmount: awardCeiling,
      detectedCurrency: "USD",
      publicationNumber: String(hit.number || detail?.opportunityNumber || hit.id),
      applicantTypeIds,
      openToForeignApplicants: isGrantsGovOpenToForeign(agencyCode, eligibilityText),
      refreshable: true,
      discoveredAt: new Date().toISOString(),
    });
    await sleep(120);
  }

  logger.info("Conector Grants.gov procesado.", {
    source: source.name,
    searchedHits: hitsById.size,
    detailed: selectedHits.length,
    opportunities: opportunities.length,
  });
  return opportunities;
}

function formatBogotaLocal(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(date)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.000`;
}

function parseBogotaLocalDateTime(value) {
  if (!value) {
    return null;
  }
  const raw = String(value).trim();
  const withZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(raw) ? raw : `${raw}${BOGOTA_UTC_OFFSET}`;
  const date = new Date(withZone);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function escapeSoql(value) {
  return String(value).replace(/'/g, "''");
}

function buildSecopWhereClause(config, now = new Date()) {
  const minDays = Number.isFinite(Number(config.minDaysToPrepare)) ? Number(config.minDaysToPrepare) : 3;
  const from = formatBogotaLocal(new Date(now.getTime() + minDays * 86400000));
  const to = formatBogotaLocal(new Date(now.getTime() + config.maxDaysAhead * 86400000));
  const minCop = Math.round(config.minAmountUsd * config.copToUsdRate);
  const maxCop = Math.round(config.maxAmountUsd * config.copToUsdRate);
  const categoryClause = SECOP_SERVICE_CATEGORY_PREFIXES.map(
    (prefix) => `codigo_principal_de_categoria like '${escapeSoql(prefix)}%'`
  ).join(" OR ");
  const textClause = SECOP_TEXT_HINTS.map(
    (hint) => `upper(descripci_n_del_procedimiento) like '%${escapeSoql(hint)}%'`
  ).join(" OR ");

  return [
    "estado_de_apertura_del_proceso='Abierto'",
    "estado_del_procedimiento='Publicado'",
    `fecha_de_recepcion_de >= '${from}'`,
    `fecha_de_recepcion_de <= '${to}'`,
    `precio_base >= ${minCop}`,
    `precio_base <= ${maxCop}`,
    `(${categoryClause} OR ${textClause})`,
  ].join(" AND ");
}

async function fetchSecopOpenDataRecords(limit, config, logger) {
  const select = [
    "entidad",
    "nombre_del_procedimiento",
    "descripci_n_del_procedimiento",
    "modalidad_de_contratacion",
    "tipo_de_contrato",
    "codigo_principal_de_categoria",
    "fecha_de_recepcion_de",
    "precio_base",
    "urlproceso",
    "departamento_entidad",
    "ciudad_entidad",
    "id_del_proceso",
  ].join(",");
  const requestUrl =
    `${SECOP_OPEN_DATA_URL}?` +
    `$select=${encodeURIComponent(select)}` +
    `&$where=${encodeURIComponent(buildSecopWhereClause(config))}` +
    `&$order=${encodeURIComponent("fecha_de_recepcion_de ASC")}` +
    `&$limit=${encodeURIComponent(String(limit))}`;

  try {
    const response = await fetchTextWithRetry(requestUrl, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
      headers: { Accept: "application/json" },
    });
    if (response.status >= 400) {
      logger.warn("SECOP Open Data respondio con error.", { status: response.status });
      return [];
    }
    const parsed = JSON.parse(response.body);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    logger.warn("Consulta SECOP Open Data fallida.", { error: error.message });
    return [];
  }
}

// Convierte textos en mayusculas sostenidas a oracion legible.
function toReadableTitle(value) {
  const text = repairText(String(value || "").replace(/\s+/g, " ").trim());
  const letters = text.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, "");
  const upper = letters.replace(/[^A-ZÁÉÍÓÚÑ]/g, "");
  if (letters.length >= 12 && upper.length / letters.length > 0.8) {
    const lower = text.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return text;
}

// El conjunto de datos de SECOP reemplaza las comas por punto y coma.
function cleanSecopText(value) {
  return repairText(String(value || "").trim()).replace(/\s*;\s*/g, ", ");
}

// Acorta en el ultimo espacio para no cortar palabras; el detalle completo queda en el enlace oficial.
function shortenTitle(value, maxChars = 130) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxChars) {
    return text;
  }
  const cut = text.slice(0, maxChars - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxChars * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:-]+$/, "")}…`;
}

function looksLikeReferenceCode(value) {
  const text = String(value || "").trim();
  return !text || !/\s/.test(text) || /^[\w./-]+$/.test(text);
}

async function scanSecopOpenDataConnector(source, config, logger) {
  const records = await fetchSecopOpenDataRecords(400, config, logger);
  const opportunities = [];

  for (const record of records) {
    const rawUrl = record?.urlproceso?.url || "";
    // Los procesos sin aviso publico redirigen al inicio de sesion de SECOP.
    if (!rawUrl || /\/Login\//i.test(rawUrl)) {
      continue;
    }
    const deadlineIso = parseBogotaLocalDateTime(record.fecha_de_recepcion_de);
    if (!withinWindow(deadlineIso, config.maxDaysAhead)) {
      continue;
    }
    const noticeUid = extractSecopNoticeUid(rawUrl);
    const description = cleanSecopText(record.descripci_n_del_procedimiento);
    const name = cleanSecopText(record.nombre_del_procedimiento);
    const entity = repairText(String(record.entidad || "").trim());
    const department = repairText(String(record.departamento_entidad || "").trim());
    const city = repairText(String(record.ciudad_entidad || "").trim());
    const baseTitle = looksLikeReferenceCode(name) || name.length < 25 ? description || name : name;
    const title = shortenTitle(toReadableTitle(baseTitle || entity));
    const priceCop = parseNumberLoose(record.precio_base);
    const hasPrice = Number.isFinite(priceCop) && priceCop > 0;

    opportunities.push({
      id: hashString(`secop-open-data|${noticeUid || rawUrl || title}`),
      sourceId: source.id,
      sourceName: source.name,
      sourceTier: source.tier,
      region: "COLOMBIA",
      geography: "COLOMBIA",
      kind: "procurement",
      url: rawUrl,
      title,
      summary: summarizeText(
        `${toReadableTitle(description || name)}. Entidad: ${entity || "No identificada"}. ` +
          `${city ? `${city}, ` : ""}${department || "Colombia"}. Modalidad: ${
            record.modalidad_de_contratacion || "No identificada"
          }.`,
        640
      ),
      detailsText: [
        description,
        name,
        entity,
        department,
        city,
        record.modalidad_de_contratacion,
        record.tipo_de_contrato,
      ]
        .filter(Boolean)
        .join(" "),
      deadlineIso,
      amountUsd: hasPrice ? priceCop / config.copToUsdRate : null,
      detectedAmount: hasPrice ? priceCop : null,
      detectedCurrency: hasPrice ? "COP" : "",
      publicationNumber: noticeUid || record.id_del_proceso || null,
      categoryCode: record.codigo_principal_de_categoria || "",
      refreshable: true,
      discoveredAt: new Date().toISOString(),
    });
  }

  logger.info("Conector SECOP Open Data procesado.", {
    source: source.name,
    fetchedRecords: records.length,
    opportunities: opportunities.length,
  });
  return opportunities;
}

async function fetchMincienciasActeiRows(config, logger) {
  try {
    const response = await fetchText(MINCIENCIAS_ACTEI_PLAN_URL, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
    });
    if (response.status >= 400) {
      logger.warn("Plan ACTeI de Minciencias respondio con error.", {
        status: response.status,
      });
      return [];
    }
    return extractMincienciasPlanRows(response.body);
  } catch (error) {
    logger.warn("No se pudo consultar el plan ACTeI de Minciencias.", {
      error: error.message,
    });
    return [];
  }
}

async function scanMincienciasActeiConnector(source, config, logger) {
  const planRows = await fetchMincienciasActeiRows(config, logger);
  const limitedRows = planRows.slice(0, Math.max(config.maxLinksPerSource * 3, 12));
  const opportunities = [];

  for (const row of limitedRows) {
    try {
      const response = await fetchText(row.url, {
        timeoutMs: config.timeoutMs,
        userAgent: config.userAgent,
      });
      if (response.status >= 400) {
        continue;
      }

      const detailsText = stripHtml(response.body).replace(/\s+/g, " ").trim().slice(0, 30000);
      const status = parseMincienciasStatus(detailsText);
      if (status !== "abierta") {
        continue;
      }

      const deadlineIso =
        parseDeadlineFromRemainingDays(detailsText) ||
        extractDeadline(detailsText) ||
        parseTextDateToIso(row.openingDateText);

      if (!withinWindow(deadlineIso, config.maxDaysAhead)) {
        continue;
      }

      const amountFromRowCop = parseWholeCurrencyAmount(row.amountText);
      const amountFromPage = extractAmount(detailsText, config.copToUsdRate, config.eurToUsdRate);
      const detectedAmount =
        Number.isFinite(amountFromRowCop) && amountFromRowCop > 0
          ? amountFromRowCop
          : amountFromPage.detectedAmount;
      const detectedCurrency =
        Number.isFinite(amountFromRowCop) && amountFromRowCop > 0
          ? "COP"
          : amountFromPage.detectedCurrency;
      const amountUsd =
        Number.isFinite(amountFromRowCop) && amountFromRowCop > 0
          ? amountFromRowCop / config.copToUsdRate
          : amountFromPage.amountUsd;

      const title = repairText(row.title || extractTitle(response.body) || "Convocatoria Minciencias");
      const summary = summarizeText(
        repairText(`${title}. Convocatoria ${row.number}. ${row.description || ""}`.trim()),
        640
      );

      opportunities.push({
        id: hashString(`minciencias-actei|${row.number}|${row.url}`),
        sourceId: source.id,
        sourceName: source.name,
        sourceTier: source.tier,
        region: "COLOMBIA",
        geography: "COLOMBIA",
        kind: "grant",
        refreshable: true,
        url: row.url,
        title,
        summary,
        detailsText,
        deadlineIso,
        amountUsd: Number.isFinite(amountUsd) ? amountUsd : null,
        detectedAmount: Number.isFinite(detectedAmount) ? detectedAmount : null,
        detectedCurrency: detectedCurrency || "",
        publicationNumber: row.number || null,
        discoveredAt: new Date().toISOString(),
      });

      if (opportunities.length >= config.maxLinksPerSource * 2) {
        break;
      }

      await sleep(180);
    } catch (error) {
      logger.debug("No se pudo inspeccionar convocatoria ACTeI.", {
        url: row.url,
        error: error.message,
      });
    }
  }

  logger.info("Conector Minciencias ACTeI procesado.", {
    source: source.name,
    planRows: planRows.length,
    opportunities: opportunities.length,
  });

  return opportunities;
}

async function fetchTedSearch(query, limit, config, logger) {
  try {
    const payload = JSON.stringify({
      query,
      page: 1,
      limit,
      fields: ["publication-number", "publication-date", "notice-title", "buyer-country", "links"],
    });

    const response = await fetchTextWithRetry(TED_API_URL, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
      body: payload,
    });

    if (response.status >= 400) {
      logger.warn("Busqueda TED API respondio con error.", {
        query,
        status: response.status,
      });
      return [];
    }

    const parsed = JSON.parse(response.body);
    return Array.isArray(parsed?.notices) ? parsed.notices : [];
  } catch (error) {
    logger.warn("Busqueda TED API fallida.", { query, error: error.message });
    return [];
  }
}

async function scanTedEuropeConnector(source, config, logger) {
  const queries = Array.isArray(source.connectorQueries) && source.connectorQueries.length
    ? source.connectorQueries
    : ["publication-date>=today(-30) AND notice-type=cn-standard"];

  const noticesByPublication = new Map();
  const searchLimit = Math.max(config.maxLinksPerSource * 8, 30);

  for (const query of queries.slice(0, 4)) {
    const notices = await fetchTedSearch(query, searchLimit, config, logger);
    for (const notice of notices) {
      const publicationNumber = String(notice?.["publication-number"] || "").trim();
      if (!publicationNumber) {
        continue;
      }
      if (!noticesByPublication.has(publicationNumber)) {
        noticesByPublication.set(publicationNumber, notice);
      }
    }
    await sleep(200);
  }

  const selectedNotices = Array.from(noticesByPublication.values()).slice(0, config.maxLinksPerSource * 12);
  const opportunities = [];

  for (const notice of selectedNotices) {
    const publicationNumber = String(notice?.["publication-number"] || "").trim();
    const xmlUrl = pickTedXmlUrl(notice?.links);
    if (!xmlUrl || !publicationNumber) {
      continue;
    }

    try {
      const response = await fetchText(xmlUrl, {
        timeoutMs: config.timeoutMs,
        userAgent: config.userAgent,
      });
      if (response.status >= 400) {
        continue;
      }

      const xmlBody = response.body;
      const deadlineIso = extractTedDeadlineIso(xmlBody);
      if (!withinWindow(deadlineIso, config.maxDaysAhead)) {
        continue;
      }

      const amount = extractTedAmount(xmlBody, config);
      const title = pickNoticeTitle(notice?.["notice-title"], `Notice ${publicationNumber}`);
      const buyerCountry = Array.isArray(notice?.["buyer-country"])
        ? notice["buyer-country"].join(", ")
        : String(notice?.["buyer-country"] || "");
      const publicationDateIso = toIsoDateTime(notice?.["publication-date"]);
      const htmlUrl = pickTedHtmlUrl(notice?.links, publicationNumber);

      const textPlain = flattenXmlText(xmlBody);
      const detailsText = `${title} ${textPlain}`.slice(0, 20000);
      const summary = summarizeText(
        repairText(
          `${title}. Publicacion TED ${publicationNumber}. Pais comprador: ${
            buyerCountry || "No identificado"
          }.`
        ),
        640
      );

      opportunities.push({
        id: hashString(`ted|${publicationNumber}`),
        sourceId: source.id,
        sourceName: source.name,
        sourceTier: source.tier,
        region: source.region || "EUROPA",
        geography: source.connectorGeography || "",
        kind: "procurement",
        refreshable: true,
        url: htmlUrl || xmlUrl,
        title,
        summary,
        detailsText,
        deadlineIso,
        amountUsd: amount.amountUsd,
        detectedAmount: amount.detectedAmount,
        detectedCurrency: amount.detectedCurrency,
        publicationNumber,
        publicationDateIso,
        discoveredAt: new Date().toISOString(),
      });

      if (opportunities.length >= config.maxLinksPerSource * 2) {
        break;
      }

      await sleep(110);
    } catch (error) {
      logger.debug("No se pudo inspeccionar notice TED.", {
        publicationNumber,
        error: error.message,
      });
    }
  }

  logger.info("Conector TED Europa procesado.", {
    source: source.name,
    searchedNotices: selectedNotices.length,
    opportunities: opportunities.length,
  });

  return opportunities;
}

async function discoverLinksFromSeed(seedUrl, config, logger) {
  try {
    const response = await fetchText(seedUrl, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
    });
    if (response.status >= 400) {
      logger.warn("Seed URL respondio con error.", { seedUrl, status: response.status });
      return [];
    }
    return extractLinks(response.body, seedUrl);
  } catch (error) {
    logger.warn("No se pudo leer seed URL.", { seedUrl, error: error.message });
    return [];
  }
}

async function discoverLinksFromSearch(query, config, logger) {
  try {
    const url = `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=es-es`;
    const response = await fetchText(url, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
    });
    if (response.status >= 400) {
      logger.warn("Busqueda web respondio con error.", { query, status: response.status });
      return [];
    }
    return extractDuckDuckGoLinks(response.body);
  } catch (error) {
    logger.warn("Busqueda web fallida.", { query, error: error.message });
    return [];
  }
}

function dedupeLinks(links) {
  const seen = new Set();
  const output = [];
  for (const link of links) {
    if (!link || !link.href || seen.has(link.href)) {
      continue;
    }
    seen.add(link.href);
    output.push(link);
  }
  return output;
}

async function inspectOpportunity(link, source, config, logger) {
  try {
    const response = await fetchText(link.href, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
    });
    if (response.status >= 400) {
      return null;
    }

    const title = repairText(extractTitle(response.body) || link.text || "Oportunidad sin titulo");
    const plain = stripHtml(response.body).replace(/\s+/g, " ").trim();
    if (!pageLooksRelevant(title, plain)) {
      return null;
    }

    const summary = summarizeText(plain, 640);
    const detailsText = plain.slice(0, 20000);
    const deadlineIso = extractDeadline(detailsText);
    if (!withinWindow(deadlineIso, config.maxDaysAhead)) {
      return null;
    }

    const amount = extractAmount(detailsText, config.copToUsdRate, config.eurToUsdRate);

    return {
      id: hashString(`${source.id}|${link.href}|${title}`),
      sourceId: source.id,
      sourceName: source.name,
      sourceTier: source.tier,
      region: source.region,
      url: link.href,
      title,
      summary,
      detailsText,
      deadlineIso,
      amountUsd: amount.amountUsd,
      detectedAmount: amount.detectedAmount,
      detectedCurrency: amount.detectedCurrency,
      discoveredAt: new Date().toISOString(),
    };
  } catch (error) {
    logger.debug("No se pudo inspeccionar posible oportunidad.", {
      url: link.href,
      error: error.message,
    });
    return null;
  }
}

async function scanSource(source, state, config, logger) {
  logger.info(`Escaneando fuente: ${source.name}`);

  if (source.connector === "secopOpenData") {
    return scanSecopOpenDataConnector(source, config, logger);
  }

  if (source.connector === "grantsGovSearch2") {
    return scanGrantsGovConnector(source, config, logger);
  }

  if (source.connector === "mincienciasActeiPlan") {
    return scanMincienciasActeiConnector(source, config, logger);
  }

  if (source.connector === "tedEuSearch") {
    return scanTedEuropeConnector(source, config, logger);
  }

  if (source.connector === "euFundingTenders") {
    return scanEuFundingTendersConnector(source, config, logger);
  }

  if (source.connector === "worldBankProcurement") {
    return scanWorldBankConnector(source, config, logger);
  }

  const discovered = [];

  for (const seedUrl of source.seedUrls || []) {
    const links = await discoverLinksFromSeed(seedUrl, config, logger);
    discovered.push(...links);
    await sleep(220);
  }

  for (const query of buildSearchQueries(source, config)) {
    const links = await discoverLinksFromSearch(query, config, logger);
    discovered.push(...links);
    await sleep(250);
  }

  const uniqueLinks = dedupeLinks(discovered);
  const ranked = uniqueLinks
    .map((link) => ({ ...link, score: scoreLink(link) }))
    .filter((link) => link.score > 0)
    .sort((a, b) => b.score - a.score);

  const filteredForOpportunity = ranked.filter((link) => linkLooksRelevant(link.href, link.text));
  const candidatePool = filteredForOpportunity.length ? filteredForOpportunity : ranked;
  const limitedLinks = candidatePool.slice(0, config.maxLinksPerSource);

  logger.info("Links candidatos seleccionados.", {
    source: source.name,
    discovered: discovered.length,
    unique: uniqueLinks.length,
    selected: limitedLinks.length,
  });
  const opportunities = [];

  for (const link of limitedLinks) {
    const fingerprint = hashString(link.href);
    if (hasSeen(state, fingerprint)) {
      continue;
    }
    const opportunity = await inspectOpportunity(link, source, config, logger);
    if (!opportunity) {
      markSeen(state, fingerprint, {
        sourceId: source.id,
        url: link.href,
        viable: false,
      });
      continue;
    }
    opportunities.push(opportunity);
    await sleep(350);
  }

  return opportunities;
}

function buildSourceList(config) {
  const requested = Array.isArray(config.sourceIds) && config.sourceIds.length
    ? SOURCE_CATALOG.filter((source) => config.sourceIds.includes(source.id))
    : SOURCE_CATALOG.slice();
  const merged = new Map(requested.map((source) => [source.id, source]));
  if (config.alwaysIncludeColombia) {
    for (const source of SOURCE_CATALOG.filter((item) => item.tier === "nacional")) {
      merged.set(source.id, source);
    }
  }

  // Primero las fuentes con API (mas confiables), luego las nacionales y al final
  // las paginas internacionales que dependen de rastreo.
  const priority = (source) => (source.connector ? 0 : source.tier === "nacional" ? 1 : 2);
  return Array.from(merged.values())
    .map((source, index) => ({ source, index }))
    .sort((a, b) => priority(a.source) - priority(b.source) || a.index - b.index)
    .map((item) => item.source)
    .slice(0, config.maxSourcesPerCycle);
}

function dedupeOpportunities(opportunities) {
  const byId = new Map();
  for (const opportunity of opportunities) {
    if (!opportunity?.id || !opportunity.url) {
      continue;
    }
    byId.set(opportunity.id, opportunity);
  }
  return Array.from(byId.values());
}

// El catalogo guarda lo que no se puede volver a consultar facilmente: de las fuentes
// con API (reconsultadas en cada ciclo) solo las viables, como respaldo si la fuente
// falla; de las fuentes de rastreo, las pertinentes (tema, territorio y postulante).
function selectForCatalog(evaluated) {
  return evaluated
    .filter((item) => {
      if (item.opportunity.refreshable) {
        return item.viable;
      }
      const { filters } = item.evaluation;
      return filters.territorialOrSocialFocus && filters.geographyCompatible && filters.esalEligible;
    })
    .map((item) => item.opportunity);
}

function wasNotified(state, fingerprint) {
  const entry = state.seen[fingerprint];
  return Boolean(entry && entry.viable);
}

function describeCandidate(candidate) {
  return {
    title: candidate.opportunity.title,
    source: candidate.opportunity.sourceName,
    region: inferOpportunityRegion(candidate.opportunity),
    deadline: candidate.opportunity.deadlineIso,
    total: candidate.evaluation.matrix.total,
    recommendation: candidate.evaluation.matrix.recommendation,
    criteria: candidate.evaluation.matrix.criteria,
    themes: candidate.evaluation.matrix.themes,
    failedFilters: Object.entries(candidate.evaluation.filters)
      .filter(([key, value]) => value === false && key !== "amountKnown")
      .map(([key]) => key),
    url: candidate.opportunity.url,
  };
}

async function notifyViableCandidates(viableCandidates, state, config, logger) {
  let sent = 0;
  for (const candidate of viableCandidates) {
    const { opportunity, evaluation } = candidate;
    const fingerprint = hashString(opportunity.url);
    if (wasNotified(state, fingerprint)) {
      continue;
    }
    const pkg = writeOpportunityPackage(config.outputDir, opportunity, evaluation);
    const seenEntry = {
      sourceId: opportunity.sourceId,
      url: opportunity.url,
      viable: true,
      packageDir: pkg.packageDir,
    };
    try {
      const result = await sendOpportunityEmail(config, logger, opportunity, evaluation, pkg.emailAttachments);
      if (result.sent) {
        sent += 1;
      }
      markSeen(state, fingerprint, { ...seenEntry, emailMode: result.mode });
    } catch (error) {
      logger.error("No se pudo enviar correo de oportunidad.", { title: opportunity.title, error: error.message });
      markSeen(state, fingerprint, { ...seenEntry, emailError: error.message });
    }
  }
  return sent;
}

async function runAgentCycle(config, logger, options = {}) {
  const startedAt = new Date().toISOString();
  const dryRun = Boolean(options.dryRun);
  if (!config.enabled) {
    logger.warn("UCI agent desactivado por configuracion.");
    return { scanned: 0, viable: 0, sent: 0, startedAt, endedAt: new Date().toISOString() };
  }

  const state = loadState(config.stateFile);
  const sourceList = buildSourceList(config);
  logger.info("Fuentes activas para este ciclo.", {
    agentVersion: AGENT_VERSION,
    total: sourceList.length,
    dryRun,
    sourceIds: sourceList.map((source) => source.id),
  });

  const scanned = [];
  const sourceReport = [];
  for (const source of sourceList) {
    const sourceStartedAt = Date.now();
    try {
      const opportunities = await scanSource(source, state, config, logger);
      scanned.push(...opportunities);
      sourceReport.push({ id: source.id, ok: true, candidates: opportunities.length, ms: Date.now() - sourceStartedAt });
    } catch (error) {
      logger.warn("Fallo el escaneo de fuente.", { source: source.name, error: error.message });
      sourceReport.push({ id: source.id, ok: false, candidates: 0, error: error.message, ms: Date.now() - sourceStartedAt });
    }
  }

  const now = new Date();
  const freshCandidates = dedupeOpportunities(scanned);
  const freshIds = new Set(freshCandidates.map((opportunity) => opportunity.id));
  const fromCatalog = listCatalogOpportunities(state).filter((opportunity) => !freshIds.has(opportunity.id));
  const pool = dedupeOpportunities([...freshCandidates, ...fromCatalog]);
  const evaluated = pool.map((opportunity) => ({ opportunity, ...wrapEvaluation(opportunity, config, now) }));

  mergeIntoCatalog(state, selectForCatalog(evaluated).filter((opportunity) => freshIds.has(opportunity.id)), now);
  // Las fuentes con API se reconsultan en cada ciclo: si una ya no es viable, sale del catalogo.
  removeFromCatalog(
    state,
    evaluated.filter((item) => item.opportunity.refreshable && !item.viable).map((item) => item.opportunity.id)
  );
  pruneCatalog(state, now);

  const viableCandidates = rankCandidates(evaluated.filter((item) => item.viable));
  for (const item of evaluated) {
    if (item.viable || !freshIds.has(item.opportunity.id) || item.opportunity.refreshable) {
      continue;
    }
    const fingerprint = hashString(item.opportunity.url);
    if (!state.seen[fingerprint]) {
      markSeen(state, fingerprint, {
        sourceId: item.opportunity.sourceId,
        url: item.opportunity.url,
        viable: false,
        reason: item.evaluation.matrix.recommendation,
      });
    }
  }

  const sentCount = dryRun ? 0 : await notifyViableCandidates(viableCandidates, state, config, logger);

  const previousSnapshot = readJsonFile(config.publicOpportunityFile);
  const previousHistory = readJsonFile(config.publicOpportunityHistoryFile);
  const snapshot = buildPublicSnapshot(viableCandidates, {
    now,
    previousSnapshot,
    previousHistory,
    // Reiniciar el historico implica recalcular el listado del dia sin memoria previa.
    forceRefresh: Boolean(options.forceRefresh || options.resetHistory),
    ignorePublicationMemory: Boolean(options.resetHistory),
  });
  const history = buildPublicHistory(snapshot, {
    now,
    previousHistory,
    reset: Boolean(options.resetHistory),
  });

  const snapshotFile = dryRun && options.outputDir
    ? path.join(options.outputDir, "uci-opportunity.json")
    : config.publicOpportunityFile;
  const historyFile = dryRun && options.outputDir
    ? path.join(options.outputDir, "uci-opportunity-history.json")
    : config.publicOpportunityHistoryFile;
  if (!dryRun || options.outputDir) {
    writePublicOpportunitySnapshot(snapshotFile, snapshot);
    writePublicOpportunityHistory(historyFile, history);
  }

  const scanSummary = {
    startedAt,
    endedAt: new Date().toISOString(),
    agentVersion: AGENT_VERSION,
    scannedCandidates: freshCandidates.length,
    catalogCandidates: fromCatalog.length,
    evaluatedCandidates: evaluated.length,
    viableCandidates: viableCandidates.length,
    publishedOpportunities: snapshot.opportunities.length,
    sentNotifications: sentCount,
    transport: dryRun ? "dry-run" : config.transport,
    sources: sourceReport,
  };

  if (!dryRun) {
    state.scans.push(scanSummary);
    saveState(config.stateFile, state);
  }

  if (options.outputDir) {
    fs.mkdirSync(options.outputDir, { recursive: true });
    fs.writeFileSync(
      path.join(options.outputDir, "uci-cycle-report.json"),
      JSON.stringify(
        {
          ...scanSummary,
          published: snapshot.opportunities,
          viable: viableCandidates.map(describeCandidate),
          topRejected: rankCandidates(evaluated.filter((item) => !item.viable))
            .slice(0, 40)
            .map(describeCandidate),
        },
        null,
        2
      ),
      "utf-8"
    );
  }

  logger.info("Ciclo finalizado.", {
    scannedCandidates: freshCandidates.length,
    catalogCandidates: fromCatalog.length,
    viableCandidates: viableCandidates.length,
    publishedOpportunities: snapshot.opportunities.length,
    sentNotifications: sentCount,
  });

  return {
    scanned: freshCandidates.length,
    evaluated: evaluated.length,
    viable: viableCandidates.length,
    published: snapshot.opportunities.length,
    sent: sentCount,
    startedAt,
    endedAt: new Date().toISOString(),
  };
}

function wrapEvaluation(opportunity, config, now) {
  const { filters, matrix, viable } = evaluateOpportunity(opportunity, config, now);
  return { evaluation: { filters, matrix }, viable };
}

module.exports = {
  AGENT_VERSION,
  runAgentCycle,
  normalize,
  withinWindow,
  pageLooksRelevant,
  buildSearchQueries,
  dedupeLinks,
  buildSourceList,
  selectForCatalog,
  buildSecopWhereClause,
  cleanSecopText,
  shortenTitle,
  isGrantsGovOpenToForeign,
  parseBogotaLocalDateTime,
  toReadableTitle,
  inferOpportunityRegion,
};

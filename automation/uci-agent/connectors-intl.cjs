// Conectores internacionales con API publica, agregados en UCI v2:
// - Portal de Financiacion y Licitaciones de la Comision Europea (API de busqueda SEDIA).
// - Avisos de adquisiciones del Banco Mundial para proyectos en Colombia.

const { fetchTextWithRetry, sleep } = require("./http.cjs");
const { stripHtml, summarizeText, hashString } = require("./parsers.cjs");
const { repairText } = require("./text.cjs");

const SEDIA_SEARCH_URL = "https://api.tech.ec.europa.eu/search-api/prod/rest/search";
// Estados del portal: 31094501 = proxima apertura, 31094502 = abierta.
const SEDIA_OPEN_STATUSES = ["31094501", "31094502"];
// Tipos: 1 = topico de convocatoria, 2 = convocatoria/licitacion de accion exterior, 8 = financiacion en cascada.
const SEDIA_TYPES = ["1", "2", "8"];
const SEDIA_TOPIC_URL =
  "https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/";
// Sufijos de pais aceptados en identificadores EuropeAid (Colombia, America Latina o multipais).
const EUROPEAID_COMPATIBLE_SUFFIXES = ["CO", "LA", "LAC", "ALA", "MULTI", "WW", "ALL"];
const PARTNER_TOPIC_HINTS = ["CBHE", "CB-VET", "CB-YOUTH", "-CB-", "LS-", "PARTNERSHIP"];

const WORLD_BANK_NOTICES_URL = "https://search.worldbank.org/api/v2/procnotices";
const WORLD_BANK_NOTICE_TYPES = [
  "Request for Expression of Interest",
  "Invitation for Bids",
  "Request for Proposals",
  "General Procurement Notice",
];

function buildMultipartBody(fields) {
  const boundary = `----fundeterUci${Date.now().toString(16)}`;
  const parts = fields.map(
    ({ name, value }) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n` +
      `Content-Type: application/json\r\n\r\n${value}\r\n`
  );
  return {
    body: `${parts.join("")}--${boundary}--\r\n`,
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function firstValue(value) {
  if (Array.isArray(value)) {
    return value.length ? value[0] : null;
  }
  return value === undefined ? null : value;
}

function pickNextDeadline(values, now = new Date()) {
  const list = (Array.isArray(values) ? values : [values])
    .map((value) => new Date(String(value || "")))
    .filter((date) => !Number.isNaN(date.getTime()) && date.getTime() > now.getTime())
    .sort((a, b) => a.getTime() - b.getTime());
  return list.length ? list[0].toISOString() : null;
}

function parseEuropeAidIdentifier(identifier) {
  const match = /^EuropeAid\/\d+\/[A-Z]+\/([A-Z]+)\/([A-Z]+)$/i.exec(String(identifier || "").trim());
  if (!match) {
    return null;
  }
  return { contractType: match[1].toUpperCase(), countrySuffix: match[2].toUpperCase() };
}

async function fetchSediaResults(text, config, logger) {
  const { body, contentType } = buildMultipartBody([
    {
      name: "query",
      value: JSON.stringify({
        bool: {
          must: [
            { terms: { type: SEDIA_TYPES } },
            { terms: { status: SEDIA_OPEN_STATUSES } },
          ],
        },
      }),
    },
    { name: "languages", value: JSON.stringify(["en"]) },
  ]);
  const url = `${SEDIA_SEARCH_URL}?apiKey=SEDIA&text=${encodeURIComponent(text)}&pageSize=50&pageNumber=1`;
  try {
    const response = await fetchTextWithRetry(url, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
      method: "POST",
      headers: {
        "Content-Type": contentType,
        Accept: "application/json",
        "Content-Length": Buffer.byteLength(body),
      },
      body,
    });
    if (response.status >= 400) {
      logger.warn("Portal de Financiacion UE respondio con error.", { text, status: response.status });
      return [];
    }
    const parsed = JSON.parse(response.body);
    return Array.isArray(parsed?.results) ? parsed.results : [];
  } catch (error) {
    logger.warn("Consulta al Portal de Financiacion UE fallida.", { text, error: error.message });
    return [];
  }
}

function mapSediaResult(result, source, now = new Date()) {
  const metadata = result?.metadata || {};
  const identifier = String(firstValue(metadata.identifier) || "").trim();
  if (!identifier) {
    return null;
  }
  const deadlineIso = pickNextDeadline(metadata.deadlineDate || [], now);
  if (!deadlineIso) {
    return null;
  }

  const europeAid = parseEuropeAidIdentifier(identifier);
  const title = repairText(
    String(firstValue(metadata.title) || result.summary || firstValue(metadata.callTitle) || identifier)
  );
  const callTitle = repairText(String(firstValue(metadata.callTitle) || ""));
  const description = stripHtml(String(firstValue(metadata.description) || "")).replace(/\s+/g, " ").trim();
  const type = String(firstValue(metadata.type) || "");
  const isTopic = type === "1" || type === "8";
  const url = isTopic ? `${SEDIA_TOPIC_URL}${encodeURIComponent(identifier)}` : String(result.url || "");

  let geography = "";
  let openToForeignApplicants;
  if (europeAid) {
    if (europeAid.countrySuffix === "CO") {
      geography = "COLOMBIA";
    }
    openToForeignApplicants = EUROPEAID_COMPATIBLE_SUFFIXES.includes(europeAid.countrySuffix);
  }

  const upperIdentifier = identifier.toUpperCase();
  const partnerRequired = PARTNER_TOPIC_HINTS.some((hint) => upperIdentifier.includes(hint));
  const kind = europeAid && europeAid.contractType !== "ACT" ? "procurement" : "grant";
  const detailsText = [title, callTitle, identifier, description].filter(Boolean).join(" ").slice(0, 8000);

  return {
    id: hashString(`eu-ft|${identifier}`),
    sourceId: source.id,
    sourceName: source.name,
    sourceTier: source.tier,
    region: source.region || "EUROPA",
    geography,
    kind,
    url: url || `${SEDIA_TOPIC_URL}${encodeURIComponent(identifier)}`,
    title,
    summary: summarizeText(`${title}. ${callTitle || ""} Referencia ${identifier}.`.trim(), 640),
    detailsText,
    deadlineIso,
    amountUsd: null,
    detectedAmount: null,
    detectedCurrency: "",
    publicationNumber: identifier,
    openToForeignApplicants,
    partnerRequired,
    refreshable: true,
    discoveredAt: now.toISOString(),
  };
}

async function scanEuFundingTendersConnector(source, config, logger) {
  const queries = Array.isArray(source.connectorQueries) && source.connectorQueries.length
    ? source.connectorQueries
    : ['"Latin America"', '"Colombia"'];
  const byId = new Map();
  let fetched = 0;

  for (const query of queries.slice(0, 8)) {
    const results = await fetchSediaResults(query, config, logger);
    fetched += results.length;
    for (const result of results) {
      const opportunity = mapSediaResult(result, source);
      if (opportunity && !byId.has(opportunity.id)) {
        byId.set(opportunity.id, opportunity);
      }
    }
    await sleep(250);
  }

  const opportunities = Array.from(byId.values());
  logger.info("Conector Portal de Financiacion UE procesado.", {
    source: source.name,
    fetchedResults: fetched,
    opportunities: opportunities.length,
  });
  return opportunities;
}

function parseWorldBankDate(value) {
  if (!value) {
    return null;
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapWorldBankNotice(notice, source, now = new Date()) {
  if (!notice?.id || !WORLD_BANK_NOTICE_TYPES.includes(String(notice.notice_type || ""))) {
    return null;
  }
  const deadlineIso = parseWorldBankDate(notice.submission_deadline_date);
  if (!deadlineIso || new Date(deadlineIso).getTime() <= now.getTime()) {
    return null;
  }
  const description = repairText(String(notice.bid_description || "").trim());
  const projectName = repairText(String(notice.project_name || "").trim());
  const title = summarizeText(description || projectName || `Aviso ${notice.id}`, 130);
  return {
    id: hashString(`worldbank|${notice.id}`),
    sourceId: source.id,
    sourceName: source.name,
    sourceTier: source.tier,
    region: source.region || "INTERNACIONAL",
    geography: /colombia/i.test(String(notice.project_ctry_name || "")) ? "COLOMBIA" : "",
    kind: "procurement",
    url: `https://projects.worldbank.org/en/projects-operations/procurement-detail/${encodeURIComponent(notice.id)}`,
    title,
    summary: summarizeText(
      `${title}. Proyecto: ${projectName || "No identificado"} (${notice.project_id || "s.d."}). Tipo: ${notice.notice_type}.`,
      640
    ),
    detailsText: [description, projectName, notice.notice_type, notice.procurement_method_name]
      .filter(Boolean)
      .join(" "),
    deadlineIso,
    amountUsd: null,
    detectedAmount: null,
    detectedCurrency: "",
    publicationNumber: String(notice.bid_reference_no || notice.id),
    refreshable: true,
    discoveredAt: now.toISOString(),
  };
}

async function scanWorldBankConnector(source, config, logger) {
  const country = source.connectorCountry || "Colombia";
  const url =
    `${WORLD_BANK_NOTICES_URL}?format=json&rows=100&os=0` +
    `&project_ctry_name_exact=${encodeURIComponent(country)}&srt=noticedate&order=desc`;
  let notices = [];
  try {
    const response = await fetchTextWithRetry(url, {
      timeoutMs: config.timeoutMs,
      userAgent: config.userAgent,
      headers: { Accept: "application/json" },
    });
    if (response.status >= 400) {
      logger.warn("API de adquisiciones del Banco Mundial respondio con error.", { status: response.status });
    } else {
      const parsed = JSON.parse(response.body);
      notices = Array.isArray(parsed?.procnotices) ? parsed.procnotices : [];
    }
  } catch (error) {
    logger.warn("Consulta al Banco Mundial fallida.", { error: error.message });
  }

  const opportunities = notices.map((notice) => mapWorldBankNotice(notice, source)).filter(Boolean);
  logger.info("Conector Banco Mundial procesado.", {
    source: source.name,
    fetchedNotices: notices.length,
    opportunities: opportunities.length,
  });
  return opportunities;
}

module.exports = {
  buildMultipartBody,
  parseEuropeAidIdentifier,
  mapSediaResult,
  mapWorldBankNotice,
  scanEuFundingTendersConnector,
  scanWorldBankConnector,
};

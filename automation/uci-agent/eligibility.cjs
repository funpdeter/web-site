// Evaluacion de elegibilidad UCI v2.
//
// Conserva la matriz de cinco criterios de FUNDETER (puntaje 1 a 5 cada uno; total
// >= 20 "Aplicar inmediatamente", >= 15 "Aplicar con alianza") pero los calcula con
// el perfil institucional de profile.cjs, y agrega filtros duros de fecha, territorio
// y tipo de postulante.

const {
  SERVICE_PATTERNS,
  GOODS_OR_WORKS_PATTERNS,
  APPLICANT_RESTRICTION_PATTERNS,
  PARTNER_REQUIRED_PATTERNS,
  HIGH_COMPLEXITY_PATTERNS,
  SUPERVISION_PATTERNS,
  LONG_EXPERIENCE_PATTERNS,
  COMPATIBLE_GEOGRAPHY_PATTERNS,
  FOREIGN_TERRITORY_PATTERNS,
  normalizeText,
  findMatches,
  containsAnyKeyword,
  detectThemes,
} = require("./profile.cjs");

const RECOMMENDATION_IMMEDIATE = "Aplicar inmediatamente";
const RECOMMENDATION_PARTNER = "Aplicar con alianza";
const RECOMMENDATION_SKIP = "No aplicar";

const MIN_VIABLE_TOTAL = 15;
const IMMEDIATE_TOTAL = 20;
const MIN_ALIGNMENT_SCORE = 3;
const MIN_COHERENCE_SCORE = 3;

const LATAM_PATTERNS = [
  "colombia",
  "colombian*",
  "latin america*",
  "latinoamerica*",
  "america latina",
  "south america",
  "western hemisphere",
];

const OPEN_TO_FOREIGN_PATTERNS = [
  "foreign organization*",
  "foreign organisation*",
  "foreign entities",
  "non-u.s.",
  "non-us organization*",
  "public international organization*",
  "international organization*",
  "non-governmental organization*",
  "ngos",
];

const SERVICE_CATEGORY_PREFIXES = ["V1.70", "V1.77", "V1.80", "V1.81", "V1.82", "V1.86", "V1.93"];
const GOODS_CATEGORY_PATTERN = /^V1\.[1-6]\d/;
const CONSTRUCTION_CATEGORY_PREFIX = "V1.72";

function clampScore(value) {
  return Math.max(1, Math.min(5, Math.round(value)));
}

function getDaysUntil(deadlineIso, now = new Date()) {
  if (!deadlineIso) {
    return null;
  }
  const deadline = new Date(deadlineIso);
  if (Number.isNaN(deadline.getTime())) {
    return null;
  }
  return (deadline.getTime() - now.getTime()) / 86400000;
}

function resolveAmountUsd(opportunity, config) {
  const amountUsd = Number(opportunity.amountUsd);
  if (opportunity.amountUsd !== null && opportunity.amountUsd !== undefined && Number.isFinite(amountUsd) && amountUsd > 0) {
    return amountUsd;
  }
  const detectedAmount = Number(opportunity.detectedAmount);
  if (!Number.isFinite(detectedAmount) || detectedAmount <= 0) {
    return null;
  }
  const currency = String(opportunity.detectedCurrency || "").toUpperCase();
  if (currency === "USD") {
    return detectedAmount;
  }
  if (currency === "EUR") {
    return detectedAmount * (Number(config.eurToUsdRate) || 1);
  }
  if (currency === "COP") {
    return detectedAmount / (Number(config.copToUsdRate) || 4000);
  }
  return null;
}

function buildTexts(opportunity) {
  const bodyRaw = [opportunity.summary, opportunity.detailsText, opportunity.eligibilityText]
    .filter(Boolean)
    .join(" ");
  const title = normalizeText(opportunity.title);
  const body = normalizeText(bodyRaw);
  return { title, body, all: `${title} ${body}`, bodyRaw };
}

function isColombianScope(opportunity) {
  return (
    String(opportunity.sourceTier || "").toLowerCase() === "nacional" ||
    String(opportunity.geography || "").toUpperCase() === "COLOMBIA"
  );
}

function evaluateGeography(opportunity, texts) {
  if (isColombianScope(opportunity)) {
    return true;
  }
  // El conector ya establecio que no admite postulantes extranjeros o que es de otro pais.
  if (opportunity.openToForeignApplicants === false) {
    return false;
  }
  if (containsAnyKeyword(texts.all, LATAM_PATTERNS)) {
    return true;
  }
  if (containsAnyKeyword(texts.title, FOREIGN_TERRITORY_PATTERNS)) {
    return false;
  }
  if (opportunity.openToForeignApplicants === true) {
    return true;
  }
  return containsAnyKeyword(texts.all, COMPATIBLE_GEOGRAPHY_PATTERNS);
}

function evaluateApplicantEligibility(opportunity, texts) {
  const restrictions = findMatches(texts.all, APPLICANT_RESTRICTION_PATTERNS);
  if (restrictions.length) {
    return { eligible: false, restrictions };
  }
  const applicantTypeIds = Array.isArray(opportunity.applicantTypeIds)
    ? opportunity.applicantTypeIds.map(String)
    : [];
  if (applicantTypeIds.length) {
    // Grants.gov: 99 = sin restriccion; 25 = otros, que exige aclaracion textual.
    const unrestricted = applicantTypeIds.includes("99");
    const othersWithForeign =
      applicantTypeIds.includes("25") && containsAnyKeyword(texts.all, OPEN_TO_FOREIGN_PATTERNS);
    if (!unrestricted && !othersWithForeign) {
      return { eligible: false, restrictions: ["applicant-types"] };
    }
  }
  return { eligible: true, restrictions: [] };
}

function evaluateFilters(opportunity, config, now = new Date()) {
  const texts = buildTexts(opportunity);
  const themes = detectThemes(opportunity.title, texts.bodyRaw);
  const applicant = evaluateApplicantEligibility(opportunity, texts);
  const amountUsd = resolveAmountUsd(opportunity, config);
  const amountKnown = amountUsd !== null;
  const amountEligible =
    !amountKnown || (amountUsd >= config.minAmountUsd && amountUsd <= config.maxAmountUsd);
  const daysToDeadline = getDaysUntil(opportunity.deadlineIso, now);
  const minDays = Number.isFinite(Number(config.minDaysToPrepare)) ? Number(config.minDaysToPrepare) : 3;
  const deadlineCompatible =
    daysToDeadline !== null && daysToDeadline >= minDays && daysToDeadline <= config.maxDaysAhead;

  return {
    esalEligible: applicant.eligible,
    amountEligible,
    amountKnown,
    deadlineCompatible,
    daysToDeadline: daysToDeadline === null ? null : Math.floor(daysToDeadline),
    experienceRequiredCompatible: !containsAnyKeyword(texts.all, LONG_EXPERIENCE_PATTERNS),
    territorialOrSocialFocus: themes.length > 0,
    geographyCompatible: evaluateGeography(opportunity, texts),
    noInternationalPresenceMandatory:
      !texts.all.includes("must have international presence") &&
      !texts.all.includes("presencia internacional obligatoria") &&
      !texts.all.includes("headquartered outside"),
    restrictions: applicant.restrictions,
  };
}

function scoreAlignment(themes) {
  const titleLines = themes.filter((theme) => theme.inTitle).length;
  const bodyOnlyLines = themes.filter((theme) => !theme.inTitle).length;
  return clampScore(1 + Math.min(titleLines, 2) * 1.5 + Math.min(bodyOnlyLines, 3) * 0.5);
}

function scoreCoherence(opportunity, texts) {
  const serviceMatches = findMatches(texts.all, SERVICE_PATTERNS).length;
  let score = 3;
  if (serviceMatches >= 1) {
    score += 1;
  }
  if (serviceMatches >= 3) {
    score += 1;
  }
  if (opportunity.kind === "grant") {
    score += 1;
  }
  const category = String(opportunity.categoryCode || "").toUpperCase();
  if (SERVICE_CATEGORY_PREFIXES.some((prefix) => category.startsWith(prefix))) {
    score += 1;
  }
  if (GOODS_CATEGORY_PATTERN.test(category)) {
    score -= 2;
  }
  if (category.startsWith(CONSTRUCTION_CATEGORY_PREFIX) && !texts.title.includes("educativ")) {
    score -= 2;
  }
  // "construccion de paz" es intervencion social, no obra.
  const titleWithoutPeace = texts.title.replace(/construccion de (la )?paz/g, "paz");
  if (containsAnyKeyword(titleWithoutPeace, GOODS_OR_WORKS_PATTERNS)) {
    score = Math.min(score, 2);
  } else if (containsAnyKeyword(texts.title, SUPERVISION_PATTERNS)) {
    score = Math.min(score, 3);
  }
  return clampScore(score);
}

function scoreExperience(themes, texts) {
  const coreThemes = themes.filter((theme) => theme.core);
  const coreInTitle = coreThemes.some((theme) => theme.inTitle);
  let score = 1 + Math.min(coreThemes.length, 3) + (coreInTitle ? 1 : 0);
  if (containsAnyKeyword(texts.all, LONG_EXPERIENCE_PATTERNS)) {
    score -= 2;
  }
  return clampScore(score);
}

function scoreCompetition(opportunity, texts, amountUsd) {
  let score = 2;
  if (isColombianScope(opportunity)) {
    score = 4;
  } else if (containsAnyKeyword(texts.all, LATAM_PATTERNS)) {
    score = 3;
  }
  if (amountUsd !== null && amountUsd < 50000) {
    score += 1;
  }
  if (amountUsd !== null && amountUsd > 1000000) {
    score -= 1;
  }
  if (containsAnyKeyword(texts.all, ["worldwide", "global call", "open to all countries"])) {
    score -= 1;
  }
  return clampScore(score);
}

function scoreComplexity(texts, amountUsd, partnerRequired) {
  let score = 4;
  if (partnerRequired) {
    score -= 1;
  }
  if (containsAnyKeyword(texts.title, SUPERVISION_PATTERNS)) {
    score -= 1;
  }
  score -= Math.min(2, findMatches(texts.all, HIGH_COMPLEXITY_PATTERNS).length);
  if (amountUsd !== null && amountUsd > 1000000) {
    score -= 1;
  }
  if (amountUsd !== null && amountUsd > 3000000) {
    score -= 1;
  }
  if (amountUsd !== null && amountUsd < 200000) {
    score += 1;
  }
  return clampScore(score);
}

function evaluateMatrix(opportunity, config = {}) {
  const texts = buildTexts(opportunity);
  const themes = detectThemes(opportunity.title, texts.bodyRaw);
  const amountUsd = resolveAmountUsd(opportunity, {
    eurToUsdRate: config.eurToUsdRate || 1.08,
    copToUsdRate: config.copToUsdRate || 4000,
  });
  const partnerRequired =
    opportunity.partnerRequired === true || containsAnyKeyword(texts.all, PARTNER_REQUIRED_PATTERNS);

  const criteria = {
    alineacionObjetoSocial: scoreAlignment(themes),
    coherenciaCiiu: scoreCoherence(opportunity, texts),
    experienciaDemostrable: scoreExperience(themes, texts),
    competenciaEstimada: scoreCompetition(opportunity, texts, amountUsd),
    complejidadTecnica: scoreComplexity(texts, amountUsd, partnerRequired),
  };

  const total =
    criteria.alineacionObjetoSocial +
    criteria.coherenciaCiiu +
    criteria.experienciaDemostrable +
    criteria.competenciaEstimada +
    criteria.complejidadTecnica;

  let recommendation = RECOMMENDATION_SKIP;
  if (total >= IMMEDIATE_TOTAL) {
    recommendation = partnerRequired ? RECOMMENDATION_PARTNER : RECOMMENDATION_IMMEDIATE;
  } else if (total >= MIN_VIABLE_TOTAL) {
    recommendation = RECOMMENDATION_PARTNER;
  }

  return {
    criteria,
    total,
    recommendation,
    partnerRequired,
    themes: themes
      .slice()
      .sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || Number(b.core) - Number(a.core))
      .map((theme) => theme.label),
  };
}

function isViable(filterResult, matrixResult) {
  const allFiltersPass =
    filterResult.esalEligible &&
    filterResult.amountEligible &&
    filterResult.deadlineCompatible !== false &&
    filterResult.experienceRequiredCompatible &&
    filterResult.territorialOrSocialFocus &&
    filterResult.geographyCompatible !== false &&
    filterResult.noInternationalPresenceMandatory;

  return (
    Boolean(allFiltersPass) &&
    matrixResult.total >= MIN_VIABLE_TOTAL &&
    matrixResult.recommendation !== RECOMMENDATION_SKIP &&
    matrixResult.criteria.alineacionObjetoSocial >= MIN_ALIGNMENT_SCORE &&
    matrixResult.criteria.coherenciaCiiu >= MIN_COHERENCE_SCORE
  );
}

function evaluateOpportunity(opportunity, config, now = new Date()) {
  const filters = evaluateFilters(opportunity, config, now);
  const matrix = evaluateMatrix(opportunity, config);
  return { filters, matrix, viable: isViable(filters, matrix) };
}

module.exports = {
  RECOMMENDATION_IMMEDIATE,
  RECOMMENDATION_PARTNER,
  RECOMMENDATION_SKIP,
  evaluateFilters,
  evaluateMatrix,
  evaluateOpportunity,
  isViable,
  resolveAmountUsd,
  getDaysUntil,
};

// Pruebas del agente UCI v2. No hacen peticiones de red.
// Ejecutar con: npm run uci-agent:test
const test = require("node:test");
const assert = require("node:assert/strict");

const { matchesKeyword, normalizeText, detectThemes } = require("../profile.cjs");
const { evaluateOpportunity, RECOMMENDATION_SKIP } = require("../eligibility.cjs");
const {
  SNAPSHOT_FORMAT_VERSION,
  MAX_PUBLISHED_OPPORTUNITIES,
  buildPublicSnapshot,
  buildPublicHistory,
  getPublicationDateKey,
} = require("../publication.cjs");
const { mergeIntoCatalog, removeFromCatalog, pruneCatalog, listCatalogOpportunities } = require("../catalog.cjs");
const { parseEuropeAidIdentifier, mapSediaResult, mapWorldBankNotice } = require("../connectors-intl.cjs");
const {
  buildSourceList,
  buildSecopWhereClause,
  parseBogotaLocalDateTime,
  toReadableTitle,
} = require("../agent.cjs");

const NOW = new Date("2026-12-04T17:00:00.000Z");
const CONFIG = {
  minAmountUsd: 5000,
  maxAmountUsd: 5000000,
  maxDaysAhead: 180,
  minDaysToPrepare: 3,
  copToUsdRate: 4000,
  eurToUsdRate: 1.08,
};

function daysFromNow(days) {
  return new Date(NOW.getTime() + days * 86400000).toISOString();
}

function secopOpportunity(overrides = {}) {
  return {
    id: "secop-formacion",
    sourceId: "secop-ii",
    sourceName: "SECOP II",
    sourceTier: "nacional",
    region: "COLOMBIA",
    geography: "COLOMBIA",
    kind: "procurement",
    url: "https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.1",
    title: "Contratar la prestación del servicio de educación y formación para el trabajo para jóvenes",
    summary: "Programa de formación para jóvenes en municipios PDET.",
    detailsText: "Prestación de servicios de formación y capacitación con enfoque comunitario.",
    deadlineIso: daysFromNow(10),
    amountUsd: 120000,
    detectedAmount: 480000000,
    detectedCurrency: "COP",
    categoryCode: "V1.86121700",
    ...overrides,
  };
}

function viableCandidate(id, overrides = {}) {
  const opportunity = secopOpportunity({ id, url: `https://example.org/${id}`, ...overrides });
  const evaluation = evaluateOpportunity(opportunity, CONFIG, NOW);
  return { opportunity, evaluation: { filters: evaluation.filters, matrix: evaluation.matrix }, viable: evaluation.viable };
}

test("las palabras clave cortas se comparan como palabra completa", () => {
  assert.equal(matchesKeyword(normalizeText("Política pública"), "tic"), false);
  assert.equal(matchesKeyword(normalizeText("Proyecto TIC rural"), "tic"), true);
  assert.equal(matchesKeyword(normalizeText("Es capaz de hacerlo"), "paz"), false);
  assert.equal(matchesKeyword(normalizeText("Instituciones educativas"), "educativ*"), true);
  const themes = detectThemes("Formación docente en inteligencia artificial", "");
  assert.deepEqual(themes.map((theme) => theme.id).sort(), ["educacion", "tecnologia"]);
});

test("un servicio de formación en Colombia es viable y recomendable", () => {
  const result = evaluateOpportunity(secopOpportunity(), CONFIG, NOW);
  assert.equal(result.viable, true);
  assert.notEqual(result.matrix.recommendation, RECOMMENDATION_SKIP);
  assert.ok(result.matrix.total >= 15);
  assert.ok(result.matrix.themes.includes("Educación y formación"));
});

test("la compra de bienes no es viable aunque mencione temas afines", () => {
  const result = evaluateOpportunity(
    secopOpportunity({
      title: "Adquisición de equipos tecnológicos para sedes educativas",
      detailsText: "Compraventa de computadores",
      categoryCode: "V1.43211500",
    }),
    CONFIG,
    NOW
  );
  assert.equal(result.viable, false);
  assert.ok(result.matrix.criteria.coherenciaCiiu < 3);
});

test("las fechas límite vencidas, muy próximas o lejanas no son viables", () => {
  for (const days of [-1, 1, 400]) {
    const result = evaluateOpportunity(secopOpportunity({ deadlineIso: daysFromNow(days) }), CONFIG, NOW);
    assert.equal(result.filters.deadlineCompatible, false, `dias=${days}`);
    assert.equal(result.viable, false, `dias=${days}`);
  }
  const noDeadline = evaluateOpportunity(secopOpportunity({ deadlineIso: null }), CONFIG, NOW);
  assert.equal(noDeadline.viable, false);
});

test("un monto fuera de rango no es viable; un monto no publicado no excluye", () => {
  const tooLarge = evaluateOpportunity(secopOpportunity({ amountUsd: 9000000, detectedAmount: null }), CONFIG, NOW);
  assert.equal(tooLarge.filters.amountEligible, false);
  assert.equal(tooLarge.viable, false);
  const unknown = evaluateOpportunity(
    secopOpportunity({ amountUsd: null, detectedAmount: null, detectedCurrency: "" }),
    CONFIG,
    NOW
  );
  assert.equal(unknown.filters.amountKnown, false);
  assert.equal(unknown.filters.amountEligible, true);
});

test("Grants.gov: programas domésticos o restringidos de EE. UU. no son viables", () => {
  const base = {
    id: "gg",
    sourceId: "usaid",
    sourceName: "Grants.gov (EE. UU.)",
    sourceTier: "internacional",
    region: "USA",
    kind: "grant",
    url: "https://www.grants.gov/search-results-detail/1",
    deadlineIso: daysFromNow(40),
    amountUsd: 300000,
    detectedCurrency: "USD",
  };
  const tribal = evaluateOpportunity(
    { ...base, title: "Tribal Colleges and Universities Program education", detailsText: "Only tribal colleges are eligible" },
    CONFIG,
    NOW
  );
  assert.equal(tribal.viable, false);

  const domestic = evaluateOpportunity(
    {
      ...base,
      title: "Improving STEM education in community schools",
      detailsText: "Supports community education programs across the nation.",
      applicantTypeIds: ["99"],
      openToForeignApplicants: false,
    },
    CONFIG,
    NOW
  );
  assert.equal(domestic.filters.geographyCompatible, false);
  assert.equal(domestic.viable, false);

  const otherCountry = evaluateOpportunity(
    {
      ...base,
      title: "Promoting Human Rights For Vulnerable Children in Haut-Katanga",
      detailsText: "Civil society organizations and community education.",
      applicantTypeIds: ["99"],
      openToForeignApplicants: true,
    },
    CONFIG,
    NOW
  );
  assert.equal(otherCountry.filters.geographyCompatible, false);

  const restrictedTypes = evaluateOpportunity(
    {
      ...base,
      title: "Youth education and civil society in Colombia",
      detailsText: "Community programs in Colombia.",
      applicantTypeIds: ["12"],
    },
    CONFIG,
    NOW
  );
  assert.equal(restrictedTypes.filters.esalEligible, false);
});

test("el listado público solo publica oportunidades viables y respeta el máximo", () => {
  const viable = Array.from({ length: 14 }, (_, index) =>
    viableCandidate(`v${index}`, { sourceId: index % 2 ? "secop-ii" : "minciencias" })
  );
  assert.ok(viable.every((item) => item.viable));
  const notViable = viableCandidate("nv", { title: "Suministro de combustible", categoryCode: "V1.15101500" });
  assert.equal(notViable.viable, false);

  const snapshot = buildPublicSnapshot([...viable, notViable], { now: NOW });
  assert.equal(snapshot.version, SNAPSHOT_FORMAT_VERSION);
  assert.equal(snapshot.publicationDate, "2026-12-04");
  assert.equal(snapshot.opportunities.length, MAX_PUBLISHED_OPPORTUNITIES);
  assert.ok(snapshot.opportunities.every((record) => record.isViable));
  assert.ok(snapshot.opportunities.every((record) => record.recommendation !== RECOMMENDATION_SKIP));
  assert.ok(!snapshot.opportunities.some((record) => record.id === "nv"));
});

test("sin candidatas viables el listado queda vacío con mensaje", () => {
  const snapshot = buildPublicSnapshot([], { now: NOW });
  assert.equal(snapshot.hasOpportunities, false);
  assert.deepEqual(snapshot.opportunities, []);
  assert.match(snapshot.message, /no hay oportunidades/i);
});

test("el mismo día se conserva la selección, se retiran vencidas y se completan cupos", () => {
  const first = buildPublicSnapshot([viableCandidate("a"), viableCandidate("b")], { now: NOW });
  const later = new Date(NOW.getTime() + 3 * 3600000);
  const expired = { ...first.opportunities[1], deadline: new Date(NOW.getTime() + 3600000).toISOString() };
  const previous = { ...first, opportunities: [first.opportunities[0], expired] };
  const second = buildPublicSnapshot([viableCandidate("c")], { now: later, previousSnapshot: previous });
  assert.equal(second.reusedForPublicationDay, true);
  const ids = second.opportunities.map((record) => record.id).sort();
  assert.deepEqual(ids, [first.opportunities[0].id, "c"].sort());
});

test("un listado v1 del mismo día no se reutiliza", () => {
  const legacy = {
    updatedAt: NOW.toISOString(),
    opportunities: [{ id: "old", title: "No aplicar", recommendation: RECOMMENDATION_SKIP }],
  };
  const snapshot = buildPublicSnapshot([viableCandidate("a")], { now: NOW, previousSnapshot: legacy });
  assert.equal(snapshot.reusedForPublicationDay, false);
  assert.deepEqual(snapshot.opportunities.map((record) => record.id), ["a"]);
});

test("al día siguiente se priorizan oportunidades no publicadas", () => {
  const today = buildPublicSnapshot([viableCandidate("a")], { now: NOW });
  const history = buildPublicHistory(today, { now: NOW, reset: true });
  const tomorrow = new Date(NOW.getTime() + 86400000);
  const candidates = Array.from({ length: 11 }, (_, index) => viableCandidate(`n${index}`));
  const next = buildPublicSnapshot([viableCandidate("a"), ...candidates], {
    now: tomorrow,
    previousSnapshot: today,
    previousHistory: history,
  });
  assert.equal(next.reusedForPublicationDay, false);
  assert.ok(!next.opportunities.some((record) => record.id === "a"));
});

test("el histórico se reinicia y luego acumula solo lo publicado", () => {
  const legacyHistory = { opportunities: [{ id: "viejo", title: "Histórico anterior" }] };
  const today = buildPublicSnapshot([viableCandidate("a"), viableCandidate("b")], { now: NOW });
  const reset = buildPublicHistory(today, { now: NOW, previousHistory: legacyHistory, reset: true });
  assert.equal(reset.startedOn, "2026-12-04");
  assert.deepEqual(reset.opportunities.map((record) => record.id).sort(), ["a", "b"]);
  assert.ok(reset.opportunities.every((record) => record.isArchived === false && record.publishCount === 1));

  const sameDay = buildPublicHistory(today, { now: new Date(NOW.getTime() + 3600000), previousHistory: reset });
  assert.ok(sameDay.opportunities.every((record) => record.publishCount === 1));

  const tomorrow = new Date(NOW.getTime() + 86400000);
  const nextSnapshot = buildPublicSnapshot([viableCandidate("c")], {
    now: tomorrow,
    previousSnapshot: today,
    previousHistory: reset,
  });
  const nextHistory = buildPublicHistory(nextSnapshot, { now: tomorrow, previousHistory: reset });
  assert.equal(nextHistory.startedOn, "2026-12-04");
  const byId = Object.fromEntries(nextHistory.opportunities.map((record) => [record.id, record]));
  assert.equal(byId.c.isArchived, false);
  assert.equal(byId.a.isArchived, true);
  assert.equal(byId.b.isArchived, true);
  assert.equal(byId.viejo, undefined);
});

test("la fecha de publicación usa el día de Bogotá", () => {
  assert.equal(getPublicationDateKey("2026-12-05T03:00:00.000Z"), "2026-12-04");
  assert.equal(getPublicationDateKey("2026-12-05T06:00:00.000Z"), "2026-12-05");
});

test("el catálogo conserva convocatorias vigentes y depura vencidas o desaparecidas", () => {
  const state = { seen: {}, scans: [] };
  mergeIntoCatalog(
    state,
    [
      secopOpportunity({ id: "vigente", detailsText: "x".repeat(9000) }),
      secopOpportunity({ id: "vencida", deadlineIso: daysFromNow(-1) }),
      { ...secopOpportunity({ id: "api" }), refreshable: true },
    ],
    NOW
  );
  assert.equal(state.catalog.vigente.detailsText.length, 1500);
  state.catalog.api.lastSeenAt = daysFromNow(-5);
  pruneCatalog(state, NOW);
  assert.deepEqual(listCatalogOpportunities(state).map((item) => item.id), ["vigente"]);
});

test("SECOP: fechas locales de Bogotá, filtro de consulta y títulos legibles", () => {
  assert.equal(parseBogotaLocalDateTime("2026-12-14T10:00:00.000"), "2026-12-14T15:00:00.000Z");
  assert.equal(parseBogotaLocalDateTime("2026-12-14T10:00:00.000Z"), "2026-12-14T10:00:00.000Z");
  const where = buildSecopWhereClause(CONFIG, NOW);
  assert.match(where, /estado_del_procedimiento='Publicado'/);
  assert.match(where, /fecha_de_recepcion_de >= '2026-12-07T12:00:00\.000'/);
  assert.match(where, /codigo_principal_de_categoria like 'V1\.86%'/);
  assert.equal(toReadableTitle("CONTRATAR SERVICIOS DE FORMACIÓN"), "Contratar servicios de formación");
});

test("las fuentes con API se consultan primero", () => {
  const list = buildSourceList({ sourceIds: [], alwaysIncludeColombia: true, maxSourcesPerCycle: 6 });
  assert.ok(list.every((source) => source.connector));
  assert.equal(list[0].id, "secop-ii");
});

test("UE: identificadores EuropeAid y temas de América Latina", () => {
  assert.deepEqual(parseEuropeAidIdentifier("EuropeAid/187757/DD/ACT/KH"), {
    contractType: "ACT",
    countrySuffix: "KH",
  });
  const source = { id: "eu-funding-tenders", name: "Portal UE", tier: "internacional", region: "EUROPA" };
  const cambodia = mapSediaResult(
    {
      url: "https://webgate.ec.europa.eu/prospect/external/publishedcalls.htm?callId=187757",
      metadata: {
        identifier: ["EuropeAid/187757/DD/ACT/KH"],
        title: ["Support to Civil Society Organisations"],
        deadlineDate: [daysFromNow(20)],
        type: ["2"],
      },
    },
    source,
    NOW
  );
  assert.equal(cambodia.openToForeignApplicants, false);
  assert.equal(evaluateOpportunity(cambodia, CONFIG, NOW).viable, false);

  const erasmus = mapSediaResult(
    {
      metadata: {
        identifier: ["ERASMUS-EDU-2027-CBHE-REGION-10"],
        title: ["Capacity Building in Higher Education: Latin America"],
        deadlineDate: [daysFromNow(60)],
        type: ["1"],
      },
    },
    source,
    NOW
  );
  assert.equal(erasmus.partnerRequired, true);
  assert.match(erasmus.url, /topic-details\/ERASMUS-EDU-2027-CBHE-REGION-10$/);
  const evaluation = evaluateOpportunity(erasmus, CONFIG, NOW);
  assert.equal(evaluation.filters.geographyCompatible, true);
  assert.notEqual(evaluation.matrix.recommendation, "Aplicar inmediatamente");
});

test("Banco Mundial: solo avisos vigentes de tipos útiles", () => {
  const source = { id: "world-bank", name: "Banco Mundial", tier: "internacional", region: "INTERNACIONAL" };
  const notice = {
    id: "OP1",
    notice_type: "Request for Expression of Interest",
    submission_deadline_date: daysFromNow(15),
    bid_description: "Consultoría para fortalecimiento de capacidades",
    project_ctry_name: "Colombia",
  };
  assert.equal(mapWorldBankNotice(notice, source, NOW).geography, "COLOMBIA");
  assert.equal(mapWorldBankNotice({ ...notice, notice_type: "Contract Award" }, source, NOW), null);
  assert.equal(mapWorldBankNotice({ ...notice, submission_deadline_date: daysFromNow(-2) }, source, NOW), null);
});

test("Grants.gov: solo agencias de cooperación compatibles que no excluyen extranjeros", () => {
  const { isGrantsGovOpenToForeign } = require("../agent.cjs");
  assert.equal(
    isGrantsGovOpenToForeign("HUD", "Foreign entities, and sole proprietorship organizations are not eligible."),
    false
  );
  assert.equal(isGrantsGovOpenToForeign("USDA-NIFA", "foreign and international organizations"), false);
  assert.equal(isGrantsGovOpenToForeign("DOS-TUN", "Non-governmental organizations."), false);
  assert.equal(isGrantsGovOpenToForeign("DOS-WHA", "Non-governmental organizations."), true);
  assert.equal(isGrantsGovOpenToForeign("DOS-COL", "Foreign organizations are not eligible."), false);
  assert.equal(isGrantsGovOpenToForeign("IAF", "Grassroots organizations."), true);
});

test("suministros, obras y logística no son viables; las interventorías bajan de prioridad", () => {
  for (const title of [
    "Suministro de raciones alimentarias para niños y jóvenes del programa",
    "Construcción cubierta cancha deportiva institución educativa",
    "Apoyo logístico y operativo para actividades sociales y culturales",
  ]) {
    assert.equal(evaluateOpportunity(secopOpportunity({ title, categoryCode: "" }), CONFIG, NOW).viable, false, title);
  }
  const peace = evaluateOpportunity(
    secopOpportunity({ title: "Formación comunitaria para la construcción de paz", categoryCode: "" }),
    CONFIG,
    NOW
  );
  assert.equal(peace.viable, true);
  const direct = evaluateOpportunity(secopOpportunity(), CONFIG, NOW).matrix.total;
  const supervision = evaluateOpportunity(
    secopOpportunity({ title: "Interventoría técnica y social al programa de formación para jóvenes" }),
    CONFIG,
    NOW
  ).matrix.total;
  assert.ok(supervision < direct);
});

test("las convocatorias UE para el Caribe no se consideran compatibles", () => {
  const source = { id: "eu-funding-tenders", name: "Portal UE", tier: "internacional", region: "EUROPA" };
  const caribbean = mapSediaResult(
    {
      metadata: {
        identifier: ["ERASMUS-EDU-2027-CB-VET-CARIBBEAN"],
        title: ["Capacity building in VET in Caribbean"],
        deadlineDate: [daysFromNow(60)],
        type: ["1"],
      },
    },
    source,
    NOW
  );
  assert.equal(evaluateOpportunity(caribbean, CONFIG, NOW).filters.geographyCompatible, false);
});

test("SECOP: el punto y coma del conjunto de datos se muestra como coma", () => {
  const { cleanSecopText } = require("../agent.cjs");
  assert.equal(cleanSecopText("Servicios técnicos; operativos y metodológicos"), "Servicios técnicos, operativos y metodológicos");
});

test("los títulos largos se acortan sin cortar palabras", () => {
  const { shortenTitle } = require("../agent.cjs");
  const long = "Servicio de consultoría para la elaboración de los documentos para la revisión, ajuste general e inclusión de determinantes ambientales";
  const short = shortenTitle(long, 80);
  assert.ok(short.length <= 80);
  assert.ok(short.endsWith("…"));
  assert.ok(long.startsWith(short.slice(0, -1)));
  assert.equal(shortenTitle("Título corto"), "Título corto");
});

test("al reiniciar el histórico la selección ignora publicaciones anteriores", () => {
  const best = viableCandidate("mejor");
  const previousHistory = { opportunities: [{ id: "mejor", title: "Publicada antes" }] };
  const withMemory = buildPublicSnapshot(
    [best, ...Array.from({ length: 10 }, (_, index) => viableCandidate(`otra${index}`, { title: "Formación comunitaria" }))],
    { now: NOW, previousHistory }
  );
  assert.ok(!withMemory.opportunities.some((record) => record.id === "mejor"));
  const reset = buildPublicSnapshot(
    [best, ...Array.from({ length: 10 }, (_, index) => viableCandidate(`otra${index}`, { title: "Formación comunitaria" }))],
    { now: NOW, previousHistory, ignorePublicationMemory: true }
  );
  assert.ok(reset.opportunities.some((record) => record.id === "mejor"));
});

test("el catálogo guarda solo viables de fuentes con API y pertinentes de rastreo", () => {
  const { selectForCatalog } = require("../agent.cjs");
  const apiViable = viableCandidate("api-viable", { refreshable: true });
  const apiNotViable = viableCandidate("api-no", { refreshable: true, title: "Suministro de combustible", categoryCode: "V1.15101500" });
  const crawled = viableCandidate("rastreo", { refreshable: false, deadlineIso: daysFromNow(1) });
  assert.equal(apiViable.viable, true);
  assert.equal(apiNotViable.viable, false);
  assert.equal(crawled.viable, false);
  assert.deepEqual(selectForCatalog([apiViable, apiNotViable, crawled]).map((item) => item.id).sort(), ["api-viable", "rastreo"]);

  const state = { catalog: {} };
  mergeIntoCatalog(state, [apiViable.opportunity, apiNotViable.opportunity], NOW);
  removeFromCatalog(state, ["api-no"]);
  assert.deepEqual(Object.keys(state.catalog), ["api-viable"]);
});

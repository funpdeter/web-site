// Perfil institucional de FUNDETER que usa el agente UCI para evaluar convocatorias.
//
// Las palabras clave se comparan sobre texto normalizado (minusculas, sin tildes).
// Una palabra terminada en "*" se compara como prefijo ("educativ*" encuentra
// "educativa" y "educativos"); el resto se compara como palabra o frase completa,
// para que "tic" no coincida con "politica" ni "paz" con "capaz".

const THEMATIC_LINES = [
  {
    id: "territorial",
    label: "Planeación y desarrollo territorial",
    core: true,
    keywords: [
      "planeacion territorial",
      "ordenamiento territorial",
      "plan de desarrollo",
      "planes de desarrollo",
      "desarrollo territorial",
      "desarrollo local",
      "desarrollo rural",
      "desarrollo comunitario",
      "territorial planning",
      "local development",
      "rural development",
      "community development",
      "local governance",
      "gobernanza",
      "governance",
      "catastro multiproposito",
      "pdet",
    ],
  },
  {
    id: "educacion",
    label: "Educación y formación",
    core: true,
    keywords: [
      "educacion",
      "educativ*",
      "education*",
      "formacion",
      "capacitacion",
      "training",
      "escuela*",
      "school*",
      "docente*",
      "teacher*",
      "aprendizaje",
      "learning",
      "alfabetizacion",
      "literacy",
      "liderazgo",
      "leadership",
      "stem",
      "vocational",
      "tvet",
      "vet",
      "formacion para el trabajo",
    ],
  },
  {
    id: "tecnologia",
    label: "TIC, innovación y tecnologías emergentes",
    core: true,
    keywords: [
      "tecnologia*",
      "technolog*",
      "tic",
      "digital*",
      "inteligencia artificial",
      "artificial intelligence",
      "innovacion",
      "innovation",
      "conectividad",
      "connectivity",
      "transformacion digital",
      "apropiacion social del conocimiento",
      "apropiacion social de la ciencia",
      "internet de las cosas",
      "iot",
      "drones",
      "robotica",
      "robotics",
      "ciencia",
      "ctei",
    ],
  },
  {
    id: "agro",
    label: "Agricultura y tecnología aplicada",
    core: false,
    keywords: [
      "agricultura",
      "agricultur*",
      "agropecuari*",
      "agroindustri*",
      "seguridad alimentaria",
      "food security",
      "campesin*",
      "smallholder*",
      "productores rurales",
      "agricultura de precision",
      "precision agriculture",
      "cadena productiva",
      "cadenas productivas",
      "value chain*",
    ],
  },
  {
    id: "energia",
    label: "Energías alternativas e infraestructura",
    core: false,
    keywords: [
      "energia renovable",
      "energias renovables",
      "energia solar",
      "renewable energy",
      "solar",
      "energias alternativas",
      "eficiencia energetica",
      "energy efficiency",
      "transicion energetica",
      "infraestructura educativa",
      "aulas modulares",
      "infraestructura modular",
      "school infrastructure",
      "electrificacion rural",
      "off-grid",
    ],
  },
  {
    id: "ambiente",
    label: "Medio ambiente y gestión del riesgo",
    core: true,
    keywords: [
      "cambio climatico",
      "climate",
      "climatic*",
      "gestion del riesgo",
      "riesgo de desastres",
      "disaster risk",
      "resiliencia",
      "resilience",
      "medio ambiente",
      "ambiental*",
      "environment*",
      "biodiversidad",
      "biodiversity",
      "recurso hidrico",
      "agua potable",
      "water",
      "adaptacion",
      "adaptation",
      "reforestacion",
      "restauracion ecologica",
      "conservacion",
      "economia circular",
      "circular economy",
      "bioeconom*",
    ],
  },
  {
    id: "social",
    label: "Intervención social y comunitaria",
    core: true,
    keywords: [
      "comunidad*",
      "comunitari*",
      "community",
      "communities",
      "poblacion vulnerable",
      "vulnerable",
      "victimas",
      "construccion de paz",
      "paz",
      "peacebuilding",
      "inclusion",
      "equidad",
      "equity",
      "genero",
      "gender",
      "mujeres",
      "women",
      "jovenes",
      "youth",
      "ninos",
      "ninas",
      "children",
      "indigena*",
      "indigenous",
      "afrocolombian*",
      "migrante*",
      "migrant*",
      "derechos humanos",
      "human rights",
      "sociedad civil",
      "civil society",
      "cohesion social",
      "social",
    ],
  },
  {
    id: "institucional",
    label: "Fortalecimiento institucional y comunicación",
    core: false,
    keywords: [
      "fortalecimiento institucional",
      "fortalecimiento de capacidades",
      "capacity building",
      "capacity development",
      "institutional strengthening",
      "comunicacion estrategica",
      "strategic communication",
      "asistencia tecnica",
      "technical assistance",
      "formulacion de proyectos",
      "gestion de proyectos",
      "project management",
    ],
  },
];

// Tipo de encargo compatible con las actividades CIIU 9499, 7020 y 7490 de FUNDETER.
const SERVICE_PATTERNS = [
  "consultoria",
  "consultancy",
  "consulting",
  "asistencia tecnica",
  "technical assistance",
  "prestacion de servicios",
  "prestacion del servicio",
  "servicios profesionales",
  "formacion",
  "capacitacion",
  "training",
  "acompanamiento",
  "fortalecimiento",
  "diagnostico",
  "estudio*",
  "formulacion",
  "implementacion",
  "operador",
  "convocatoria",
  "subvencion*",
  "grant*",
  "call for proposals",
  "proposals",
  "propuestas",
  "proyecto*",
  "project*",
  "programa",
  "program*",
  "capacity building",
  "expert support",
];

// Encargos de bienes, obras u operacion logistica: no corresponden al objeto social.
const GOODS_OR_WORKS_PATTERNS = [
  "adquisicion",
  "adquirir",
  "suministro*",
  "compraventa",
  "compra de",
  "dotacion",
  "mantenimiento",
  "arrendamiento",
  "vigilancia",
  "seguridad privada",
  "security services",
  "aseo",
  "combustible*",
  "poliza*",
  "seguros",
  "transporte de",
  "alimentacion escolar",
  "medicamento*",
  "vehiculo*",
  "repuestos",
  "obra publica",
  "obras",
  "obra",
  "construccion*",
  "adecuacion",
  "mejoramiento y ampliacion",
  "pavimentacion",
  "transporte escolar",
  "raciones",
  "apoyo logistico",
  "logistic*",
  "vivienda*",
  "purchase of",
  "supply of",
  "works contract",
  "event services",
];

// Requisitos que excluyen de forma explicita a una ESAL colombiana.
const APPLICANT_RESTRICTION_PATTERNS = [
  "foreign entities are not eligible",
  "foreign organizations are not eligible",
  "foreign organisations are not eligible",
  "non-domestic entities are not eligible",
  "non-u.s. entities are not eligible",
  "must be a u.s.",
  "must be u.s.-based",
  "must be based in the united states",
  "must be located in the united states",
  "u.s. citizens only",
  "only u.s.",
  "limited to u.s.",
  "domestic organizations only",
  "must be headquartered in europe",
  "established in an eu member state",
  "only universities",
  "solo universidades",
  "solo entidades gubernamentales",
  "only government entities",
  "for profit only",
  "for-profit organizations only",
  "private equity only",
  "federally recognized tribe*",
  "tribal colleges",
  "state governments only",
];

// Requisitos que no excluyen, pero obligan a postular con un socio o consorcio.
const PARTNER_REQUIRED_PATTERNS = [
  "consortium",
  "consorcio",
  "union temporal",
  "lead applicant must",
  "higher education institution*",
  "instituciones de educacion superior",
  "universities",
  "co-applicant*",
  "partnership with",
  "en alianza con",
];

// Supervision de contratos de obra o de terceros: es consultoria, pero no es el foco de FUNDETER.
const SUPERVISION_PATTERNS = ["interventoria*", "supervision de obra*"];

// Senales de exigencia tecnica o investigativa alta.
const HIGH_COMPLEXITY_PATTERNS = [
  "phd",
  "doctorado",
  "clinical",
  "clinico*",
  "laboratorio*",
  "laboratory",
  "nuclear",
  "defense",
  "aerospace",
  "research and innovation action",
  "basic research",
  "investigacion basica",
  "multi-country",
  "highly specialized",
];

const LONG_EXPERIENCE_PATTERNS = [
  "at least 10 years",
  "minimum 10 years",
  "minimum of 10 years",
  "at least 15 years",
  "minimum 15 years",
  "minimo 10 anos",
  "minimo diez anos",
  "minimo 15 anos",
];

// Ambito geografico compatible con FUNDETER: Colombia, America Latina o convocatorias abiertas.
const COMPATIBLE_GEOGRAPHY_PATTERNS = [
  "colombia",
  "colombian*",
  "latin america*",
  "latinoamerica*",
  "america latina",
  "south america",
  "western hemisphere",
  "the americas",
  "lac region",
  "worldwide",
  "global",
  "all countries",
  "any country",
  "developing countries",
  "low- and middle-income",
  "low and middle income",
  "international organizations",
  "non-governmental organizations",
  "ngos",
];

// Paises o regiones ajenos: si el titulo los nombra y no menciona Colombia ni America
// Latina, la convocatoria se considera de otro territorio.
const FOREIGN_TERRITORY_PATTERNS = [
  "afghanistan",
  "africa*",
  "albania",
  "angola",
  "armenia",
  "asia*",
  "azerbaijan",
  "bangladesh",
  "benin",
  "bosnia",
  "burkina faso",
  "burma",
  "burundi",
  "cambodia",
  "cameroon",
  "chad",
  "china",
  "congo",
  "cote d'ivoire",
  "drc",
  "egypt",
  "ethiopia",
  "georgia",
  "ghana",
  "guinea",
  "haiti",
  "india",
  "indonesia",
  "iraq",
  "jordan",
  "kazakhstan",
  "kenya",
  "kosovo",
  "kyrgyz*",
  "laos",
  "lebanon",
  "liberia",
  "libya",
  "madagascar",
  "malawi",
  "mali",
  "moldova",
  "mongolia",
  "morocco",
  "mozambique",
  "myanmar",
  "nepal",
  "niger",
  "nigeria",
  "pakistan",
  "pacific islands",
  "philippines",
  "rwanda",
  "senegal",
  "serbia",
  "sierra leone",
  "somalia",
  "sri lanka",
  "sudan",
  "syria",
  "tajikistan",
  "tanzania",
  "thailand",
  "timor",
  "tunisia",
  "turkey",
  "uganda",
  "ukraine",
  "uzbekistan",
  "vietnam",
  "yemen",
  "zambia",
  "zimbabwe",
  "haut-katanga",
  "balkans",
  "middle east",
  "sahel",
  // Las convocatorias UE para el Caribe (region ACP) no incluyen a Colombia.
  "caribbean",
];

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const patternCache = new Map();

function compilePattern(keyword) {
  if (patternCache.has(keyword)) {
    return patternCache.get(keyword);
  }
  const isPrefix = keyword.endsWith("*");
  const stem = normalizeText(isPrefix ? keyword.slice(0, -1) : keyword);
  const source = isPrefix
    ? `(^|[^a-z0-9])${escapeRegExp(stem)}`
    : `(^|[^a-z0-9])${escapeRegExp(stem)}($|[^a-z0-9])`;
  const regex = new RegExp(source);
  patternCache.set(keyword, regex);
  return regex;
}

// `text` debe venir normalizado con normalizeText.
function matchesKeyword(text, keyword) {
  return compilePattern(keyword).test(text);
}

function findMatches(text, keywords) {
  return keywords.filter((keyword) => matchesKeyword(text, keyword));
}

function containsAnyKeyword(text, keywords) {
  return keywords.some((keyword) => matchesKeyword(text, keyword));
}

function detectThemes(titleText, bodyText) {
  const title = normalizeText(titleText);
  const body = normalizeText(bodyText);
  return THEMATIC_LINES.map((line) => {
    const titleMatches = findMatches(title, line.keywords);
    const bodyMatches = findMatches(body, line.keywords);
    return {
      id: line.id,
      label: line.label,
      core: line.core,
      inTitle: titleMatches.length > 0,
      inBody: bodyMatches.length > 0,
      matches: Array.from(new Set([...titleMatches, ...bodyMatches])),
    };
  }).filter((line) => line.inTitle || line.inBody);
}

module.exports = {
  THEMATIC_LINES,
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
  matchesKeyword,
  findMatches,
  containsAnyKeyword,
  detectThemes,
};

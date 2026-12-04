import React, { useEffect, useMemo, useState } from 'react';
import SiteFooter from '../components/SiteFooter';
import { usePageTitle } from '../usePageTitle';
import './GestionUCI.css';

interface OpportunityCardData {
  id?: string;
  sourceId?: string;
  title?: string;
  source?: string;
  sourceTier?: string;
  region?: string;
  deadline?: string;
  amount?: number | null;
  currency?: string;
  amountUsd?: number | null;
  scoreTotal?: number;
  recommendation?: string;
  isViable?: boolean;
  url?: string;
  publicationNumber?: string | null;
  themes?: string[];
  firstSeenAt?: string;
  lastSeenAt?: string;
  lastPublishedAt?: string;
  isArchived?: boolean;
}

interface OpportunitySnapshot {
  hasOpportunities?: boolean;
  updatedAt?: string;
  startedOn?: string;
  opportunities?: OpportunityCardData[];
  message?: string;
  hasOpportunity?: boolean;
  title?: string;
  source?: string;
  sourceTier?: string;
  deadline?: string;
  amountUsd?: number | null;
  scoreTotal?: number;
  recommendation?: string;
  isViable?: boolean;
  url?: string;
}

type LoadStatus = 'loading' | 'ready' | 'error';

const REGION_LABELS: Record<string, string> = {
  COLOMBIA: 'Colombia',
  NACIONAL: 'Colombia',
  CO: 'Colombia',
  USA: 'USA',
  US: 'USA',
  'ESTADOS UNIDOS': 'USA',
  'UNITED STATES': 'USA',
  EUROPA: 'Europa',
  EUROPE: 'Europa',
  EU: 'Europa',
  UE: 'Europa',
  'UNION EUROPEA': 'Europa',
  'EUROPEAN UNION': 'Europa',
  INTERNACIONAL: 'Internacional',
  INTERNATIONAL: 'Internacional',
};

// El agente UCI publica COLOMBIA, USA, EUROPA o INTERNACIONAL. Se compara el valor
// completo: una búsqueda por subcadena clasificaba INTERNACIONAL ("…NACIONAL") y
// cualquier texto con "CO" como Colombia.
export function normalizeRegion(value?: string): string {
  const raw = String(value || '').trim();
  if (!raw) {
    return 'Internacional';
  }

  const key = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .toUpperCase();

  return REGION_LABELS[key] || raw;
}

function formatDate(dateIso?: string): string {
  if (!dateIso) {
    return 'No identificada';
  }
  const date = new Date(dateIso);
  if (Number.isNaN(date.getTime())) {
    return 'No identificada';
  }
  return date.toISOString().slice(0, 10);
}

function formatThemes(themes?: string[]): string {
  return Array.isArray(themes) ? themes.filter(Boolean).slice(0, 3).join(' · ') : '';
}

function makeOpportunityKey(opportunity: OpportunityCardData): string {
  return String(
    opportunity.id ||
      opportunity.publicationNumber ||
      opportunity.url ||
      `${opportunity.source || ''}|${opportunity.title || ''}`
  ).trim();
}

function formatAmount(opportunity: OpportunityCardData): string {
  const currency = String(opportunity.currency || '').toUpperCase();
  const amount = opportunity.amount;
  if (typeof amount === 'number' && !Number.isNaN(amount)) {
    const safeCurrency = currency || 'USD';
    return `${safeCurrency} ${Math.round(amount).toLocaleString('en-US')}`;
  }

  if (typeof opportunity.amountUsd === 'number' && !Number.isNaN(opportunity.amountUsd)) {
    return `USD ${Math.round(opportunity.amountUsd).toLocaleString('en-US')}`;
  }

  return 'No identificado';
}

function formatRecommendation(recommendation?: string): string {
  const normalizedRecommendation = String(recommendation || '').trim().toLowerCase();
  if (normalizedRecommendation === 'no aplicar') {
    return '';
  }

  return recommendation || 'No disponible';
}

function normalizeLegacySnapshot(data: OpportunitySnapshot): OpportunityCardData[] {
  if (data.hasOpportunity && data.title) {
    const source = String(data.source || '').toLowerCase();
    const region = source.includes('usa')
      ? 'USA'
      : source.includes('europa') || source.includes('europe')
      ? 'Europa'
      : 'Colombia';
    return [
      {
        title: data.title,
        source: data.source,
        sourceTier: data.sourceTier,
        region,
        deadline: data.deadline,
        amount: data.amountUsd,
        currency: 'USD',
        amountUsd: data.amountUsd,
        scoreTotal: data.scoreTotal,
        recommendation: data.recommendation,
        isViable: data.isViable,
        url: data.url,
      },
    ];
  }

  return [];
}

const GestionUCI: React.FC = () => {
  const [snapshot, setSnapshot] = useState<OpportunitySnapshot | null>(null);
  const [historySnapshot, setHistorySnapshot] = useState<OpportunitySnapshot | null>(null);
  const [snapshotStatus, setSnapshotStatus] = useState<LoadStatus>('loading');
  const [showHistory, setShowHistory] = useState(false);
  usePageTitle('Gestión Internacional');

  useEffect(() => {
    let mounted = true;

    const fetchSnapshot = async (fileName: string): Promise<OpportunitySnapshot> => {
      const response = await fetch(`${process.env.PUBLIC_URL}/${fileName}?ts=${Date.now()}`, {
        cache: 'no-store',
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} al cargar ${fileName}`);
      }

      const data = (await response.json()) as OpportunitySnapshot;
      if (!data || typeof data !== 'object') {
        throw new Error(`Formato no válido en ${fileName}`);
      }

      return data;
    };

    // El listado actual y el histórico se cargan por separado: un fallo en uno
    // no impide mostrar el otro.
    fetchSnapshot('uci-opportunity.json')
      .then((data) => {
        if (mounted) {
          setSnapshot(data);
          setSnapshotStatus('ready');
        }
      })
      .catch(() => {
        if (mounted) {
          setSnapshotStatus('error');
        }
      });

    fetchSnapshot('uci-opportunity-history.json')
      .then((data) => {
        if (mounted) {
          setHistorySnapshot(data);
        }
      })
      .catch(() => undefined);

    return () => {
      mounted = false;
    };
  }, []);

  const liveOpportunities = useMemo(() => {
    const fromSnapshot = Array.isArray(snapshot?.opportunities)
      ? snapshot?.opportunities || []
      : snapshot
      ? normalizeLegacySnapshot(snapshot)
      : [];

    const normalized: OpportunityCardData[] = fromSnapshot.map((item) => ({
      ...item,
      region: normalizeRegion(item.region),
    }));

    const priority = (region?: string): number => {
      const normalizedRegion = normalizeRegion(region);
      if (normalizedRegion === 'Colombia') {
        return 0;
      }
      if (normalizedRegion === 'USA') {
        return 1;
      }
      if (normalizedRegion === 'Europa') {
        return 2;
      }
      return 3;
    };

    const prioritized = normalized
      .slice()
      .sort((a, b) => priority(a.region) - priority(b.region));

    return prioritized;
  }, [snapshot]);

  const opportunities = liveOpportunities;

  const emptyStateMessage =
    snapshotStatus === 'loading'
      ? 'Cargando oportunidades…'
      : snapshotStatus === 'error'
      ? 'No fue posible cargar las oportunidades en este momento. Intenta nuevamente más tarde.'
      : 'En este momento no hay oportunidades vigentes publicadas. Puedes consultar el histórico de convocatorias o escribirnos para explorar alianzas.';

  const historyOpportunities = useMemo(() => {
    const historyItems = historySnapshot?.opportunities;

    if (!Array.isArray(historyItems)) {
      return [];
    }

    return historyItems.map((item) => ({
      ...item,
      region: normalizeRegion(item.region),
    }));
  }, [historySnapshot]);

  const archivedOpportunities = useMemo(() => {
    const currentKeys = new Set(liveOpportunities.map(makeOpportunityKey).filter(Boolean));

    return historyOpportunities.filter((item) => {
      const key = makeOpportunityKey(item);
      if (!key) {
        return false;
      }
      return Boolean(item.isArchived) || !currentKeys.has(key);
    });
  }, [historyOpportunities, liveOpportunities]);

  return (
    <div className="gestion-uci">
      <section className="page-hero">
        <div className="page-hero-content gestion-uci-hero-content">
          <h1>Gestión de Proyectos</h1>
          <div className="gestion-uci-brand">FUNDETER</div>
          <p>Unidad de Cooperación Internacional</p>
        </div>
      </section>

      <section className="uci-opportunities">
        <div className="container">
          <div className="uci-heading">
            <h2>Oportunidades recomendadas</h2>
            <p>
              Aquí publicaremos oportunidades reales detectadas y evaluadas por nuestros agentes especializados
            </p>
          </div>

          {opportunities.length === 0 ? (
            <div className="uci-history-empty uci-opportunities-status" role="status">
              {emptyStateMessage}
            </div>
          ) : (
            <div className="opportunity-list">
              {opportunities.map((opportunity, index) => (
                <article className="opportunity-card" key={`${opportunity.title || 'op'}-${index}`}>
                  <div className="opportunity-status">Oportunidad recomendada</div>
                  <h3>{opportunity.title || 'Sin título disponible'}</h3>
                  <p className="opportunity-note">
                    Detectada por el agente UCI-F y evaluada con la matriz de elegibilidad.
                  </p>

                  <div className="opportunity-meta">
                    <p>
                      <strong>Región:</strong> {normalizeRegion(opportunity.region)}
                    </p>
                    <p>
                      <strong>Fuente:</strong> {opportunity.source || 'No identificada'}
                    </p>
                    <p>
                      <strong>Fecha límite:</strong> {formatDate(opportunity.deadline)}
                    </p>
                    <p>
                      <strong>Monto detectado:</strong> {formatAmount(opportunity)}
                    </p>
                    <p>
                      <strong>Puntaje de elegibilidad:</strong> {opportunity.scoreTotal ?? 'No disponible'}
                    </p>
                    <p>
                      <strong>Resultado de evaluación:</strong> {formatRecommendation(opportunity.recommendation)}
                    </p>
                    {formatThemes(opportunity.themes) ? (
                      <p>
                        <strong>Líneas FUNDETER:</strong> {formatThemes(opportunity.themes)}
                      </p>
                    ) : null}
                  </div>

                  <div className="hero-actions opportunity-actions">
                    {opportunity.url ? (
                      <a
                        href={opportunity.url}
                        className="cta-button"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Ver oportunidad oficial
                      </a>
                    ) : (
                      <span className="cta-button secondary disabled">Enlace no disponible</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          {showHistory ? (
            <div className="uci-history-shell">
              <div className="uci-history-heading">
                <h3>Histórico de convocatorias</h3>
                <p>
                  Aquí puedes consultar oportunidades recomendadas que ya salieron del listado principal.
                  {historySnapshot?.startedOn
                    ? ` Registro acumulado desde el ${formatDate(historySnapshot.startedOn)}.`
                    : ''}
                </p>
              </div>

              {archivedOpportunities.length ? (
                <div className="uci-history-list">
                  {archivedOpportunities.map((opportunity, index) => (
                    <article className="uci-history-card" key={`${makeOpportunityKey(opportunity)}-${index}`}>
                      <div className="uci-history-status">Convocatoria archivada</div>
                      <h3>{opportunity.title || 'Sin título disponible'}</h3>

                      <div className="uci-history-meta">
                        <p>
                          <strong>Región:</strong> {normalizeRegion(opportunity.region)}
                        </p>
                        <p>
                          <strong>Fuente:</strong> {opportunity.source || 'No identificada'}
                        </p>
                        <p>
                          <strong>Fecha límite:</strong> {formatDate(opportunity.deadline)}
                        </p>
                        <p>
                          <strong>Monto detectado:</strong> {formatAmount(opportunity)}
                        </p>
                        <p>
                          <strong>Resultado:</strong> {formatRecommendation(opportunity.recommendation)}
                        </p>
                        <p>
                          <strong>Última publicación:</strong>{' '}
                          {formatDate(opportunity.lastPublishedAt || opportunity.lastSeenAt)}
                        </p>
                      </div>

                      <div className="hero-actions opportunity-actions history-actions">
                        {opportunity.url ? (
                          <a
                            href={opportunity.url}
                            className="cta-button"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Ver convocatoria
                          </a>
                        ) : (
                          <span className="cta-button secondary disabled">Enlace no disponible</span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="uci-history-empty">
                  Aún no hay convocatorias archivadas fuera del listado principal. Las oportunidades
                  recomendadas pasarán a este histórico cuando dejen de figurar en el listado diario.
                </div>
              )}
            </div>
          ) : null}

          <div className="hero-actions uci-footer-actions">
            <button
              type="button"
              className="cta-button history-toggle-button"
              aria-expanded={showHistory}
              onClick={() => setShowHistory((current) => !current)}
            >
              {showHistory
                ? 'Ocultar histórico'
                : `Ver histórico de convocatorias${archivedOpportunities.length ? ` (${archivedOpportunities.length})` : ''}`}
            </button>
          </div>

          <div className="hero-actions uci-contact-actions">
            <a href="/contactos" className="cta-button">
              <span className="cta-button-inner">
                <span>Contactos para aliados</span>
                <span className="cta-arrow-box" aria-hidden="true">↗︎</span>
              </span>
            </a>
          </div>
        </div>
      </section>

      <SiteFooter className="home-footer-bottom gestion-uci-footer" />
    </div>
  );
};

export default GestionUCI;

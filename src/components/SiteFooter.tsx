import React from 'react';
import { CONTACT, ORGANIZATION_NAME, ORGANIZATION_SUMMARY } from '../siteInfo';

interface SiteFooterProps {
  /** Clases de la sección; cada página conserva su variante de estilo. */
  className?: string;
}

const SiteFooter: React.FC<SiteFooterProps> = ({ className = 'home-footer-bottom' }) => (
  <footer className={className}>
    <div className="container home-footer-bottom-content">
      <div className="home-footer-col">
        {/* Nombre completo en texto: en la cabecera el descriptor del logo es muy pequeño. */}
        <h4>FUNDETER — {ORGANIZATION_NAME}</h4>
        <p>{ORGANIZATION_SUMMARY}</p>
      </div>
      <div className="home-footer-col">
        <h4>Información de contacto</h4>
        <p>
          ✉️ <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
        </p>
        <p>
          📲<a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
        </p>
        <p>📍 {CONTACT.address}</p>
      </div>
    </div>
  </footer>
);

export default SiteFooter;

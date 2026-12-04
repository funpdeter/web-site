import React, { useEffect } from 'react';
import { usePageTitle } from '../usePageTitle';

const NotFound: React.FC = () => {
  usePageTitle('Página no encontrada');

  // El hosting responde 200 a cualquier ruta de la SPA: pedir a los buscadores
  // que no indexen esta vista y restaurar la directiva al salir.
  useEffect(() => {
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const createdMeta = !robotsMeta;
    const previousContent = robotsMeta?.getAttribute('content') ?? null;

    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }

    robotsMeta.setAttribute('content', 'noindex');

    return () => {
      if (createdMeta) {
        robotsMeta?.remove();
      } else if (previousContent !== null) {
        robotsMeta?.setAttribute('content', previousContent);
      }
    };
  }, []);

  return (
    <div className="not-found">
      <section className="page-hero">
        <div className="page-hero-content">
          <h1>Página no encontrada</h1>
          <p>La dirección que buscas no existe o cambió de ubicación.</p>
          <div className="hero-actions not-found-actions">
            <a href="/" className="cta-button secondary">
              Ir al inicio
            </a>
            <a href="/contactos" className="cta-button secondary">
              Contáctanos
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};

export default NotFound;

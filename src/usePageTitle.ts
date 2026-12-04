import { useEffect } from 'react';
import { DEFAULT_DOCUMENT_TITLE } from './siteInfo';

/**
 * Actualiza el título de la pestaña según la ruta. Sin argumento usa el título institucional.
 */
export function usePageTitle(pageTitle?: string) {
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} | FUNDETER` : DEFAULT_DOCUMENT_TITLE;
  }, [pageTitle]);
}

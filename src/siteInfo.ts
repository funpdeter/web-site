// Datos institucionales compartidos por pies de página y la página de contacto.
// Si cambian, revisar también el JSON-LD y los metadatos de public/index.html.
export const CONTACT = {
  email: 'info@fundeter.org',
  phoneDisplay: '+57 313 744 9160',
  phoneHref: 'tel:+573137449160',
  address:
    'Carrera 66 # 48 - 106 Casa M3 Urbanización San Lorenzo, Santa Marta D.T.C.H. - Colombia.'
};

// WhatsApp: número en formato internacional, solo dígitos.
export const WHATSAPP_NUMBER = '573137449160';

// En computador abre el chat en WhatsApp Web. En celulares WhatsApp Web no funciona
// (redirige a la página de descarga), así que se usa wa.me, que abre la aplicación.
export const getWhatsAppHref = (userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent) =>
  /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(userAgent)
    ? `https://wa.me/${WHATSAPP_NUMBER}`
    : `https://web.whatsapp.com/send?phone=${WHATSAPP_NUMBER}`;

export const ORGANIZATION_NAME = 'Fundación para la Planeación y el Desarrollo Territorial';

export const ORGANIZATION_SUMMARY =
  'Somos una entidad sin ánimo de lucro con sede en Santa Marta - Magdalena, con más de 12 años de trayectoria institucional. Planeamos y transformamos territorios con sentido social.';

export const DEFAULT_DOCUMENT_TITLE =
  'FUNDETER | Fundación para la Planeación y el Desarrollo Territorial';

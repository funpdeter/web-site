import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { normalizeRegion } from './pages/GestionUCI';
import { getWhatsAppHref } from './siteInfo';

type FetchHandler = (url: string, init?: RequestInit) => Promise<Partial<Response>>;

const jsonResponse = (body: unknown, ok = true): Promise<Partial<Response>> =>
  Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });

// Ninguna prueba llega a la red: fetch se sustituye en cada caso.
const mockFetch = (handler: FetchHandler) => {
  const fetchMock = jest.fn((input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init));
  window.fetch = fetchMock as unknown as typeof window.fetch;
  return fetchMock;
};

const renderAt = (path: string) => {
  window.history.pushState({}, '', path);
  return render(<App />);
};

afterEach(() => {
  delete (window as Partial<Window>).fetch;
});

describe('navegación y estructura', () => {
  test('la portada muestra la marca, la navegación principal y los enlaces de contacto', () => {
    renderAt('/');

    expect(screen.getByRole('heading', { level: 1, name: 'FUNDETER' })).toBeInTheDocument();
    expect(document.title).toBe('FUNDETER | Fundación para la Planeación y el Desarrollo Territorial');

    const nav = screen.getByRole('navigation', { name: 'Navegación principal' });
    expect(within(nav).getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Contactos' })).not.toHaveAttribute('aria-current');

    expect(screen.getByRole('link', { name: 'info@fundeter.org' })).toHaveAttribute(
      'href',
      'mailto:info@fundeter.org'
    );
    expect(screen.getByRole('link', { name: '+57 313 744 9160' })).toHaveAttribute('href', 'tel:+573137449160');
  });

  test('ocultar el contenido de portada lo retira también de la navegación por teclado', () => {
    const { container } = renderAt('/');
    const heroContent = container.querySelector('.hero-content');

    expect(heroContent).not.toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar contenido principal' }));
    expect(heroContent).toHaveAttribute('inert');
    expect(heroContent).toHaveAttribute('aria-hidden', 'true');
  });

  test('el botón del menú móvil informa su estado y se cierra con Escape', () => {
    renderAt('/servicios');
    const menuButton = screen.getByRole('button', { name: 'Abrir menú de navegación' });

    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    expect(menuButton).toHaveAccessibleName('Cerrar menú de navegación');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  });

  test('una ruta desconocida muestra la página 404 y pide no indexarla', () => {
    const { unmount } = renderAt('/ruta-que-no-existe');

    expect(screen.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir al inicio' })).toHaveAttribute('href', '/');
    expect(document.title).toBe('Página no encontrada | FUNDETER');
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');

    unmount();
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
  });

  test('cada página interior define su propio título', () => {
    renderAt('/quienes-somos');
    expect(document.title).toBe('¿Quiénes Somos? | FUNDETER');
  });

  test('la cabecera se compacta al bajar y solo vuelve al tamaño completo cerca del inicio', () => {
    const scrollTo = (y: number) => {
      Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true });
      fireEvent.scroll(window);
    };
    const { container } = renderAt('/quienes-somos');
    const header = container.querySelector('header.header');

    try {
      expect(header).not.toHaveClass('is-condensed');
      scrollTo(200);
      expect(header).toHaveClass('is-condensed');
      // Entre los dos umbrales conserva el estado: evita oscilar si el contenido se mueve.
      scrollTo(60);
      expect(header).toHaveClass('is-condensed');
      scrollTo(0);
      expect(header).not.toHaveClass('is-condensed');
      scrollTo(60);
      expect(header).not.toHaveClass('is-condensed');
    } finally {
      scrollTo(0);
    }
  });

  test.each(['/proyectos', '/servicios'])('%s muestra el nombre completo en el pie de página', (path) => {
    renderAt(path);
    expect(
      screen.getByRole('heading', {
        level: 4,
        name: 'FUNDETER — Fundación para la Planeación y el Desarrollo Territorial'
      })
    ).toBeInTheDocument();
  });
});

describe('Gestión internacional (UCI)', () => {
  test('normaliza las regiones que publica el agente sin confundir INTERNACIONAL con Colombia', () => {
    expect(normalizeRegion('INTERNACIONAL')).toBe('Internacional');
    expect(normalizeRegion('COLOMBIA')).toBe('Colombia');
    expect(normalizeRegion('USA')).toBe('USA');
    expect(normalizeRegion('EUROPA')).toBe('Europa');
    expect(normalizeRegion('México')).toBe('México');
    expect(normalizeRegion('')).toBe('Internacional');
  });

  test('la ruta antigua redirige y muestra las oportunidades publicadas', async () => {
    mockFetch((url) =>
      url.includes('uci-opportunity-history.json')
        ? jsonResponse({ hasOpportunities: true, opportunities: [] })
        : jsonResponse({
            hasOpportunities: true,
            opportunities: [
              { id: 'int-1', title: 'Fondo de cooperación', region: 'INTERNACIONAL', url: 'https://example.org/a' },
              { id: 'co-1', title: 'Convocatoria nacional', region: 'COLOMBIA' }
            ]
          })
    );

    renderAt('/gestion-uci');

    expect(window.location.pathname).toBe('/gestion-int');
    expect(document.title).toBe('Gestión Internacional | FUNDETER');

    const internacional = (await screen.findByRole('heading', { name: 'Fondo de cooperación' })).closest('article');
    const nacional = screen.getByRole('heading', { name: 'Convocatoria nacional' }).closest('article');
    expect(within(internacional as HTMLElement).getByText('Internacional')).toBeInTheDocument();
    expect(within(nacional as HTMLElement).getByText('Colombia')).toBeInTheDocument();

    // Colombia se ordena antes que el resto de regiones.
    const titles = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(titles.indexOf('Convocatoria nacional')).toBeLessThan(titles.indexOf('Fondo de cooperación'));
  });

  test('sin oportunidades vigentes muestra un aviso en lugar de convocatorias vencidas', async () => {
    mockFetch(() => jsonResponse({ hasOpportunities: false, opportunities: [] }));

    renderAt('/gestion-int');

    expect(await screen.findByText(/no hay oportunidades vigentes publicadas/i)).toBeInTheDocument();
    expect(screen.queryByText('Tribal Colleges and Universities Program')).not.toBeInTheDocument();
    expect(screen.queryByText('Oportunidad recomendada')).not.toBeInTheDocument();
  });

  test('si falla el listado actual informa el error y conserva el histórico', async () => {
    mockFetch((url) =>
      url.includes('uci-opportunity-history.json')
        ? jsonResponse({
            hasOpportunities: true,
            opportunities: [{ id: 'old-1', title: 'Convocatoria archivada', region: 'COLOMBIA', isArchived: true }]
          })
        : jsonResponse({}, false)
    );

    renderAt('/gestion-int');

    expect(await screen.findByText(/no fue posible cargar las oportunidades/i)).toBeInTheDocument();
    expect(screen.queryByText('Emerging Technologies in Digital Policing')).not.toBeInTheDocument();

    const historyButton = await screen.findByRole('button', { name: 'Ver histórico de convocatorias (1)' });
    expect(historyButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(historyButton);
    expect(screen.getByRole('heading', { name: 'Convocatoria archivada' })).toBeInTheDocument();
  });

  test('muestra las líneas FUNDETER y la fecha de inicio del histórico', async () => {
    const current = {
      id: 'co-1',
      title: 'Formación para jóvenes',
      region: 'COLOMBIA',
      themes: ['Educación y formación', 'Intervención social y comunitaria']
    };
    mockFetch((url) =>
      url.includes('uci-opportunity-history.json')
        ? jsonResponse({ startedOn: '2026-12-04', opportunities: [{ ...current, isArchived: false }] })
        : jsonResponse({ hasOpportunities: true, opportunities: [current] })
    );

    renderAt('/gestion-int');

    const card = (await screen.findByRole('heading', { name: 'Formación para jóvenes' })).closest('article');
    expect(
      within(card as HTMLElement).getByText('Educación y formación · Intervención social y comunitaria')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ver histórico de convocatorias' }));
    expect(await screen.findByText(/Registro acumulado desde el 2026-12-04/)).toBeInTheDocument();
    expect(screen.getByText(/Aún no hay convocatorias archivadas/)).toBeInTheDocument();
  });
});

describe('Proyectos', () => {
  test('el detalle se abre como diálogo, se cierra con Escape y devuelve el foco', () => {
    renderAt('/proyectos');

    const trigger = screen.getAllByRole('button', { name: 'Ver más detalles' })[0];
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName(/ALUNA IA Y SU ESTRATEGIA/);
    expect(screen.getByRole('button', { name: 'Cerrar detalles del proyecto' })).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  test('muestra el estado de cada proyecto y las evidencias del proyecto en la nube de GIDEAM', () => {
    renderAt('/proyectos');

    const cardFor = (title: RegExp) =>
      screen.getByRole('heading', { level: 3, name: title }).closest('.proyecto-card') as HTMLElement;

    expect(within(cardFor(/EDIFICIOS DE LABORATORIOS PARA CTeI/)).getByText('Finalizado')).toBeInTheDocument();

    const cloudCard = cardFor(/ALOJAMIENTO WEB \(HOSTING\)/);
    expect(within(cloudCard).getByText('En Ejecución')).toBeInTheDocument();
    // Solo la descripción del proyecto nuevo va justificada.
    expect(document.querySelectorAll('.proyecto-descripcion-justificada')).toHaveLength(1);
    expect(within(cloudCard).getByText(/^Proyecto de asesoría técnica y científica para el suministro/)).toHaveClass(
      'proyecto-descripcion-justificada'
    );
    expect(within(cloudCard).getByText('Investigación y Desarrollo')).toBeInTheDocument();

    fireEvent.click(within(cloudCard).getByRole('button', { name: 'Ver más detalles' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Asesoría en procesos landing, hosting y cloud computing')).toBeInTheDocument();
    expect(within(dialog).getByText('Divulgación de conocimiento')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('img').map((img) => img.getAttribute('src'))).toEqual([
      '/Proyecto_Cloud_GIDEAM_UM_FUNDETER.webp',
      '/Aliado 2 con fondo.webp'
    ]);
  });
});

describe('Contactos', () => {
  // Texto literal (no la constante) para que la prueba verifique el mensaje publicado.
  const WHATSAPP_TEXT = encodeURIComponent(
    'Hola, FUNDETER. Vi su página web y quisiera más información sobre un proyecto y/o servicio relacionado con...'
  );

  test('la tarjeta de teléfono tiene un botón de WhatsApp que abre WhatsApp Web en computador', () => {
    renderAt('/contactos');

    const button = screen.getByRole('link', { name: 'Escribir por WhatsApp al +57 313 744 9160' });
    expect(button).toHaveAttribute(
      'href',
      `https://web.whatsapp.com/send?phone=573137449160&text=${WHATSAPP_TEXT}`
    );
    expect(button).toHaveAttribute('target', '_blank');
    expect(button).toHaveAttribute('rel', 'noopener noreferrer');
    expect(button.closest('.info-card')).toHaveTextContent('Teléfono');
  });

  test('en celulares el botón de WhatsApp abre la aplicación con el mismo mensaje', () => {
    const appHref = `https://wa.me/573137449160?text=${WHATSAPP_TEXT}`;
    expect(
      getWhatsAppHref('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148')
    ).toBe(appHref);
    expect(
      getWhatsAppHref('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36')
    ).toBe(appHref);
    expect(getWhatsAppHref('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36')).toBe(
      `https://web.whatsapp.com/send?phone=573137449160&text=${WHATSAPP_TEXT}`
    );
  });

  test('envía el formulario a FormSubmit (simulado) y confirma el envío', async () => {
    const fetchMock = mockFetch(() => jsonResponse({ success: 'true' }));

    renderAt('/contactos');

    fireEvent.change(screen.getByLabelText('Nombre completo *'), { target: { value: 'Persona de prueba' } });
    fireEvent.change(screen.getByLabelText('Correo electrónico *'), { target: { value: 'prueba@example.org' } });
    fireEvent.change(screen.getByLabelText('Asunto *'), { target: { value: 'consultoria' } });
    fireEvent.change(screen.getByLabelText('Mensaje *'), { target: { value: 'Mensaje de prueba' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Mensaje enviado correctamente');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://formsubmit.co/ajax/info@fundeter.org');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      nombre: 'Persona de prueba',
      email: 'prueba@example.org',
      telefono: 'No proporcionado',
      asunto: 'consultoria'
    });
  });

  test('muestra un error si el servicio no confirma el envío', async () => {
    mockFetch(() => jsonResponse({ success: 'false' }));

    renderAt('/contactos');

    fireEvent.change(screen.getByLabelText('Nombre completo *'), { target: { value: 'Persona de prueba' } });
    fireEvent.change(screen.getByLabelText('Correo electrónico *'), { target: { value: 'prueba@example.org' } });
    fireEvent.change(screen.getByLabelText('Asunto *'), { target: { value: 'otro' } });
    fireEvent.change(screen.getByLabelText('Mensaje *'), { target: { value: 'Mensaje de prueba' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No fue posible enviar el mensaje');
  });
});

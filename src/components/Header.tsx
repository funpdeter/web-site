import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { playSpacebarClick } from '../audioEffects';
import './Header.css';

interface HeaderProps {
  heroContentVisible: boolean;
  onToggleHeroContent: () => void;
}

const NAV_LINKS = [
  { href: '/', label: 'Inicio' },
  { href: '/quienes-somos', label: '¿Quiénes Somos?' },
  { href: '/proyectos', label: 'Proyectos' },
  { href: '/servicios', label: 'Servicios' },
  { href: '/gestion-int', label: 'Gestión-Int' },
  { href: '/contactos', label: 'Contactos' }
];

// En escritorio la cabecera muestra el logo grande (descriptor legible) al inicio de la
// página y se compacta al bajar. Los dos umbrales distintos evitan que el cambio de
// altura de la cabecera, al mover el contenido, la haga alternar sin parar.
export const CONDENSE_AT_SCROLL_Y = 120;
export const EXPAND_AT_SCROLL_Y = 10;

const Header: React.FC<HeaderProps> = ({ heroContentVisible, onToggleHeroContent }) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCondensed, setIsCondensed] = useState(false);
  const location = useLocation();
  const showHeroToggle = location.pathname === '/';

  useEffect(() => {
    const updateCondensed = () => {
      const scrollY = window.scrollY;
      setIsCondensed((condensed) =>
        condensed ? scrollY > EXPAND_AT_SCROLL_Y : scrollY > CONDENSE_AT_SCROLL_Y
      );
    };

    updateCondensed();
    window.addEventListener('scroll', updateCondensed, { passive: true });
    return () => window.removeEventListener('scroll', updateCondensed);
  }, []);

  const toggleMenu = () => {
    playSpacebarClick();
    setIsMenuOpen(!isMenuOpen);
  };

  useEffect(() => {
    if (!isMenuOpen) {
      return undefined;
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isMenuOpen]);

  return (
    <header className={`header ${isCondensed ? 'is-condensed' : ''}`}>
      <div className="header-container">
        <div className="logo">
          <a href="/" className="logo-link">
            <img
              src="/FUNDETER/FUNDETER/VARIACIONES/1.webp"
              alt="FUNDETER - Ir al inicio"
              className="logo-img"
              width={2250}
              height={655}
              decoding="async"
            />
          </a>
        </div>

        <nav
          id="site-navigation"
          aria-label="Navegación principal"
          className={`nav ${isMenuOpen ? 'nav-open' : ''}`}
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="nav-link"
              aria-current={location.pathname === link.href ? 'page' : undefined}
            >
              {link.label}
            </a>
          ))}
          <div className="paypal-donation">
            <form
              action="https://www.paypal.com/ncp/payment/6AUVVCR8C3J4N"
              method="post"
              target="_blank"
              className="paypal-donation-form"
            >
              <input className="pp-6AUVVCR8C3J4N" type="submit" value="DONACIONES" />
              <img
                className="paypal-cards"
                src="https://www.paypalobjects.com/images/Debit_Credit_APM.svg"
                alt="Tarjetas de débito y crédito aceptadas"
              />
              <section className="paypal-tech">
                Con la tecnología de{' '}
                <img
                  src="https://www.paypalobjects.com/paypal-ui/logos/svg/paypal-wordmark-color.svg"
                  alt="PayPal"
                />
              </section>
            </form>
          </div>
        </nav>

        {showHeroToggle && (
          <button
            type="button"
            className={`hero-content-toggle ${heroContentVisible ? '' : 'is-collapsed'}`}
            aria-label={heroContentVisible ? 'Ocultar contenido principal' : 'Mostrar contenido principal'}
            aria-expanded={heroContentVisible}
            onClick={onToggleHeroContent}
            onMouseEnter={playSpacebarClick}
            onPointerDown={playSpacebarClick}
          >
            <span className="hero-content-toggle-chevron" aria-hidden="true"></span>
          </button>
        )}

        <button
          type="button"
          className="menu-toggle"
          onClick={toggleMenu}
          onPointerDown={playSpacebarClick}
          aria-label={isMenuOpen ? 'Cerrar menú de navegación' : 'Abrir menú de navegación'}
          aria-expanded={isMenuOpen}
          aria-controls="site-navigation"
        >
          <span></span>
          <span></span>
          <span></span>
        </button>
      </div>
    </header>
  );
};

export default Header;

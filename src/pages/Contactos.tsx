import React, { useEffect, useState } from 'react';
import { playSpacebarClick, unlockKeyboardClickAudio } from '../audioEffects';
import SiteFooter from '../components/SiteFooter';
import { CONTACT, getWhatsAppHref } from '../siteInfo';
import { usePageTitle } from '../usePageTitle';
import './Contactos.css';

const Contactos: React.FC = () => {
  usePageTitle('Contactos');
  const [formData, setFormData] = useState({
    nombre: '',
    email: '',
    telefono: '',
    asunto: '',
    mensaje: ''
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    window.addEventListener('pointerdown', unlockKeyboardClickAudio, { once: true });
    window.addEventListener('keydown', unlockKeyboardClickAudio, { once: true });

    return () => {
      window.removeEventListener('pointerdown', unlockKeyboardClickAudio);
      window.removeEventListener('keydown', unlockKeyboardClickAudio);
    };
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitStatus(null);
    setIsSubmitting(true);

    try {
      const response = await fetch('https://formsubmit.co/ajax/info@fundeter.org', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          nombre: formData.nombre,
          email: formData.email,
          telefono: formData.telefono || 'No proporcionado',
          asunto: formData.asunto,
          mensaje: formData.mensaje,
          _subject: `Contacto desde web - ${formData.asunto}`,
          _template: 'table',
          _captcha: 'false'
        })
      });

      if (!response.ok) {
        throw new Error('No se pudo enviar el formulario.');
      }

      const data = await response.json();

      if (data.success !== 'true' && data.success !== true) {
        throw new Error('El servicio de correo no confirmó el envío.');
      }

      setSubmitStatus({
        type: 'success',
        message: 'Mensaje enviado correctamente. Te responderemos pronto.'
      });

      setFormData({
        nombre: '',
        email: '',
        telefono: '',
        asunto: '',
        mensaje: ''
      });
    } catch (error) {
      setSubmitStatus({
        type: 'error',
        message: 'No fue posible enviar el mensaje. Intenta nuevamente en unos minutos.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="contactos">
      <section className="page-hero">
        <div className="page-hero-content">
          <h1>Contáctanos</h1>
          <p>Estamos aquí para escucharte y construir juntos las soluciones que necesitas</p>
        </div>
      </section>

      <section className="contacto-main">
        <div className="container">
          <div className="contacto-grid">
            <div className="contacto-info">
              <h2>Conversemos sobre tu proyecto</h2>
              <p>
                En FUNDETER estamos comprometidos con el desarrollo territorial
                y el fortalecimiento de las comunidades. Contáctanos para conocer
                cómo podemos ayudarte.
              </p>

              <div className="info-cards">
                <div className="info-card">
                  <div className="info-icon">✉️</div>
                  <div className="info-content">
                    <h3>Email</h3>
                    <p>
                      <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
                    </p>
                  </div>
                </div>

                <div className="info-card">
                  <div className="info-icon">📲</div>
                  <div className="info-content">
                    <h3>Teléfono</h3>
                    <p>
                      <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
                    </p>
                  </div>
                  <a
                    className="whatsapp-button"
                    href={getWhatsAppHref()}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Escribir por WhatsApp al ${CONTACT.phoneDisplay}`}
                  >
                    {/* Ícono de WhatsApp de Simple Icons (CC0). */}
                    <svg className="whatsapp-button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                    </svg>
                    <span className="whatsapp-button-text">WhatsApp</span>
                  </a>
                </div>

                <div className="info-card">
                  <div className="info-icon">📍</div>
                  <div className="info-content">
                    <h3>Ubicación</h3>
                    <p>Santa Marta - Magdalena</p>
                    <p>Servicio en todo el territorio nacional</p>
                  </div>
                </div>

                <div className="info-card">
                  <div className="info-icon">🕒</div>
                  <div className="info-content">
                    <h3>Horarios</h3>
                    <p>Lunes a Viernes: 8:00 AM - 6:00 PM</p>
                    <p>Sábados: 9:00 AM - 1:00 PM</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="contacto-form">
              <h2>Envíanos un mensaje</h2>
              <form onSubmit={handleSubmit}>
                <div className="form-group">
                  <label htmlFor="nombre">Nombre completo *</label>
                  <input
                    type="text"
                    id="nombre"
                    name="nombre"
                    autoComplete="name"
                    value={formData.nombre}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="email">Correo electrónico *</label>
                  <input
                    type="email"
                    id="email"
                    name="email"
                    autoComplete="email"
                    value={formData.email}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="telefono">Teléfono</label>
                  <input
                    type="tel"
                    id="telefono"
                    name="telefono"
                    autoComplete="tel"
                    value={formData.telefono}
                    onChange={handleChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="asunto">Asunto *</label>
                  <select
                    id="asunto"
                    name="asunto"
                    value={formData.asunto}
                    onChange={handleChange}
                    required
                  >
                    <option value="">Selecciona un asunto</option>
                    <option value="planeacion">Planeación Territorial</option>
                    <option value="gestion">Gestión de Proyectos</option>
                    <option value="fortalecimiento">Fortalecimiento Institucional</option>
                    <option value="participacion">Participación Ciudadana</option>
                    <option value="desarrollo-rural">Desarrollo Rural</option>
                    <option value="consultoria">Consultoría Especializada</option>
                    <option value="otro">Otro</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="mensaje">Mensaje *</label>
                  <textarea
                    id="mensaje"
                    name="mensaje"
                    rows={5}
                    value={formData.mensaje}
                    onChange={handleChange}
                    placeholder="Cuéntanos sobre tu proyecto o consulta..."
                    required
                  ></textarea>
                </div>

                <button
                  type="submit"
                  className="submit-btn"
                  disabled={isSubmitting}
                  onMouseEnter={playSpacebarClick}
                  onPointerDown={playSpacebarClick}
                >
                  {isSubmitting ? 'Enviando...' : 'Enviar mensaje'}
                </button>
                {submitStatus && (
                  <p
                    className={`form-status ${submitStatus.type}`}
                    role={submitStatus.type === 'error' ? 'alert' : 'status'}
                  >
                    {submitStatus.message}
                  </p>
                )}
              </form>
            </div>
          </div>
        </div>
      </section>

      <section className="colaboracion-section">
        <div className="container">
          <div className="hero-content colaboracion-hero-content">
            <h2>Trabajemos juntos</h2>
            <p>
              Estamos abiertos a establecer alianzas estratégicas con organizaciones
              que compartan nuestro compromiso con el desarrollo territorial sostenible.
            </p>
            <div className="colaboracion-items">
              <div className="colaboracion-item">
                <h3>Entidades Públicas</h3>
                <p>Acompañamos a alcaldías, gobernaciones y entidades públicas en sus procesos de planeación y desarrollo.</p>
              </div>
              <div className="colaboracion-item">
                <h3>Organizaciones Sociales</h3>
                <p>Trabajamos con fundaciones, asociaciones y organizaciones comunitarias en proyectos de impacto social.</p>
              </div>
              <div className="colaboracion-item">
                <h3>Sector Privado</h3>
                <p>Desarrollamos alianzas con empresas comprometidas con la responsabilidad social empresarial.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
};

export default Contactos;

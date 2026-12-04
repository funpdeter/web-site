# UCI-F Agent v2 (Automatizacion de Oportunidades)

Este agente busca convocatorias y oportunidades de cooperacion, las evalua con el perfil y la matriz de elegibilidad de FUNDETER, publica en la web solo las recomendadas, genera documentos de apoyo y notifica por correo.

## Que cambio en la version 2 (diciembre de 2026)

- **Solo publica recomendaciones.** El listado web incluye unicamente oportunidades viables ("Aplicar inmediatamente" o "Aplicar con alianza"). Si ninguna supera la matriz, el listado queda vacio con un mensaje; ya no se rellena con candidatas "No aplicar".
- **Perfil institucional** (`profile.cjs`): ocho lineas tematicas de FUNDETER (planeacion territorial, educacion, TIC e innovacion, agro, energia e infraestructura, ambiente y riesgo, intervencion social, fortalecimiento institucional) con comparacion por palabra completa.
- **Filtros duros** (`eligibility.cjs`): postulante (ESAL colombiana; en Grants.gov se leen los tipos de postulante), territorio (Colombia, America Latina o convocatoria abierta; se descartan las de otros paises), plazo minimo para preparar la propuesta (`UCI_MIN_DAYS_TO_PREPARE`), monto dentro del rango si esta publicado, y exclusion de compras de bienes, obras o logistica.
- **Fuentes con API**, consultadas primero:
  - SECOP II (datos abiertos): procesos publicados, con fechas en hora de Bogota, categorias UNSPSC de servicios afines y enlace publico.
  - Minciencias (plan ACTeI).
  - TED: licitaciones europeas con lugar de ejecucion en Colombia (GIZ, AFD, embajadas).
  - Portal de Financiacion y Licitaciones de la UE (Erasmus+, EuropeAid y otras convocatorias para America Latina).
  - Banco Mundial: avisos de adquisiciones de proyectos en Colombia.
  - Grants.gov: solo convocatorias abiertas a cualquier postulante o a organizaciones extranjeras.
- **Catalogo persistente** (`catalog.cjs`): guarda en el estado las oportunidades viables de las fuentes con API (respaldo si la fuente falla un dia) y las pertinentes de las fuentes de rastreo, que no se vuelven a visitar. Se reevaluan en cada ciclo hasta su cierre.
- **Publicacion diaria e historico** (`publication.cjs`): el listado se fija por dia de Bogota; ciclos posteriores del mismo dia retiran lo vencido y completan cupos. El historico acumula solo lo que llego a publicarse.
- **Robustez**: reintentos ante errores de red y respuestas 429/5xx, informe por fuente en cada ciclo, y pruebas automaticas que el workflow ejecuta antes de publicar.

## Ejecucion

### Pruebas (sin red)

```bash
npm run uci-agent:test
```

### Simulacion

Consulta las fuentes y evalua, pero no envia correo, no genera paquetes ni guarda estado. Escribe el listado, el historico y un informe (`uci-cycle-report.json`, con viables y principales descartadas) en `automation/uci-agent/output/dry-run/`:

```bash
npm run uci-agent:dry-run
```

### Una sola corrida

```bash
npm run uci-agent:once
```

Opciones adicionales de `node automation/uci-agent/index.cjs`:

- `--refresh-today`: recalcula el listado del dia aunque ya exista uno publicado hoy.
- `--reset-history`: reinicia el historico publico con el listado resultante. Usar solo por decision expresa; no borra la deduplicacion.
- `--dry-run --output <carpeta>`: simulacion con salida en otra carpeta.

### Modo recurrente (constante)

```bash
npm run uci-agent:watch
```

### Automatizacion persistente en Windows (Task Scheduler)

```powershell
powershell -ExecutionPolicy Bypass -File automation/uci-agent/register-scheduled-task.ps1 -IntervalHours 6
```

Para eliminar la tarea:

```powershell
powershell -ExecutionPolicy Bypass -File automation/uci-agent/remove-scheduled-task.ps1
```

## Variables de entorno

Copiar `.env.uci-agent.example` y ajustar valores reales:

- `UCI_AGENT_ENABLED=true`
- `UCI_SCAN_INTERVAL_MINUTES=360`
- `UCI_NOTIFY_EMAIL=info@fundeter.org`
- `UCI_MAIL_TRANSPORT=console|smtp|resend`
- `SMTP_*` o `RESEND_*` segun transporte elegido
- `UCI_SOURCE_IDS=secop-ii,ted-europa` (opcional para limitar fuentes)
- `UCI_ALWAYS_INCLUDE_COLOMBIA=true` (siempre incluye fuentes nacionales de Colombia)
- `UCI_MAX_DAYS_AHEAD=180` y `UCI_MIN_DAYS_TO_PREPARE=3`: ventana de fechas limite
- `UCI_MIN_AMOUNT_USD=5000` y `UCI_MAX_AMOUNT_USD=5000000`: rango de monto en USD equivalentes

## Salidas

- Paquetes generados: `automation/uci-agent/output/<anio>/<timestamp>_.../`
  - `01_requisitos_convocatoria.md` (filtros, matriz y lineas de FUNDETER relacionadas)
  - `02_concept_note_fundeter.md`
  - `03_prompt_publicacion_bilingue.md`
- Estado: `automation/uci-agent/state/processed-opportunities.json` con la deduplicacion de notificaciones (`seen`), los ultimos 30 ciclos con informe por fuente (`scans`) y el catalogo de oportunidades abiertas (`catalog`).
- Listado web: `public/uci-opportunity.json` (formato `version: 2`, hasta 10 oportunidades recomendadas, cupos minimos por region cuando hay viables y maximo 4 por fuente).
- Historico web: `public/uci-opportunity-history.json` (`startedOn` indica desde cuando se acumula). Una oportunidad pasa a archivada cuando deja de figurar en el listado diario.

## Nota

En `UCI_MAIL_TRANSPORT=console` el agente no envia correo real; solo registra las oportunidades y genera archivos.

## Automatizacion en GitHub Actions

El repositorio puede ejecutar este agente automaticamente con el workflow
`.github/workflows/uci-agent.yml`.

Resumen del flujo:

1. Corre cada 6 horas en GitHub Actions y tambien permite ejecucion manual.
2. Instala dependencias, ejecuta `npm run uci-agent:test` y, si pasan, `npm run uci-agent:once`.
3. Actualiza `public/uci-opportunity.json` y `public/uci-opportunity-history.json`.
4. Mantiene estado, deduplicacion y catalogo en `automation/uci-agent/state/processed-opportunities.json`.
5. Sube `automation/uci-agent/output/` como artefacto del workflow.
6. Hace commit y push del listado, el historico y el estado.

Configurar en GitHub:

- Variables recomendadas: `UCI_MAIL_TRANSPORT`, `UCI_NOTIFY_EMAIL`, `UCI_SOURCE_IDS`, `UCI_MIN_DAYS_TO_PREPARE`
- Secrets SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- Secrets Resend: `RESEND_API_KEY`, `RESEND_FROM`

Si el sitio en produccion se despliega automaticamente desde este repositorio,
la seccion Gestion-UCI reflejara cada nueva actualizacion tras el push del workflow.

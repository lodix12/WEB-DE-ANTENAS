import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  AntennaRecord,
  EliminacionRecord,
  NovedadRecord,
  OperatorKey,
} from '../../types/antena';
import type { HighlightedAntennaTarget } from '../../types/map';
import type { RedesMuyRuralesDeclaredRealAntennaMatch } from '../../types/redesMuyRurales5g';
import type { UnicoDeclaredRealAntennaMatch } from '../../types/unico5g';
import type { UnicoBackhaulDeclaredMatch } from '../../types/unicoBackhaul';
import { UNICO_BIT_N28, UNICO_BIT_N78 } from '../../hooks/useUnico5gData';
import mapaViewRawSource from '../../views/MapaView.tsx?raw';
import { AntennaInfoCard } from './AntennaInfoCard';
import { OperatorLogo } from './OperatorLogo';

function makeAntenna(
  overrides: Partial<AntennaRecord> &
    Pick<AntennaRecord, 'id' | 'gid' | 'op'>,
): AntennaRecord {
  const defaultOpRawByOp: Record<OperatorKey, string> = {
    movistar: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
    digi: 'DIGI SPAIN TELECOM, S.L.U.',
    orange: 'ORANGE ESPAGNE, S.A.U.',
    vodafone: 'VODAFONE ESPAÑA, S.A.U.',
    otros: 'TELEAST DIGITAL, SL',
  };
  return {
    opRaw: defaultOpRawByOp[overrides.op],
    lat: 40.416775,
    lon: -3.70379,
    dir: 'CL GRAN VIA, 28',
    mun: 'MADRID',
    prov: 'MADRID',
    ...overrides,
  };
}

describe('OperatorLogo — SVG inline offline para las 5 operadoras', () => {
  it('renderiza un SVG inline accesible con tamaño por defecto 36×36, data-testid="operator-logo" y data-operator para cada operadora', () => {
    const operators: OperatorKey[] = [
      'movistar',
      'digi',
      'orange',
      'vodafone',
      'otros',
    ];
    for (const op of operators) {
      const defaultHtml = renderToStaticMarkup(
        createElement(OperatorLogo, { operator: op }),
      );
      expect(defaultHtml).toContain('<svg');
      expect(defaultHtml).toContain('data-testid="operator-logo"');
      expect(defaultHtml).toContain(`data-operator="${op}"`);
      expect(defaultHtml).toContain('aria-hidden="true"');
      expect(defaultHtml).toContain('width="36"');
      expect(defaultHtml).toContain('height="36"');
      expect(defaultHtml).not.toContain('<img');

      const sizedHtml = renderToStaticMarkup(
        createElement(OperatorLogo, { operator: op, size: 22 }),
      );
      expect(sizedHtml).toContain('width="22"');
      expect(sizedHtml).toContain('height="22"');
    }
  });

  it('renderiza el logotipo de Orange como cuadrado sólido #FF7900 con barra horizontal blanca inferior (sin círculo)', () => {
    const orangeSvg = renderToStaticMarkup(
      createElement(OperatorLogo, { operator: 'orange' }),
    );
    expect(orangeSvg).toContain('data-testid="operator-logo"');
    expect(orangeSvg).toContain('data-operator="orange"');
    expect(orangeSvg).toContain('width="36"');
    expect(orangeSvg).toContain('height="36"');
    expect((orangeSvg.match(/<rect\b/g) ?? []).length).toBe(2);
    expect(orangeSvg).toMatch(
      /<rect[^>]*width="28"[^>]*height="28"[^>]*fill="#FF7900"/,
    );
    expect(orangeSvg).toMatch(
      /<rect[^>]*x="4"[^>]*y="20"[^>]*width="20"[^>]*height="4"[^>]*fill="#ffffff"/,
    );
    expect(orangeSvg).not.toContain('<circle');
  });
});

describe('AntennaInfoCard — Contrato UI, frecuencias, badges, multioperador y barra inferior', () => {
  it('no renderiza nada cuando antenna es null', () => {
    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: null,
        onClose: () => {},
      }),
    );
    expect(html).toBe('');
  });

  it('renderiza estación individual, badge Cartel 5G exclusivo, enlaces MINETUR fusionados, dirección, coordenadas y botones de copiar solo icono', () => {
    const cartel5gAntenna = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500555',
      gid: '1500555',
      mergedGids: ['1500555', '01500555'],
      op: 'movistar',
      lat: 43.362344,
      lon: -8.41154,
      dir: 'AV LINARES RIVAS, 12',
      mun: 'A CORUÑA',
      prov: 'A CORUÑA',
      concesiones: [
        { ref: 'MM-2400111', freq: '1805.00 - 1825.00' },
        { ref: 'MM-2500222', freq: '3460.00 - 3600.00' },
      ],
    });

    const cartelHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: cartel5gAntenna,
        allAntenas: [cartel5gAntenna],
        antenasUpdatedAt: '2026-12-07T10:30:00Z',
        isMobileView: true,
        onClose: () => {},
      }),
    );

    // Contenedor raíz, modo móvil fullscreen y botón cerrar (en DOM para paridad CSS responsive)
    expect(cartelHtml).toContain('data-testid="antenna-info-card"');
    expect(cartelHtml).toContain('role="dialog"');
    expect(cartelHtml).toContain('aria-label="Información de la antena"');
    expect(cartelHtml).toContain('data-mobile-fullscreen="true"');
    expect(cartelHtml).toContain('aria-modal="true"');
    expect(cartelHtml).toContain('id="antenna-card-close-btn"');
    expect(cartelHtml).toContain('data-testid="antenna-card-close"');
    expect(cartelHtml).toContain('aria-label="Cerrar ficha de antena"');

    // Cabecera de operadora + logotipo SVG 36×36 (+50 %) + badge Cartel 5G (sin opRaw redundante)
    expect(cartelHtml).toContain('data-testid="operator-name"');
    expect(cartelHtml).toContain('>TELEFÓNICA<');
    expect(cartelHtml).not.toContain('TELEFONICA MOVILES ESPAÑA, S.A.U.');
    expect(cartelHtml).toMatch(
      /<svg[^>]*width="36"[^>]*height="36"[^>]*data-testid="operator-logo"/,
    );
    expect(cartelHtml).toContain('data-testid="cartel-5g-badge"');
    expect(cartelHtml).toContain('>Cartel 5G<');

    // Dirección, coordenadas a 6 decimales + botón copiar solo icono (sin texto "Copiar"/"Copiado")
    expect(cartelHtml).toContain('data-testid="station-address"');
    expect(cartelHtml).toContain('AV LINARES RIVAS, 12 · A CORUÑA (A CORUÑA)');
    expect(cartelHtml).toContain('data-testid="station-coords"');
    expect(cartelHtml).toContain('43.362344, -8.411540');
    expect(cartelHtml).toContain('data-testid="copy-coords-btn"');
    expect(cartelHtml).toContain('aria-label="Copiar coordenadas"');
    expect(cartelHtml).not.toContain('>Copiar<');
    expect(cartelHtml).not.toContain('>Copiado<');
    expect(cartelHtml).toMatch(
      /<button[^>]*data-testid="copy-coords-btn"[^>]*><svg\b[\s\S]*?<\/svg><\/button>/,
    );

    // Todos los códigos fusionados enlazados directamente a MINETUR + un botón copiar individual por cada código
    expect(cartelHtml).toContain('data-testid="station-codes"');
    expect(
      (cartelHtml.match(/data-testid="station-code-link"/g) ?? []).length,
    ).toBe(2);
    expect(
      (cartelHtml.match(/data-testid="copy-code-btn"/g) ?? []).length,
    ).toBe(2);
    expect(cartelHtml).toContain('data-code="1500555"');
    expect(cartelHtml).toContain('aria-label="Copiar código de antena 1500555"');
    expect(cartelHtml).toContain('data-code="01500555"');
    expect(cartelHtml).toContain(
      'aria-label="Copiar código de antena 01500555"',
    );
    expect(cartelHtml).toMatch(
      /<button[^>]*data-testid="copy-code-btn"[^>]*data-code="1500555"[^>]*><svg\b[\s\S]*?<\/svg><\/button>/,
    );
    expect(cartelHtml).toMatch(
      /<button[^>]*data-testid="copy-code-btn"[^>]*data-code="01500555"[^>]*><svg\b[\s\S]*?<\/svg><\/button>/,
    );
    expect(cartelHtml).toContain(
      'href="https://geoportal.minetur.gob.es/VCTEL/detalleEstacion.do?emplazamiento=1500555"',
    );
    expect(cartelHtml).toContain(
      'href="https://geoportal.minetur.gob.es/VCTEL/detalleEstacion.do?emplazamiento=01500555"',
    );
    expect(cartelHtml).toContain('target="_blank"');
    expect(cartelHtml).toContain('rel="noopener noreferrer"');

    // Cero chevrons en filas de frecuencias
    expect(cartelHtml).not.toContain('antenna-card-freq-chevron');
    expect(cartelHtml).not.toContain('lucide-chevron-down');

    // Sin navegación quick-jump para 1 sola operadora
    expect(cartelHtml).not.toContain('data-testid="antenna-card-operator-jump"');

    // Una macro estándar de Telefónica (con 800 MHz además de 1800+3500) NO muestra badge Cartel 5G
    // y renderiza exactamente 1 botón copiar código (estación simple)
    const macroMovistar = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800999',
      gid: '2800999',
      op: 'movistar',
      concesiones: [
        { ref: 'MM-1500001', freq: '791.00 - 801.00' },
        { ref: 'MM-2400111', freq: '1805.00 - 1825.00' },
        { ref: 'MM-2500222', freq: '3460.00 - 3600.00' },
      ],
    });
    const macroHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: macroMovistar,
        isMobileView: false,
        onClose: () => {},
      }),
    );
    expect(macroHtml).toContain('data-mobile-fullscreen="false"');
    expect(macroHtml).not.toContain('aria-modal="true"');
    expect(macroHtml).not.toContain('data-testid="cartel-5g-badge"');
    expect(macroHtml).not.toContain('Cartel 5G');
    expect(
      (macroHtml.match(/data-testid="copy-code-btn"/g) ?? []).length,
    ).toBe(1);
    expect(macroHtml).toContain('data-code="2800999"');
    expect(macroHtml).toContain('aria-label="Copiar código de antena 2800999"');
    expect(macroHtml).not.toContain('antenna-card-freq-chevron');

    // Otra operadora (Orange) con solo 1800+3500 tampoco muestra Cartel 5G y usa el nuevo logo cuadrado #FF7900
    const orangeTwoBands = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 2800998',
      gid: '2800998',
      op: 'orange',
      concesiones: [
        { ref: 'OR-2400111', freq: '1805.00 - 1825.00' },
        { ref: 'OR-2500222', freq: '3460.00 - 3600.00' },
      ],
    });
    const orangeHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: orangeTwoBands,
        onClose: () => {},
      }),
    );
    expect(orangeHtml).not.toContain('data-testid="cartel-5g-badge"');
    expect(orangeHtml).toContain('fill="#FF7900"');
    expect(orangeHtml).toMatch(
      /<svg[^>]*width="36"[^>]*height="36"[^>]*data-testid="operator-logo"[^>]*data-operator="orange"[^>]*><rect[^>]*fill="#FF7900"[^>]*>(?:<\/rect>)?<rect[^>]*fill="#ffffff"[^>]*>(?:<\/rect>)?<\/svg>/,
    );
  });

  it('renderiza tabla de frecuencias: colores por operadora, píldora negra eliminada, +N, orden por año/MHz, 26 GHz, sin etiquetas N78/B3 y panel expandido con 5 etiquetas', () => {
    const station = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 214722',
      gid: '214722',
      mergedGids: ['214722', '0214722'],
      op: 'vodafone',
      concesiones: [
        // 26 GHz (año 2024)
        { ref: 'VF-2409999', freq: '25.70 - 26.70' },
        // 3500 MHz (año 2024 -> debe ordenar antes que 26 GHz en empate de año)
        { ref: 'VF-2400100', freq: '3400.00 - 3490.00' },
        // 1800 MHz con 2 activas + 1 eliminada (espacios internos que deben normalizarse)
        { ref: 'V F -2500568', freq: '1855.00 - 1875.00' },
        { ref: 'VF-2200001', freq: '1855.00 - 1875.00' },
      ],
    });

    const novedades: NovedadRecord[] = [
      {
        id: 'nov-1',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '214722',
        antennaId: station.id,
        codigoBanda: 'VF-2500568',
        frecuencia: '1855.00 - 1875.00 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-11-20T09:15:00Z',
        fecha: '20/11/2026 10:15:00',
      },
      {
        id: 'nov-2',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '214722',
        antennaId: station.id,
        codigoBanda: 'VF-1800055',
        frecuencia: '925.10 - 934.90 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-10-01T08:00:00Z',
        fecha: '01/10/2026 10:00:00',
      },
    ];

    const eliminaciones: EliminacionRecord[] = [
      // Frecuencia 100 % eliminada (año 2018 -> primera fila, píldora negra)
      {
        id: 'elim-only-deleted',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '214722',
        antennaId: station.id,
        codigoBanda: 'VF-1800055',
        frecuencia: '925.10 - 934.90 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-12-03T12:00:00Z',
        fecha: '03/12/2026 13:00:00',
      },
      // Declaración eliminada en una frecuencia que SIGUE activa (1855-1875):
      // su año 2019 debe pasar a ser el oldestYear, +N debe contar las 3 declaraciones (+2),
      // pero la fila sigue activa (color de Vodafone, NO negra)
      {
        id: 'elim-overlap',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '0214722',
        antennaId: 'VODAFONE ESPAÑA, S.A.U. - 0214722',
        codigoBanda: 'VF-1900010',
        frecuencia: '1855.00 - 1875.00',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-12-04T09:00:00Z',
        fecha: '04/12/2026 10:00:00',
      },
      // Reaparecida activa (VF-2500568): DEBE suprimirse de las eliminadas (no inflar +N a +3)
      {
        id: 'elim-reappeared',
        tipo: 'frecuencia',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '214722',
        antennaId: station.id,
        codigoBanda: 'V F -2500568',
        frecuencia: '1855.00 - 1875.00',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-12-01T08:00:00Z',
        fecha: '01/12/2026 09:00:00',
      },
    ];

    // 1. Vista expandida sobre fila mixta (seleccionando índice 1 = VF-2500568) y fila 100 % eliminada
    const expandedHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: station,
        allAntenas: [station],
        antenasUpdatedAt: '2026-12-07T06:00:00Z',
        novedades,
        eliminaciones,
        initialExpandedFreqs: ['925.10 - 934.90', '1855.00 - 1875.00'],
        initialSelectedDeclarationByFreq: { '1855.00 - 1875.00': 1 },
        onClose: () => {},
      }),
    );

    // Color de marca Vodafone y cabecera de 2 columnas (sin chevrons)
    expect(expandedHtml).toContain('--antenna-op-color:#DC2626');
    expect(expandedHtml).toContain('data-testid="frequency-table"');
    expect(expandedHtml).toContain('>Fecha<');
    expect(expandedHtml).toContain('>Frecuencia (MHz)<');
    expect(expandedHtml).not.toContain('antenna-card-freq-chevron');
    expect(expandedHtml).not.toContain('lucide-chevron-down');

    // Prohibido mostrar chips/etiquetas comerciales o columna Bloque
    expect(expandedHtml).not.toContain('>N78<');
    expect(expandedHtml).not.toContain('>B3<');
    expect(expandedHtml).not.toContain('>B8<');
    expect(expandedHtml).not.toContain('>N258<');
    expect(expandedHtml).not.toContain('>Bloque<');

    // Orden exacto de filas: 2018 (925.10) → 2019 (1855.00) → 2024 (3400.00) → 2024 (25.70 GHz)
    const idx925 = expandedHtml.indexOf('data-freq="925.10 - 934.90"');
    const idx1855 = expandedHtml.indexOf('data-freq="1855.00 - 1875.00"');
    const idx3400 = expandedHtml.indexOf('data-freq="3400.00 - 3490.00"');
    const idx26g = expandedHtml.indexOf('data-freq="25.70 - 26.70"');
    expect(idx925).toBeGreaterThan(-1);
    expect(idx1855).toBeGreaterThan(idx925);
    expect(idx3400).toBeGreaterThan(idx1855);
    expect(idx26g).toBeGreaterThan(idx3400);

    // 26 GHz con sufijo explícito "GHz"
    expect(expandedHtml).toContain('>25.70 - 26.70 GHz<');
    expect(expandedHtml).toContain('>3400.00 - 3490.00<');

    // Fila 925.10: 100 % eliminada → data-status="deleted" (píldora negra), año 2018, sin +N
    expect(expandedHtml).toMatch(
      /data-freq="925\.10 - 934\.90"[^>]*data-status="deleted"[^>]*aria-expanded="true"/,
    );

    // Fila 1855.00: activa con solapamiento eliminado → data-status="active", oldestYear=2019, +2 (suprimida la reaparecida)
    expect(expandedHtml).toMatch(
      /data-freq="1855\.00 - 1875\.00"[^>]*data-status="active"[^>]*aria-expanded="true"/,
    );
    const mixedRowSlice = expandedHtml.slice(idx1855, idx3400);
    expect(mixedRowSlice).toContain('>2019<');
    expect(mixedRowSlice).toContain('data-testid="frequency-extra-badge">+2<');
    expect(mixedRowSlice).toContain('data-testid="frequency-detail-panel"');
    expect(mixedRowSlice).toContain('data-testid="declaration-selector-list"');
    // 3 píldoras seleccionables: 2 activas (2022, 2025) + 1 eliminada (2019)
    expect(
      (mixedRowSlice.match(/data-testid="declaration-pill"/g) ?? []).length,
    ).toBe(3);
    expect(mixedRowSlice).toMatch(
      /data-testid="declaration-pill"[^>]*data-status="active"[^>]*aria-pressed="true"[^>]*>2025</,
    );
    expect(mixedRowSlice).toMatch(
      /data-testid="declaration-pill"[^>]*data-status="deleted"[^>]*aria-pressed="false"[^>]*>2019</,
    );

    // 5 etiquetas exactas en español en el panel de detalle (VF-2500568 normalizado sin espacios)
    expect(mixedRowSlice).toContain('>Código de banda:<');
    expect(mixedRowSlice).toContain('data-testid="detail-band-code">VF-2500568<');
    expect(mixedRowSlice).toContain('>Correspondencia antena:<');
    expect(mixedRowSlice).toContain(
      'data-testid="detail-antenna-correspondence">214722, 0214722<',
    );
    expect(mixedRowSlice).toContain('>Primera vez vista:<');
    expect(mixedRowSlice).toContain('data-testid="detail-first-seen">20/11/2026<');
    expect(mixedRowSlice).toContain('>Última vez actualizada:<');
    expect(mixedRowSlice).toContain('data-testid="detail-last-updated">—<');
    expect(mixedRowSlice).toContain('>Última vez vista:<');
    expect(mixedRowSlice).toContain('data-testid="detail-last-seen">07/12/2026<');

    // En la fila eliminada (925.10), "Última vez vista:" muestra la fecha de eliminación manteniendo la etiqueta exacta
    const deletedRowSlice = expandedHtml.slice(idx925, idx1855);
    // Una sola declaración: no se repite la píldora de año en el desplegable
    expect(deletedRowSlice).not.toContain('data-testid="declaration-selector-list"');
    expect(deletedRowSlice).not.toContain('data-testid="declaration-pill"');
    expect(deletedRowSlice).toContain('data-testid="detail-band-code">VF-1800055<');
    expect(deletedRowSlice).toContain('data-testid="detail-first-seen">01/10/2026<');
    expect(deletedRowSlice).toContain('>Última vez vista:<');
    expect(deletedRowSlice).toContain('data-testid="detail-last-seen">03/12/2026<');

    // Filas no expandidas mantienen aria-expanded="false" y no renderizan panel de detalle
    expect(expandedHtml).toMatch(
      /data-freq="3400\.00 - 3490\.00"[^>]*aria-expanded="false"/,
    );
    expect(
      (expandedHtml.match(/data-testid="frequency-detail-panel"/g) ?? []).length,
    ).toBe(2);
  });

  it('soporta estaciones DAS con +62 declaraciones (63 píldoras) sin errores ni truncado', () => {
    const concessions = Array.from({ length: 63 }, (_, idx) => ({
      ref: `OR-${String(18 + (idx % 8)).padStart(2, '0')}${String(idx + 1).padStart(5, '0')}`,
      freq: '1825.00 - 1845.00',
    }));
    const dasStation = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - VALR5333A',
      gid: 'VALR5333A',
      op: 'orange',
      mun: 'VALENCIA',
      prov: 'VALENCIA',
      concesiones: concessions,
    });

    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: dasStation,
        initialExpandedFreqs: ['1825.00 - 1845.00'],
        onClose: () => {},
      }),
    );

    expect(html).toContain('data-testid="frequency-extra-badge">+62<');
    expect(html).toContain('data-testid="declaration-selector-list"');
    expect((html.match(/data-testid="declaration-pill"/g) ?? []).length).toBe(63);
  });

  it('renderiza badges estáticos no clicables de UNICO 5G (Fase 1, Fase 2, Fase 1 y 2), 5G REDES MUY RURALES y UNICO BACKHAUL (coexistiendo y en solitario)', () => {
    const antUnicoBoth = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2801001',
      gid: '2801001',
      op: 'movistar',
      concesiones: [
        { ref: 'MM-2400002', freq: '852.00 - 862.00' },
        { ref: 'MM-2400001', freq: '3460.00 - 3600.00' },
      ],
    });
    const antRmr = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 2801002',
      gid: '2801002',
      op: 'orange',
      lat: 40.41678,
      lon: -3.70379,
      concesiones: [{ ref: 'OR-2500001', freq: '758.00 - 788.00' }],
    });

    const unicoMap = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [
        antUnicoBoth.id,
        {
          antennaId: antUnicoBoth.id,
          op: 'movistar',
          declaredBits: UNICO_BIT_N78,
          fases: [1, 2],
          minDistanceKm: 0.412,
          entries: [],
        },
      ],
    ]);
    const rmrMap = new Map<string, RedesMuyRuralesDeclaredRealAntennaMatch>([
      [
        antRmr.id,
        {
          antennaId: antRmr.id,
          op: 'orange',
          declaredBits: UNICO_BIT_N28,
          minDistanceKm: 0.185,
          entries: [],
        },
      ],
    ]);
    const backhaulMap = new Map<string, UnicoBackhaulDeclaredMatch>([
      [
        antUnicoBoth.id,
        {
          projectId: 'ubh-42',
          op: 'movistar',
          empresa: 'Telefónica de España, S.A.U.',
          distKm: 0.235,
          mun: 'Madrid',
          prov: 'MADRID',
          ccaa: 'Madrid',
        },
      ],
    ]);

    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: antUnicoBoth,
        allAntenas: [antUnicoBoth, antRmr],
        unicoDeclaredById: unicoMap,
        rmrDeclaredById: rmrMap,
        backhaulDeclaredById: backhaulMap,
        onClose: () => {},
      }),
    );

    // Todos los badges son <div> estáticos (nunca <button>, sin aria-expanded)
    expect(html).toMatch(/<div[^>]*data-testid="unico-5g-badge"/);
    expect(html).not.toMatch(/<button[^>]*data-testid="unico-5g-badge"/);
    expect(html).toContain('UNICO 5G · FASE 1 Y 2');
    expect(html).toMatch(/Distancia\s+412\s*m/);

    expect(html).toMatch(/<div[^>]*data-testid="rmr-5g-badge"/);
    expect(html).not.toMatch(/<button[^>]*data-testid="rmr-5g-badge"/);
    expect(html).toContain('5G REDES MUY RURALES');
    expect(html).toMatch(/Distancia\s+185\s*m/);

    expect(html).toMatch(
      /<div[^>]*class="antenna-card-subsidy-badge is-backhaul"[^>]*data-testid="backhaul-badge"/,
    );
    expect(html).not.toMatch(/<button[^>]*data-testid="backhaul-badge"/);
    expect(html).toContain('UNICO BACKHAUL');
    expect(html).toMatch(/Distancia\s+235\s*m/);

    // Estación con únicamente UNICO BACKHAUL (sin UNICO 5G ni RMR)
    const antBackhaulSolo = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 2801099',
      gid: '2801099',
      op: 'orange',
      concesiones: [{ ref: 'OR-1600001', freq: '1855.00 - 1875.00' }],
    });
    const backhaulSoloMap = new Map<string, UnicoBackhaulDeclaredMatch>([
      [
        antBackhaulSolo.id,
        {
          projectId: 'ubh-99',
          op: 'orange',
          empresa: 'Orange (Totem)',
          distKm: 0.088,
          mun: 'Madrid',
          prov: 'MADRID',
          ccaa: 'Madrid',
        },
      ],
    ]);
    const soloHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: antBackhaulSolo,
        allAntenas: [antBackhaulSolo],
        backhaulDeclaredById: backhaulSoloMap,
        onClose: () => {},
      }),
    );
    expect(soloHtml).toMatch(
      /<div[^>]*class="antenna-card-subsidy-badge is-backhaul"[^>]*data-testid="backhaul-badge"/,
    );
    expect(soloHtml).toContain('UNICO BACKHAUL');
    expect(soloHtml).toMatch(/Distancia\s+88\s*m/);
    expect(soloHtml).not.toContain('data-testid="unico-5g-badge"');
    expect(soloHtml).not.toContain('data-testid="rmr-5g-badge"');

    // Sin tarjetas legacy UNICO/RMR
    expect(html).not.toContain('id="station-unico-card"');
    expect(html).not.toContain('id="station-rmr-card"');
  });

  it('apila emplazamientos multioperador (< 18 m) en orden fijo Telefónica → DIGI → Orange → Vodafone → Otros y renderiza quick-jump para >= 3 operadoras', () => {
    const baseLat = 40.416775;
    const baseLon = -3.70379;
    const otrosAnt = makeAntenna({
      id: 'TELEAST DIGITAL, SL - 90005',
      gid: '90005',
      op: 'otros',
      opRaw: 'TELEAST DIGITAL, SL',
      lat: baseLat + 0.00004,
      lon: baseLon,
    });
    const vodafoneAnt = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 90004',
      gid: '90004',
      op: 'vodafone',
      lat: baseLat + 0.00003,
      lon: baseLon,
    });
    const orangeAnt = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 90003',
      gid: '90003',
      op: 'orange',
      lat: baseLat + 0.00002,
      lon: baseLon,
    });
    const digiAnt = makeAntenna({
      id: 'DIGI SPAIN TELECOM, S.L.U. - 90002',
      gid: '90002',
      op: 'digi',
      lat: baseLat + 0.00001,
      lon: baseLon,
    });
    const movistarAnt = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 90001',
      gid: '90001',
      op: 'movistar',
      lat: baseLat,
      lon: baseLon,
    });

    // Pasamos las 5 estaciones en orden inverso y seleccionamos Vodafone como primaria
    const fiveOpHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: vodafoneAnt,
        allAntenas: [otrosAnt, vodafoneAnt, orangeAnt, digiAnt, movistarAnt],
        isMobileView: true,
        onClose: () => {},
      }),
    );

    expect(fiveOpHtml).toContain('>5 operadoras<');
    expect(
      (fiveOpHtml.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(5);

    // Orden fijo estricto en el DOM: movistar → digi → orange → vodafone → otros
    const secMov = fiveOpHtml.indexOf('id="operator-section-movistar"');
    const secDigi = fiveOpHtml.indexOf('id="operator-section-digi"');
    const secOra = fiveOpHtml.indexOf('id="operator-section-orange"');
    const secVf = fiveOpHtml.indexOf('id="operator-section-vodafone"');
    const secOtr = fiveOpHtml.indexOf('id="operator-section-otros"');
    expect(secMov).toBeGreaterThan(-1);
    expect(secDigi).toBeGreaterThan(secMov);
    expect(secOra).toBeGreaterThan(secDigi);
    expect(secVf).toBeGreaterThan(secOra);
    expect(secOtr).toBeGreaterThan(secVf);

    // Nombres de cabecera y colores de marca de las 5 operadoras (incluyendo opRaw para 'otros')
    expect(fiveOpHtml).toContain('>TELEFÓNICA<');
    expect(fiveOpHtml).toContain('>DIGI<');
    expect(fiveOpHtml).toContain('>ORANGE<');
    expect(fiveOpHtml).toContain('>VODAFONE<');
    expect(fiveOpHtml).toContain('>TELEAST DIGITAL, SL<');
    expect(fiveOpHtml).toContain('--antenna-op-color:#0066CC');
    expect(fiveOpHtml).toContain('--antenna-op-color:#7C3AED');
    expect(fiveOpHtml).toContain('--antenna-op-color:#EA580C');
    expect(fiveOpHtml).toContain('--antenna-op-color:#DC2626');
    expect(fiveOpHtml).toContain('--antenna-op-color:#64748B');

    // Quick-jump nav presente para >= 3 operadoras en idéntico orden
    expect(fiveOpHtml).toContain('data-testid="antenna-card-operator-jump"');
    expect(fiveOpHtml).toContain(
      'aria-label="Operadoras en este emplazamiento"',
    );
    const jumpMov = fiveOpHtml.indexOf('data-testid="operator-jump-movistar"');
    const jumpDigi = fiveOpHtml.indexOf('data-testid="operator-jump-digi"');
    const jumpOra = fiveOpHtml.indexOf('data-testid="operator-jump-orange"');
    const jumpVf = fiveOpHtml.indexOf('data-testid="operator-jump-vodafone"');
    const jumpOtr = fiveOpHtml.indexOf('data-testid="operator-jump-otros"');
    expect(jumpMov).toBeGreaterThan(-1);
    expect(jumpDigi).toBeGreaterThan(jumpMov);
    expect(jumpOra).toBeGreaterThan(jumpDigi);
    expect(jumpVf).toBeGreaterThan(jumpOra);
    expect(jumpOtr).toBeGreaterThan(jumpVf);

    // Con 2 operadoras NO aparece la barra quick-jump
    const twoOpHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: movistarAnt,
        allAntenas: [movistarAnt, orangeAnt],
        isMobileView: true,
        onClose: () => {},
      }),
    );
    expect(
      (twoOpHtml.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(2);
    expect(twoOpHtml).not.toContain('data-testid="antenna-card-operator-jump"');
  });

  it('renderiza una única barra inferior de acciones (RESALTAR, MAPA, Street View, Compartir) después de todas las operadoras, sin OSM ni Medir desde aquí', () => {
    const movistarAnt = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2805001',
      gid: '2805001',
      op: 'movistar',
      lat: 40.416775,
      lon: -3.70379,
    });
    const orangeAnt = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 2805002',
      gid: '2805002',
      op: 'orange',
      lat: 40.416775,
      lon: -3.70379,
    });

    // Estado sin resaltar
    const normalHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: movistarAnt,
        allAntenas: [movistarAnt, orangeAnt],
        baseHref: 'https://lodix12.github.io/WEB-DE-ANTENAS/',
        onClose: () => {},
      }),
    );

    expect(
      (normalHtml.match(/data-testid="antenna-card-actions"/g) ?? []).length,
    ).toBe(1);
    const lastSectionEnd = normalHtml.lastIndexOf('</section>');
    const actionsStart = normalHtml.indexOf('data-testid="antenna-card-actions"');
    expect(lastSectionEnd).toBeGreaterThan(-1);
    expect(actionsStart).toBeGreaterThan(lastSectionEnd);

    const actionsHtml = normalHtml.slice(actionsStart);
    expect(actionsHtml).toContain('data-testid="action-resaltar"');
    expect(actionsHtml).toContain('aria-pressed="false"');
    expect(actionsHtml).toContain('>RESALTAR<');
    expect(actionsHtml).toContain('data-testid="action-google-maps"');
    expect(actionsHtml).toContain(
      'href="https://www.google.com/maps/search/?api=1&amp;query=40.416775,-3.70379"',
    );
    expect(actionsHtml).toContain('>MAPA<');
    expect(actionsHtml).toContain('data-testid="action-street-view"');
    expect(actionsHtml).toContain(
      'href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=40.416775,-3.70379"',
    );
    expect(actionsHtml).toContain('>Street View<');
    expect(actionsHtml).toContain('data-testid="action-share"');
    expect(actionsHtml).toContain('>Compartir<');

    // Prohibidos: OpenStreetMap, Medir desde aquí y Co-emplazamiento (< 100 m)
    expect(normalHtml).not.toMatch(/openstreetmap/i);
    expect(normalHtml).not.toMatch(/medir desde aqu[ií]/i);
    expect(normalHtml).not.toMatch(/co-emplazamiento/i);

    // Estado resaltado permanente (incluso cuando el target resaltado es otro miembro del mismo emplazamiento < 18 m)
    const pinnedTarget: HighlightedAntennaTarget = {
      antenna: orangeAnt,
      matchedCode: orangeAnt.gid,
      token: 'pin-orange-1',
      startedAt: 1000,
      expiresAt: null,
      permanent: true,
    };
    const pinnedHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: movistarAnt,
        allAntenas: [movistarAnt, orangeAnt],
        highlightedAntenna: pinnedTarget,
        onClose: () => {},
      }),
    );
    expect(pinnedHtml).toMatch(
      /data-testid="action-resaltar"[^>]*aria-pressed="true"/,
    );
    expect(pinnedHtml).toContain('>QUITAR RESALTADO<');

    // Un resaltado temporal de búsqueda por código NO marca RESALTAR como activo permanente
    const timedTarget: HighlightedAntennaTarget = {
      antenna: movistarAnt,
      matchedCode: movistarAnt.gid,
      token: 'timed-mov-1',
      startedAt: 1000,
      expiresAt: 11000,
      permanent: false,
    };
    const timedHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: movistarAnt,
        allAntenas: [movistarAnt, orangeAnt],
        highlightedAntenna: timedTarget,
        onClose: () => {},
      }),
    );
    expect(timedHtml).toMatch(
      /data-testid="action-resaltar"[^>]*aria-pressed="false"/,
    );
    expect(timedHtml).toContain('>RESALTAR<');
  });

  it('elimina por completo marcadores legacy (.station-drawer, #station-unico-card, #station-rmr-card, StationDetailDrawer) y conecta lazy loading en MapaView', () => {
    const sample = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
      gid: '2800001',
      op: 'movistar',
    });
    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: sample,
        onClose: () => {},
      }),
    );

    expect(html).not.toContain('station-drawer');
    expect(html).not.toContain('drawer-body');
    expect(html).not.toContain('station-unico-card');
    expect(html).not.toContain('station-rmr-card');
    expect(html).not.toContain('integrated-operators-card');

    expect(mapaViewRawSource).toContain('AntennaInfoCard');
    expect(mapaViewRawSource).not.toContain('StationDetailDrawer');
    expect(mapaViewRawSource).toContain('useNovedadesData(');
    expect(mapaViewRawSource).toContain('useEliminacionesData(');
  });

  it('cubre estados vacío/pendiente de concesiones, fallbacks de dirección, UNICO Fase 1/2 individuales, frontera de 3 operadoras y múltiples "otros"', () => {
    const emptyStation = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502140',
      gid: '1502140',
      op: 'movistar',
      dir: '',
      mun: 'CEUTA',
      prov: 'SIN PROVINCIA',
      concesiones: [],
    });
    const pendingStation = makeAntenna({
      id: 'OTRO OPERADOR - 91001',
      gid: '91001',
      op: 'otros',
      opRaw: '',
      dir: '',
      mun: '',
      prov: '',
    });
    const digiStation = makeAntenna({
      id: 'DIGI SPAIN TELECOM, S.L.U. - 91002',
      gid: '91002',
      op: 'digi',
      concesiones: [{ ref: 'DG-2500001', freq: '2640.00 - 2660.00' }],
    });

    const unicoFase1 = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [
        emptyStation.id,
        {
          antennaId: emptyStation.id,
          op: 'movistar',
          declaredBits: UNICO_BIT_N78,
          fases: [1],
          minDistanceKm: 0.05,
          entries: [],
        },
      ],
    ]);
    const unicoFase2 = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [
        emptyStation.id,
        {
          antennaId: emptyStation.id,
          op: 'movistar',
          declaredBits: UNICO_BIT_N28,
          fases: [2],
          minDistanceKm: 1.15,
          entries: [],
        },
      ],
    ]);

    const emptyHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: emptyStation,
        unicoDeclaredById: unicoFase1,
        onClose: () => {},
      }),
    );
    expect(emptyHtml).toContain(
      'Sin concesiones de frecuencia detalladas en la ficha oficial MINETUR.',
    );
    expect(emptyHtml).toContain('data-testid="station-address">CEUTA<');
    expect(emptyHtml).toContain('UNICO 5G · FASE 1');
    expect(emptyHtml).toMatch(/Distancia\s+50\s*m/);

    const fase2Html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: emptyStation,
        unicoDeclaredById: unicoFase2,
        onClose: () => {},
      }),
    );
    expect(fase2Html).toContain('UNICO 5G · FASE 2');
    expect(fase2Html).toMatch(/Distancia\s+1,15\s*km/);

    // 3 operadoras distintas (< 18 m): movistar (macro) + digi + otros → quick-jump visible y orden fijo
    const movistarMacroStation = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502141',
      gid: '1502141',
      op: 'movistar',
      concesiones: [{ ref: 'MM-2400099', freq: '852.00 - 862.00' }],
    });
    const threeOpHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: pendingStation,
        allAntenas: [pendingStation, digiStation, movistarMacroStation],
        onClose: () => {},
      }),
    );
    expect(threeOpHtml).toContain('data-testid="antenna-card-operator-jump"');
    expect(threeOpHtml).toContain('id="operator-section-movistar"');
    expect(threeOpHtml).toContain('id="operator-section-digi"');
    expect(threeOpHtml).toContain('id="operator-section-otros"');
    expect(threeOpHtml).toContain('data-testid="operator-jump-movistar"');
    expect(threeOpHtml).toContain('data-testid="operator-jump-digi"');
    expect(threeOpHtml).toContain('data-testid="operator-jump-otros"');
    expect(threeOpHtml).toContain('>OTROS<');
    expect(threeOpHtml).toContain('Dirección sin especificar');
    expect(threeOpHtml).toContain(
      'Frecuencias pendientes de sincronización incremental desde MINETUR.',
    );
  });

  it('renderiza la insignia "Micro" (data-testid="micro-badge") para Micros individuales, multioperador y concesiones vacías, con exclusión mutua respecto a Cartel 5G, DIGI y Macros', () => {
    const baseLat = 40.4201;
    const baseLon = -3.7021;

    // 1. Micro individual (Orange B7) -> muestra insignia Micro y nunca Cartel 5G
    const singleMicro = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 2890001',
      gid: '2890001',
      op: 'orange',
      lat: baseLat,
      lon: baseLon,
      concesiones: [{ ref: 'OR-2600001', freq: '2640.00 - 2660.00' }],
    });
    const singleMicroHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: singleMicro,
        allAntenas: [singleMicro],
        onClose: () => {},
      }),
    );
    expect(singleMicroHtml).toContain(
      '<span class="antenna-card-micro-badge" data-testid="micro-badge">Micro</span>',
    );
    expect(singleMicroHtml).not.toContain('data-testid="cartel-5g-badge"');

    // 2. Micro multioperador (< 18 m: Movistar B7 + Orange N78+B3 + Vodafone B1+B3+G9)
    //    junto a una Macro cercana (> 0 m, < 18 m): la ficha Micro apila solo las 3 Micros
    //    con insignia "Micro" en cada sección y excluye la Macro
    const microMov = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890010',
      gid: '2890010',
      op: 'movistar',
      lat: baseLat,
      lon: baseLon,
      concesiones: [{ ref: 'MM-2600010', freq: '2620.00 - 2640.00' }],
    });
    const microOra = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 2890011',
      gid: '2890011',
      op: 'orange',
      lat: baseLat + 0.00002,
      lon: baseLon,
      concesiones: [
        { ref: 'OR-2600011A', freq: '3500.00 - 3600.00' },
        { ref: 'OR-2600011B', freq: '1825.00 - 1845.00' },
      ],
    });
    const microVf = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 2890012',
      gid: '2890012',
      op: 'vodafone',
      lat: baseLat + 0.00003,
      lon: baseLon,
      concesiones: [
        { ref: 'VF-2600012A', freq: '2110.00 - 2130.00' },
        { ref: 'VF-2600012B', freq: '1855.00 - 1875.00' },
        { ref: 'VF-2600012C', freq: '925.10 - 934.90' },
      ],
    });
    const colocatedMacro = makeAntenna({
      id: 'TELEAST DIGITAL, SL - 2890099',
      gid: '2890099',
      op: 'otros',
      opRaw: 'TELEAST DIGITAL, SL',
      lat: baseLat + 0.00001,
      lon: baseLon,
      concesiones: [
        { ref: 'OT-2600099A', freq: '791.00 - 801.00' },
        { ref: 'OT-2600099B', freq: '1805.00 - 1825.00' },
      ],
    });

    const multiMicroHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: microOra,
        allAntenas: [microVf, microOra, microMov, colocatedMacro],
        onClose: () => {},
      }),
    );
    expect(
      (multiMicroHtml.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(3);
    expect(
      (multiMicroHtml.match(/data-testid="micro-badge"/g) ?? []).length,
    ).toBe(3);
    expect(multiMicroHtml).not.toContain('data-testid="cartel-5g-badge"');
    expect(multiMicroHtml).not.toContain('2890099');
    expect(multiMicroHtml).toContain('data-testid="antenna-card-operator-jump"');

    // Al seleccionar la Macro cercana (< 18 m, > 0 m), NO absorbe las 3 Micros
    const isolatedMacroHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: colocatedMacro,
        allAntenas: [microVf, microOra, microMov, colocatedMacro],
        onClose: () => {},
      }),
    );
    expect(
      (isolatedMacroHtml.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(1);
    expect(isolatedMacroHtml).not.toContain('data-testid="micro-badge"');
    expect(isolatedMacroHtml).not.toContain('2890010');
    expect(isolatedMacroHtml).not.toContain('2890011');
    expect(isolatedMacroHtml).not.toContain('2890012');

    // 3. Micro escaneada con concesiones: [] (no-DIGI) -> muestra insignia Micro y aviso de concesiones vacías
    const emptyMicro = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 2890020',
      gid: '2890020',
      op: 'vodafone',
      concesiones: [],
    });
    const emptyMicroHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: emptyMicro,
        allAntenas: [emptyMicro],
        onClose: () => {},
      }),
    );
    expect(emptyMicroHtml).toContain('data-testid="micro-badge"');
    expect(emptyMicroHtml).toContain('>Micro<');
    expect(emptyMicroHtml).toContain(
      'Sin concesiones de frecuencia detalladas en la ficha oficial MINETUR.',
    );
    expect(emptyMicroHtml).not.toContain('data-testid="cartel-5g-badge"');

    // 4. DIGI excluida de Micros (incluso con B7 o concesiones vacías)
    const digiB7 = makeAntenna({
      id: 'DIGI SPAIN TELECOM, S.L.U. - 2890030',
      gid: '2890030',
      op: 'digi',
      concesiones: [{ ref: 'DG-2600030', freq: '2640.00 - 2660.00' }],
    });
    const digiHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: digiB7,
        allAntenas: [digiB7],
        onClose: () => {},
      }),
    );
    expect(digiHtml).not.toContain('data-testid="micro-badge"');
    expect(digiHtml).not.toContain('data-testid="cartel-5g-badge"');

    const digiEmpty = makeAntenna({
      id: 'DIGI SPAIN TELECOM, S.L.U. - 2890031',
      gid: '2890031',
      op: 'digi',
      concesiones: [],
    });
    const digiEmptyHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: digiEmpty,
        allAntenas: [digiEmpty],
        onClose: () => {},
      }),
    );
    expect(digiEmptyHtml).not.toContain('data-testid="micro-badge"');
    expect(digiEmptyHtml).not.toContain('data-testid="cartel-5g-badge"');
    expect(digiEmptyHtml).toContain(
      'Sin concesiones de frecuencia detalladas en la ficha oficial MINETUR.',
    );

    // 5. Macro normal (B20 + B3) -> ni Micro ni Cartel 5G
    const macroHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: colocatedMacro,
        allAntenas: [colocatedMacro],
        onClose: () => {},
      }),
    );
    expect(macroHtml).not.toContain('data-testid="micro-badge"');
    expect(macroHtml).not.toContain('data-testid="cartel-5g-badge"');

    // 6. Cartel 5G (Movistar N78+B7) -> solo Cartel 5G, nunca Micro
    const cartel5g = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890040',
      gid: '2890040',
      op: 'movistar',
      concesiones: [
        { ref: 'MM-2600040A', freq: '2620.00 - 2640.00' },
        { ref: 'MM-2600040B', freq: '3460.00 - 3600.00' },
      ],
    });
    const cartelHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: cartel5g,
        allAntenas: [cartel5g],
        onClose: () => {},
      }),
    );
    expect(cartelHtml).toContain('data-testid="cartel-5g-badge"');
    expect(cartelHtml).toContain('>Cartel 5G<');
    expect(cartelHtml).not.toContain('data-testid="micro-badge"');
  });

  it('renderiza el mini-bloque de AntenasMóviles.es antes de la primera sección de operadora con ambos enlaces seguros y sin imágenes ni OpenStreetMap', () => {
    const station = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2805866',
      gid: '2805866',
      op: 'movistar',
      lat: 40.416775,
      lon: -3.70379,
      concesiones: [{ ref: 'MM-2400111', freq: '1805.00 - 1825.00' }],
    });

    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: station,
        allAntenas: [station],
        onClose: () => {},
      }),
    );

    const scrollStart = html.indexOf('class="antenna-card-scroll"');
    const externalCardStart = html.indexOf('data-testid="antenasmoviles-card"');
    const firstOperatorSection = html.indexOf('data-testid="operator-section"');
    const actionsStart = html.indexOf('data-testid="antenna-card-actions"');

    expect(scrollStart).toBeGreaterThan(-1);
    expect(externalCardStart).toBeGreaterThan(scrollStart);
    expect(firstOperatorSection).toBeGreaterThan(externalCardStart);
    expect(actionsStart).toBeGreaterThan(firstOperatorSection);

    const cardSlice = html.slice(externalCardStart, firstOperatorSection);
    expect(cardSlice).toContain('>AntenasMóviles.es<');
    expect(cardSlice).toContain('>Enlace externo<');
    expect(cardSlice).toContain('class="antenna-card-external-actions"');
    expect(cardSlice).not.toContain('antenna-card-external-actions is-single');

    expect(cardSlice).toMatch(
      /<a[^>]*href="https:\/\/beta\.antenasmoviles\.es\/\?sitio=2805866"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*class="antenna-card-external-btn antenna-card-external-btn-primary"[^>]*data-testid="action-antenasmoviles-beta"[^>]*data-site-code="2805866"[^>]*title="Abrir ficha y fotos de la estación 2805866 en beta\.antenasmoviles\.es"[^>]*><svg\b[\s\S]*?<\/svg><span>Ficha y fotos \(Beta\)<\/span><\/a>/,
    );
    expect(cardSlice).toMatch(
      /<a[^>]*href="https:\/\/antenasmoviles\.es\/#19\/40\.416775\/-3\.70379"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*class="antenna-card-external-btn antenna-card-external-btn-secondary"[^>]*data-testid="action-antenasmoviles-map"[^>]*title="Centrar esta ubicación en el mapa estable de antenasmoviles\.es"[^>]*><svg\b[\s\S]*?<\/svg><span>Mapa estable<\/span><\/a>/,
    );

    // Cero etiquetas <img> y cero referencias a OpenStreetMap
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/openstreetmap/i);
  });

  it('elige el código alfanumérico sin colisiones (MADR0406A) en emplazamientos compartidos con código Movistar propenso a colisión (000013)', () => {
    const movistarCollisionProne = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 000013',
      gid: '000013',
      op: 'movistar',
      lat: 40.4205,
      lon: -3.7055,
      concesiones: [{ ref: 'MM-2400013', freq: '791.00 - 801.00' }],
    });
    const orangeAlphanumeric = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - MADR0406A',
      gid: 'MADR0406A',
      op: 'orange',
      lat: 40.4205,
      lon: -3.7055,
      concesiones: [
        { ref: 'OR-2400405', freq: '801.00 - 811.00' },
        { ref: 'OR-2400406', freq: '1825.00 - 1845.00' },
      ],
    });

    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: movistarCollisionProne,
        allAntenas: [movistarCollisionProne, orangeAlphanumeric],
        onClose: () => {},
      }),
    );

    const externalCardStart = html.indexOf('data-testid="antenasmoviles-card"');
    const firstOperatorSection = html.indexOf('data-testid="operator-section"');
    expect(externalCardStart).toBeGreaterThan(-1);
    expect(firstOperatorSection).toBeGreaterThan(externalCardStart);
    expect(
      (html.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(2);

    expect(html).toContain(
      'href="https://beta.antenasmoviles.es/?sitio=MADR0406A"',
    );
    expect(html).toContain('data-site-code="MADR0406A"');
    expect(html).toContain(
      'title="Abrir ficha y fotos de la estación MADR0406A en beta.antenasmoviles.es"',
    );
    expect(html).toContain(
      'href="https://antenasmoviles.es/#19/40.4205/-3.7055"',
    );
    expect(html).not.toContain('?sitio=000013');
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/openstreetmap/i);
  });

  it('renderiza el mini-bloque de AntenasMóviles.es en Micro-antenas y usa modo de un solo botón (is-single) cuando falta gid', () => {
    // 1. Micro-antena individual con gid válido: muestra ambos enlaces y la insignia Micro
    const microStation = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 2890123',
      gid: '2890123',
      op: 'orange',
      lat: 40.4312,
      lon: -3.6914,
      concesiones: [{ ref: 'OR-2600123', freq: '2640.00 - 2660.00' }],
    });

    const microHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: microStation,
        allAntenas: [microStation],
        onClose: () => {},
      }),
    );

    const microExternalIdx = microHtml.indexOf(
      'data-testid="antenasmoviles-card"',
    );
    const microSectionIdx = microHtml.indexOf('data-testid="operator-section"');
    expect(microExternalIdx).toBeGreaterThan(-1);
    expect(microSectionIdx).toBeGreaterThan(microExternalIdx);
    expect(microHtml).toContain('data-testid="micro-badge"');
    expect(microHtml).toContain('data-testid="action-antenasmoviles-beta"');
    expect(microHtml).toContain(
      'href="https://beta.antenasmoviles.es/?sitio=2890123"',
    );
    expect(microHtml).toContain('data-site-code="2890123"');
    expect(microHtml).toContain('data-testid="action-antenasmoviles-map"');
    expect(microHtml).toContain(
      'href="https://antenasmoviles.es/#19/40.4312/-3.6914"',
    );
    expect(microHtml).not.toContain('antenna-card-external-actions is-single');
    expect(microHtml).not.toContain('<img');
    expect(microHtml).not.toMatch(/openstreetmap/i);

    // 2. Estación sin gid pero con coordenadas válidas: solo "Mapa estable" en contenedor .is-single
    const missingGidStation = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - sin-gid',
      gid: '',
      op: 'vodafone',
      lat: 41.3874,
      lon: 2.1686,
      concesiones: [{ ref: 'VF-2500001', freq: '1855.00 - 1875.00' }],
    });

    const singleLinkHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: missingGidStation,
        allAntenas: [missingGidStation],
        onClose: () => {},
      }),
    );

    expect(singleLinkHtml).toContain('data-testid="antenasmoviles-card"');
    expect(singleLinkHtml).toContain(
      'class="antenna-card-external-actions is-single"',
    );
    expect(singleLinkHtml).not.toContain(
      'data-testid="action-antenasmoviles-beta"',
    );
    expect(singleLinkHtml).toContain('data-testid="action-antenasmoviles-map"');
    expect(singleLinkHtml).toContain(
      'href="https://antenasmoviles.es/#19/41.3874/2.1686"',
    );
    expect(singleLinkHtml).toContain('>Mapa estable<');
    expect(singleLinkHtml).not.toContain('<img');
    expect(singleLinkHtml).not.toMatch(/openstreetmap/i);

    // 3. Sin gid ni coordenadas finitas: el mini-bloque se oculta por completo
    const noLinksStation = makeAntenna({
      id: 'OTRO OPERADOR - sin-enlaces',
      gid: '',
      op: 'otros',
      lat: Number.NaN,
      lon: Number.NaN,
    });
    const noLinksHtml = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: noLinksStation,
        allAntenas: [noLinksStation],
        onClose: () => {},
      }),
    );
    expect(noLinksHtml).not.toContain('data-testid="antenasmoviles-card"');
    expect(noLinksHtml).not.toContain('<img');
    expect(noLinksHtml).not.toMatch(/openstreetmap/i);
  });

  it('renderiza una antena eliminada (modo cementerio) con insignia negra Eliminada, fecha, píldoras negras desplegables, enlace MINETUR, AntenasMóviles.es y sin falsos badges Micro/Cartel/subvenciones', () => {
    const eliminatedMovistar = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 3800418',
      gid: '3800418',
      op: 'movistar',
      lat: 28.463629,
      lon: -16.251847,
      dir: '',
      mun: 'SANTA CRUZ DE TENERIFE',
      prov: 'SANTA CRUZ DE TENERIFE',
      concesiones: [],
      bandas: ['1800 MHz', '3500 MHz'],
      frecuencias: ['1805.10 - 1825.10', '3460.00 - 3600.00'],
      eliminated: true,
      eliminatedFecha: '03/12/2026 00:25:10',
      eliminatedScannedAt: '2026-12-02T23:25:10Z',
    });

    const novedades: NovedadRecord[] = [
      {
        id: 'nov-elim-1',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '3800418',
        antennaId: eliminatedMovistar.id,
        codigoBanda: 'T F -1900101',
        frecuencia: '1805.10 - 1825.10 MHz',
        ubicacion: 'SANTA CRUZ DE TENERIFE',
        prov: 'SANTA CRUZ DE TENERIFE',
        scannedAt: '2026-11-15T10:00:00Z',
        fecha: '15/11/2026 11:00:00',
      },
    ];

    const eliminaciones: EliminacionRecord[] = [
      {
        id: 'elim-ant-3800418',
        tipo: 'antena',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '3800418',
        antennaId: eliminatedMovistar.id,
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'SANTA CRUZ DE TENERIFE',
        prov: 'SANTA CRUZ DE TENERIFE',
        lat: 28.463629,
        lon: -16.251847,
        scannedAt: '2026-12-02T23:25:10Z',
        fecha: '03/12/2026 00:25:10',
        stillExistsInCensus: false,
      },
      {
        id: 'elim-freq-1',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '3800418',
        antennaId: eliminatedMovistar.id,
        codigoBanda: 'T F -1900101',
        frecuencia: '1805.10 - 1825.10 MHz',
        ubicacion: 'SANTA CRUZ DE TENERIFE',
        prov: 'SANTA CRUZ DE TENERIFE',
        scannedAt: '2026-12-01T23:20:00Z',
        fecha: '02/12/2026 00:20:00',
        stillExistsInCensus: false,
      },
      {
        id: 'elim-freq-2',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '3800418',
        antennaId: eliminatedMovistar.id,
        codigoBanda: 'T F -2400202',
        frecuencia: '3460.00 - 3600.00 MHz',
        ubicacion: 'SANTA CRUZ DE TENERIFE',
        prov: 'SANTA CRUZ DE TENERIFE',
        scannedAt: '2026-12-02T23:25:10Z',
        fecha: '03/12/2026 00:25:10',
        stillExistsInCensus: false,
      },
    ];

    const unicoMap = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [
        eliminatedMovistar.id,
        {
          antennaId: eliminatedMovistar.id,
          op: 'movistar',
          declaredBits: UNICO_BIT_N78,
          fases: [1],
          minDistanceKm: 0.05,
          entries: [],
        },
      ],
    ]);
    const rmrMap = new Map<string, RedesMuyRuralesDeclaredRealAntennaMatch>([
      [
        eliminatedMovistar.id,
        {
          antennaId: eliminatedMovistar.id,
          op: 'movistar',
          declaredBits: UNICO_BIT_N28,
          minDistanceKm: 0.04,
          entries: [],
        },
      ],
    ]);

    const backhaulMap = new Map<string, UnicoBackhaulDeclaredMatch>([
      [
        eliminatedMovistar.id,
        {
          projectId: 'ubh-elim-1',
          op: 'movistar',
          empresa: 'Telefónica de España, S.A.U.',
          distKm: 0.03,
          mun: 'Santa Cruz de Tenerife',
          prov: 'SANTA CRUZ DE TENERIFE',
          ccaa: 'Canarias',
        },
      ],
    ]);

    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: eliminatedMovistar,
        allAntenas: [eliminatedMovistar],
        novedades,
        eliminaciones,
        unicoDeclaredById: unicoMap,
        rmrDeclaredById: rmrMap,
        backhaulDeclaredById: backhaulMap,
        baseHref: 'https://lodix12.github.io/WEB-DE-ANTENAS/',
        initialExpandedFreqs: ['1805.10 - 1825.10'],
        onClose: () => {},
      }),
    );

    // Insignia negra Eliminada + fecha de eliminación
    expect(html).toContain(
      '<span class="antenna-card-eliminated-badge" data-testid="eliminated-badge">Eliminada</span>',
    );
    expect(html).toContain('>Eliminada:<');
    expect(html).toContain('data-testid="station-eliminated-date">03/12/2026<');

    // Prohibido mostrar Micro, Cartel 5G, UNICO 5G, 5G RMR o UNICO BACKHAUL en antenas eliminadas / modo cementerio
    expect(html).not.toContain('data-testid="micro-badge"');
    expect(html).not.toContain('data-testid="cartel-5g-badge"');
    expect(html).not.toContain('data-testid="unico-5g-badge"');
    expect(html).not.toContain('data-testid="rmr-5g-badge"');
    expect(html).not.toContain('data-testid="backhaul-badge"');
    expect(mapaViewRawSource).toContain(
      'cemeteryMode ? undefined : backhaulDeclaredRealAntennasById',
    );

    // Dirección sin calle, coordenadas, código clicable a MINETUR + copiar
    expect(html).toContain(
      'data-testid="station-address">SANTA CRUZ DE TENERIFE (SANTA CRUZ DE TENERIFE)<',
    );
    expect(html).toContain('data-testid="station-coords">28.463629, -16.251847<');
    expect(html).toContain('data-testid="copy-coords-btn"');
    expect(html).toContain('data-testid="station-code-link"');
    expect(html).toContain(
      'href="https://geoportal.minetur.gob.es/VCTEL/detalleEstacion.do?emplazamiento=3800418"',
    );
    expect(html).toContain('data-testid="copy-code-btn"');

    // Bloque AntenasMóviles.es y barra inferior completa
    expect(html).toContain('data-testid="antenasmoviles-card"');
    expect(html).toContain(
      'href="https://beta.antenasmoviles.es/?sitio=3800418"',
    );
    expect(html).toContain(
      'href="https://antenasmoviles.es/#19/28.463629/-16.251847"',
    );
    expect(html).toContain('data-testid="action-resaltar"');
    expect(html).toContain('data-testid="action-google-maps"');
    expect(html).toContain('data-testid="action-street-view"');
    expect(html).toContain('data-testid="action-share"');

    // Todas las frecuencias como píldoras negras eliminadas + panel desplegable con 5 campos
    expect(html).toMatch(
      /data-freq="1805\.10 - 1825\.10"[^>]*data-status="deleted"[^>]*aria-expanded="true"/,
    );
    expect(html).toMatch(
      /data-freq="3460\.00 - 3600\.00"[^>]*data-status="deleted"[^>]*aria-expanded="false"/,
    );
    expect(html).not.toContain('data-status="active"');
    expect(html).toContain('data-testid="detail-band-code">TF-1900101<');
    expect(html).toContain(
      'data-testid="detail-antenna-correspondence">3800418<',
    );
    expect(html).toContain('data-testid="detail-first-seen">15/11/2026<');
    expect(html).toContain('data-testid="detail-last-updated">—<');
    expect(html).toContain('data-testid="detail-last-seen">02/12/2026<');
  });

  it('apila limpiamente un emplazamiento multioperador eliminado (DIGI + Movistar en mismas coordenadas) sin badges Micro', () => {
    const sharedLat = 40.368736;
    const sharedLon = -3.714533;
    const elimDigi = makeAntenna({
      id: 'DS MOBILE NETWORKS, S.L. - 2800240',
      gid: '2800240',
      op: 'digi',
      opRaw: 'DS MOBILE NETWORKS, S.L.',
      lat: sharedLat,
      lon: sharedLon,
      dir: '',
      mun: 'MADRID',
      prov: 'MADRID',
      concesiones: [],
      eliminated: true,
      eliminatedFecha: '11/12/2026 00:28:13',
      eliminatedScannedAt: '2026-12-10T23:28:13Z',
    });
    const elimMovistar = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800240',
      gid: '2800240',
      op: 'movistar',
      lat: sharedLat,
      lon: sharedLon,
      dir: '',
      mun: 'MADRID',
      prov: 'MADRID',
      concesiones: [],
      eliminated: true,
      eliminatedFecha: '11/12/2026 00:28:13',
      eliminatedScannedAt: '2026-12-10T23:28:13Z',
    });

    const eliminaciones: EliminacionRecord[] = [
      {
        id: 'elim-mov-ant',
        tipo: 'antena',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800240',
        antennaId: elimMovistar.id,
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        lat: sharedLat,
        lon: sharedLon,
        scannedAt: '2026-12-10T23:28:13Z',
        fecha: '11/12/2026 00:28:13',
        stillExistsInCensus: false,
      },
      {
        id: 'elim-mov-f1',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800240',
        antennaId: elimMovistar.id,
        codigoBanda: 'MM-0900111',
        frecuencia: '935.10 - 949.90 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-12-10T23:28:13Z',
        fecha: '11/12/2026 00:28:13',
        stillExistsInCensus: false,
      },
      {
        id: 'elim-digi-ant',
        tipo: 'antena',
        op: 'digi',
        opRaw: 'DS MOBILE NETWORKS, S.L.',
        codigo: '2800240',
        antennaId: elimDigi.id,
        codigoBanda: '',
        frecuencia: '',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        lat: sharedLat,
        lon: sharedLon,
        scannedAt: '2026-12-10T23:28:13Z',
        fecha: '11/12/2026 00:28:13',
        stillExistsInCensus: false,
      },
      {
        id: 'elim-digi-f1',
        tipo: 'frecuencia',
        op: 'digi',
        opRaw: 'DS MOBILE NETWORKS, S.L.',
        codigo: '2800240',
        antennaId: elimDigi.id,
        codigoBanda: 'DG-2500555',
        frecuencia: '2640.00 - 2660.00 MHz',
        ubicacion: 'MADRID',
        prov: 'MADRID',
        scannedAt: '2026-12-10T23:28:13Z',
        fecha: '11/12/2026 00:28:13',
        stillExistsInCensus: false,
      },
    ];

    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: elimDigi,
        allAntenas: [elimDigi, elimMovistar],
        eliminaciones,
        onClose: () => {},
      }),
    );

    expect(html).toContain('>2 operadoras<');
    expect(
      (html.match(/data-testid="operator-section"/g) ?? []).length,
    ).toBe(2);
    expect(
      (html.match(/data-testid="eliminated-badge"/g) ?? []).length,
    ).toBe(2);
    expect(
      (html.match(/data-testid="station-eliminated-date"/g) ?? []).length,
    ).toBe(2);
    expect(html).not.toContain('data-testid="micro-badge"');
    expect(html).not.toContain('data-testid="cartel-5g-badge"');

    // Orden fijo: movistar → digi
    const idxMov = html.indexOf('id="operator-section-movistar"');
    const idxDigi = html.indexOf('id="operator-section-digi"');
    expect(idxMov).toBeGreaterThan(-1);
    expect(idxDigi).toBeGreaterThan(idxMov);

    const movSlice = html.slice(idxMov, idxDigi);
    const digiSlice = html.slice(idxDigi);
    expect(movSlice).toContain('data-freq="935.10 - 949.90"');
    expect(movSlice).not.toContain('data-freq="2640.00 - 2660.00"');
    expect(digiSlice).toContain('data-freq="2640.00 - 2660.00"');
    expect(digiSlice).not.toContain('data-freq="935.10 - 949.90"');
  });

  it('muestra el mensaje vacío específico para antenas eliminadas sin frecuencias históricas registradas', () => {
    const emptyEliminated = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 9990001',
      gid: '9990001',
      op: 'vodafone',
      dir: '',
      mun: 'BILBAO',
      prov: 'BIZKAIA',
      concesiones: [],
      eliminated: true,
    });

    const html = renderToStaticMarkup(
      createElement(AntennaInfoCard, {
        antenna: emptyEliminated,
        allAntenas: [emptyEliminated],
        eliminaciones: [],
        onClose: () => {},
      }),
    );

    expect(html).toContain('data-testid="eliminated-badge"');
    expect(html).not.toContain('data-testid="station-eliminated-date"');
    expect(html).not.toContain('data-testid="micro-badge"');
    expect(html).toContain(
      'Sin frecuencias históricas registradas para esta antena eliminada.',
    );
    expect(html).not.toContain(
      'Sin concesiones de frecuencia detalladas en la ficha oficial MINETUR.',
    );
    expect(html).not.toContain(
      'Frecuencias pendientes de sincronización incremental desde MINETUR.',
    );
  });

  it('no muestra N78 ni N78+ en la sección de DIGI cuando comparte emplazamiento (< 18 m) con una antena Movistar con N78', () => {
    const sharedLat = 40.416775;
    const sharedLon = -3.70379;
    const movistarN78 = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2806035',
      gid: '2806035',
      op: 'movistar',
      lat: sharedLat,
      lon: sharedLon,
      concesiones: [
        { ref: 'M M -2500800', freq: '852.00 - 862.00' },
        { ref: 'M M -2503500', freq: '3460.00 - 3600.00' },
      ],
    });
    const digiAnt = makeAntenna({
      id: 'DS MOBILE NETWORKS, S.L. - 2806035',
      gid: '2806035',
      op: 'digi',
      opRaw: 'DS MOBILE NETWORKS, S.L.',
      lat: sharedLat + 0.00005, // ~5.5 m (< 18 m)
      lon: sharedLon,
      concesiones: [
        { ref: 'DG-2501800', freq: '1845.10 - 1855.10' },
        { ref: 'DG-2502100', freq: '2110.00 - 2120.00' },
      ],
    });

    for (const selected of [digiAnt, movistarN78]) {
      const html = renderToStaticMarkup(
        createElement(AntennaInfoCard, {
          antenna: selected,
          allAntenas: [movistarN78, digiAnt],
          onClose: () => {},
        }),
      );

      expect(html).toContain('>2 operadoras<');
      const idxMov = html.indexOf('id="operator-section-movistar"');
      const idxDigi = html.indexOf('id="operator-section-digi"');
      expect(idxMov).toBeGreaterThan(-1);
      expect(idxDigi).toBeGreaterThan(idxMov);

      const movSlice = html.slice(idxMov, idxDigi);
      const digiSectionEnd = html.indexOf('</section>', idxDigi);
      expect(digiSectionEnd).toBeGreaterThan(idxDigi);
      const digiSlice = html.slice(idxDigi, digiSectionEnd);

      expect(movSlice).toContain('data-freq="3460.00 - 3600.00"');
      expect(movSlice).not.toContain('>N78<');
      expect(movSlice).not.toContain('>N78+<');

      expect(digiSlice).toContain('data-freq="1845.10 - 1855.10"');
      expect(digiSlice).toContain('data-freq="2110.00 - 2120.00"');
      expect(digiSlice).not.toContain('data-freq="3460.00 - 3600.00"');
      expect(digiSlice).not.toContain('N78');
      expect(digiSlice).not.toContain('N78+');
      expect(digiSlice).not.toContain('3460.00');
      expect(digiSlice).not.toContain('3500');
    }
  });
});




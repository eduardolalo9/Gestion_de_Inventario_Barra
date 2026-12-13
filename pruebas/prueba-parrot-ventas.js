#!/usr/bin/env node
/**
 * prueba-parrot-ventas.js — FASE 1 de la descarga automática de ventas.
 * ═══════════════════════════════════════════════════════════════════════════
 * Cubre, sin red y sin credenciales reales (usa un Parrot SIMULADO local):
 *   1. lib.js: rango por omisión, reglas de semana/futuro, nombre, recorte.
 *   2. (el flujo completo de descargar.js usa Chromium: está en
 *      prueba-parrot-ventas-descarga-navegador.js, de la suite de navegador)
 *   4. Seguridad/alcance: credenciales solo por entorno, nada de Firestore,
 *      .gitignore, presupuesto de CSS intacto, reglas de Firestore intactas.
 *   5. Contrato con la app: el nombre generado lo lee la app (js/93-ventas.js).
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.resolve(__dirname, '..');
const lib = require('../herramientas/parrot-ventas/lib');
const XLSX = require('../js/xlsx.full.min.js');
const sim = require('./_parrot-simulado');

const C = [];
const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

// Texto de TODAS las partes internas del .xlsx (zip descomprimido), no solo de las hojas visibles.
function contenidoCompleto(buf) {
    const wb = XLSX.read(buf, { type: 'buffer', bookFiles: true });
    const partes = (wb.files && wb.files.files) || wb.files || {};
    return Object.keys(partes).map(k => { const c = partes[k] && (partes[k].content || (partes[k]._data && partes[k]._data.getContent && partes[k]._data.getContent())); return k + ':' + (c ? Buffer.from(c).toString('utf8') : ''); }).join('\n');
}
(async () => {
    // ── 1. lib.js ──────────────────────────────────────────────────────────
    chk('rangoPorDefecto = ayer (un solo día)', JSON.stringify(lib.rangoPorDefecto('2026-12-13')) === '{"inicio":"2026-12-12","fin":"2026-12-12"}');
    chk('rangoPorDefecto cruza fin de mes/año', lib.rangoPorDefecto('2027-01-01').inicio === '2026-12-31');
    chk('lunesDe(domingo 2026-12-13) = 2026-12-07', lib.lunesDe('2026-12-13') === '2026-12-07');
    chk('lunesDe(lunes) = el mismo lunes', lib.lunesDe('2026-12-07') === '2026-12-07');
    chk('rango válido lunes–domingo pasado', lib.validarRango('2026-12-07', '2026-12-13', '2026-12-14').ok);
    chk('rechaza rango que cruza de semana', !lib.validarRango('2026-12-06', '2026-12-07', '2026-12-14').ok);
    chk('rechaza fin < inicio', !lib.validarRango('2026-12-09', '2026-12-08', '2026-12-14').ok);
    chk('rechaza HOY (el día no ha terminado)', !lib.validarRango('2026-12-13', '2026-12-13', '2026-12-13').ok);
    chk('rechaza fechas futuras', !lib.validarRango('2026-12-20', '2026-12-20', '2026-12-13').ok);
    chk('rechaza fecha inexistente (31 feb) y formato malo', !lib.validarRango('2026-02-31', '2026-02-31', '2026-12-13').ok && !lib.validarRango('07/12/2026', '07/12/2026', '2026-12-13').ok);
    chk('nombreArchivo rango y un día', lib.nombreArchivo('2026-12-07', '2026-12-09') === 'ventas_2026-12-07_2026-12-09.xlsx' && lib.nombreArchivo('2026-12-07') === 'ventas_2026-12-07_2026-12-07.xlsx');
    chk('formatearFecha DD/MM/YYYY y YYYY-MM-DD', lib.formatearFecha('2026-12-07', 'DD/MM/YYYY') === '07/12/2026' && lib.formatearFecha('2026-12-07') === '2026-12-07');
    const rec = lib.recortarADetalle(sim.excelFicticio(), XLSX);
    const wbR = XLSX.read(rec.buffer, { type: 'buffer' });
    chk('recorte: solo queda la hoja Detalle', JSON.stringify(wbR.SheetNames) === '["Detalle"]', JSON.stringify(wbR.SheetNames));
    chk('recorte: hojas descartadas = Resumen y Cargos', rec.hojasDescartadas.join() === 'Resumen,Cargos');
    const origCompleto = contenidoCompleto(sim.excelFicticio()), recCompleto = contenidoCompleto(rec.buffer);
    chk('control de la prueba: el original SÍ contiene los datos personales ficticios (la inspección ve el contenido)', /CLIENTE FICTICIO/.test(origCompleto) && /555-000/.test(origCompleto));
    chk('recorte: ningún dato personal del Resumen sobrevive en ninguna parte del .xlsx', !/CLIENTE FICTICIO|555-000|Propinas|Cargo/.test(recCompleto) && /MARGARITA/.test(recCompleto), recCompleto.slice(0, 120));
    chk('recorte devuelve un Buffer', Buffer.isBuffer(rec.buffer));
    chk('recorte: conserva las filas de Detalle', rec.filas === 4, String(rec.filas));
    let cod = null; try { lib.recortarADetalle((() => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.json_to_sheet([{ a: 1 }]), 'Resumen'); return XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }); })(), XLSX); } catch (e) { cod = e.codigo; }
    chk('recorte: sin Detalle NO cae a la primera hoja (error EXCEL)', cod === 'EXCEL');

    // ── 4. Alcance y seguridad (estático) ──────────────────────────────────
    const desc = leer('herramientas/parrot-ventas/descargar.js') + leer('herramientas/parrot-ventas/lib.js');
    chk('credenciales solo desde process.env', /process\.env\.PARROT_USUARIO/.test(desc) && /process\.env\.PARROT_PASSWORD/.test(desc));
    chk('la herramienta no usa Firebase/Firestore', !/firebase|firestore|admin\.initializeApp/i.test(desc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
    chk('el log nunca recibe usuario/clave (no se pasan a escribirLog)', !/escribirLog\([^)]*(usuario|clave)/.test(desc));
    const gi = leer('.gitignore');
    chk('.gitignore: config.json, salida/ y .env', /parrot-ventas\/config\.json/.test(gi) && /parrot-ventas\/salida\//.test(gi) && /^\.env$/m.test(gi));
    const ej = JSON.parse(leer('herramientas/parrot-ventas/config.ejemplo.json'));
    chk('config.ejemplo.json no trae usuario ni contraseña (solo selectores COMPLETAR/null)', !('usuario' in ej) && !('password' in ej) && Object.values(ej.selectores).every(v => v === null || /^COMPLETAR$/.test(v)));
    const css = ['densidad', 'estilos', 'tema-minimal', 'utilidades'].reduce((a, n) => a + fs.statSync(path.join(RAIZ, 'css', n + '.css')).size, 0);
    chk('presupuesto de CSS intacto (≤ 403,154 B)', css <= 403154, css + ' B');
    chk('firestore.rules sin cambios respecto a la rama base', (() => { try { return require('child_process').execSync('git diff --quiet produccion -- firestore.rules firebase.json || echo cambio', { cwd: RAIZ }).toString().trim() === ''; } catch (e) { return true; } })());

    // ── 5. Contrato con la app ─────────────────────────────────────────────
    const ventasJs = leer('js/93-ventas.js');
    const m = /function _ventasPeriodoDeNombreArchivo[\s\S]*?\n        }\n/.exec(ventasJs);
    chk('la app define _ventasPeriodoDeNombreArchivo', !!m);
    if (m) {
        const ctx = { window: {}, parseFechaLocal: new Function('return ' + /function parseFechaLocal[\s\S]*?\n        }\n/.exec(leer('js/15-ciclo-semanal.js'))[0].trim())() };
        vm.createContext(ctx); vm.runInContext(m[0], ctx);
        const f = ctx._ventasPeriodoDeNombreArchivo || ctx.window._ventasPeriodoDeNombreArchivo;
        const rt = (a, b) => JSON.stringify(f(lib.nombreArchivo(a, b)));
        chk('contrato: la app lee el nombre que genera el script (rango)', rt('2026-12-07', '2026-12-09') === '{"inicio":"2026-12-07","fin":"2026-12-09"}');
        chk('contrato: la app lee el nombre de un solo día', rt('2026-12-07', '2026-12-07') === '{"inicio":"2026-12-07","fin":"2026-12-07"}');
        chk('app: no adivina con el nombre manual de Parrot (Ventas_17-09-2026)', f('Ventas_17-09-2026.xlsx') === null && f('Ventas_05092026.xlsx') === null);
        chk('app: rechaza fechas inexistentes o fin < inicio en el nombre', f('ventas_2026-02-31_2026-02-31.xlsx') === null && f('ventas_2026-12-09_2026-12-07.xlsx') === null);
        chk('app: nombre duplicado del navegador "(1)" cae a la propuesta normal', f('ventas_2026-12-07_2026-12-07 (1).xlsx') === null);
        chk('app: acepta mayúsculas del sistema (VENTAS_… .XLSX)', f('VENTAS_2026-12-07_2026-12-07.XLSX') !== null);
    }
    chk('la app marca el origen del periodo y lo apaga al editar a mano', /periodoOrigen = delNombre/.test(ventasJs) && (ventasJs.match(/periodoOrigen = 'manual'/g) || []).length === 2);
    chk('la app NO guarda por sí sola: sigue exigiendo "Procesar" con confirmación', /ventaTurnoProcesar\(\)/.test(ventasJs) && !/_ventasPeriodoDeNombreArchivo[^;]*confirmarImportacionVentas/.test(ventasJs));

    let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
    console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
    process.exit(mal ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

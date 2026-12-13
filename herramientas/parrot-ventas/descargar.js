#!/usr/bin/env node
/**
 * descargar.js — baja el reporte de ventas de Parrot y lo deja listo para
 * subirlo a BarInventory.  FASE 1: NO escribe en Firestore ni toca la app.
 * ═══════════════════════════════════════════════════════════════════════════
 *   node herramientas/parrot-ventas/descargar.js                  (ayer)
 *   node herramientas/parrot-ventas/descargar.js --inicio 2026-12-07 --fin 2026-12-09
 *
 * Qué hace:  login → filtra el rango → descarga el Excel → conserva SOLO la
 *            hoja "Detalle" → lo guarda como ventas_<inicio>_<fin>.xlsx.
 * Qué NO hace: no procesa la venta. La subes tú con el botón de Ventas; la app
 *            prellena las fechas desde el nombre y tú confirmas (la operación
 *            de "Procesar" no se puede deshacer).
 *
 * Credenciales: SOLO por variables de entorno (nunca en archivos del repo):
 *     PARROT_USUARIO   PARROT_PASSWORD
 * Configuración (URL y selectores del portal): config.json (ver
 * config.ejemplo.json). config.json está en .gitignore.
 *
 * Opciones:  --inicio AAAA-MM-DD  --fin AAAA-MM-DD  --salida <carpeta>
 *            --config <archivo>  --forzar (sobrescribe)  --ver (muestra el navegador)
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');

const RAIZ = path.resolve(__dirname, '..', '..');

function leerArgs(argv) {
    const a = { forzar: false, ver: false };
    for (let i = 0; i < argv.length; i++) {
        const k = argv[i];
        if (k === '--forzar') a.forzar = true;
        else if (k === '--ver') a.ver = true;
        else if (['--inicio', '--fin', '--salida', '--config'].indexOf(k) !== -1) a[k.slice(2)] = argv[++i];
        else throw Object.assign(new Error('Opción desconocida: ' + k), { codigo: 'CONFIG' });
    }
    return a;
}

function fallar(codigoSalida, codigo, mensaje, extra, carpetaLog) {
    // El mensaje NUNCA incluye credenciales: solo hechos.
    try { lib.escribirLog(carpetaLog, Object.assign({ resultado: 'error', codigo, mensaje }, extra || {})); } catch (_) { /* el log no debe tapar el error */ }
    console.error('✗ [' + codigo + '] ' + mensaje);
    process.exit(codigoSalida);
}

async function principal() {
    const args = leerArgs(process.argv.slice(2));
    const carpeta = path.resolve(args.salida || path.join(__dirname, 'salida'));
    const hoy = lib.aISO(new Date());
    const def = lib.rangoPorDefecto(hoy);
    const inicio = args.inicio || def.inicio;
    const fin = args.fin || (args.inicio ? args.inicio : def.fin);
    const base = { inicio, fin };

    // 1. Rango válido (mismas reglas que la app).
    const v = lib.validarRango(inicio, fin, hoy);
    if (!v.ok) return fallar(lib.SALIDA.CONFIG, 'RANGO', v.errores.join(' '), base, carpeta);

    // 2. Idempotencia: si ya está descargado, no se vuelve a bajar.
    const destino = path.join(carpeta, lib.nombreArchivo(inicio, fin));
    if (fs.existsSync(destino) && !args.forzar) {
        lib.escribirLog(carpeta, Object.assign({ resultado: 'ya_existe', archivo: path.basename(destino) }, base));
        console.log('= Ya existe ' + destino + ' (usa --forzar para bajarlo de nuevo).');
        return process.exit(lib.SALIDA.YA_EXISTE);
    }

    // 3. Configuración y credenciales.
    const rutaCfg = path.resolve(args.config || path.join(__dirname, 'config.json'));
    if (!fs.existsSync(rutaCfg)) {
        return fallar(lib.SALIDA.CONFIG, 'CONFIG', 'Falta ' + rutaCfg + '. Copia config.ejemplo.json a config.json y completa los selectores (ver LEEME.md).', base, carpeta);
    }
    let cfg;
    try { cfg = JSON.parse(fs.readFileSync(rutaCfg, 'utf8')); }
    catch (e) { return fallar(lib.SALIDA.CONFIG, 'CONFIG', 'config.json no es JSON válido: ' + e.message, base, carpeta); }
    const sel = cfg.selectores || {};
    const requeridos = ['usuario', 'password', 'entrar', 'filtroInicio', 'filtroFin', 'aplicar', 'descargar'];
    const vacio = (x) => !x || /^COMPLETAR/i.test(String(x));
    const faltan = requeridos.filter(k => vacio(sel[k]));
    const urlsFaltan = ['urlLogin', 'urlReporte'].filter(k => vacio(cfg[k]));
    if (urlsFaltan.length || faltan.length) {
        return fallar(lib.SALIDA.CONFIG, 'CONFIG', 'config.json incompleto: falta ' + urlsFaltan.concat(faltan.map(k => 'selectores.' + k)).join(', ') + '.', base, carpeta);
    }
    const usuario = process.env.PARROT_USUARIO, clave = process.env.PARROT_PASSWORD;
    if (!usuario || !clave) {
        return fallar(lib.SALIDA.CONFIG, 'CREDENCIALES', 'Define las variables de entorno PARROT_USUARIO y PARROT_PASSWORD (no se guardan en ningún archivo).', base, carpeta);
    }

    let chromium;
    try { chromium = require('playwright').chromium; }
    catch (_) { return fallar(lib.SALIDA.CONFIG, 'CONFIG', 'Falta playwright: npm install, y luego npx playwright install chromium.', base, carpeta); }

    const opciones = Object.assign({ headless: !args.ver }, fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const timeout = cfg.timeoutMs || 30000;
    const navegador = await chromium.launch(opciones);
    const tmp = path.join(carpeta, '.tmp');
    fs.mkdirSync(tmp, { recursive: true });
    try {
        const ctx = await navegador.newContext({ acceptDownloads: true });
        const page = await ctx.newPage();
        page.setDefaultTimeout(timeout);

        // 4. Login.
        await page.goto(cfg.urlLogin, { waitUntil: 'load' });
        await page.fill(sel.usuario, usuario);
        await page.fill(sel.password, clave);
        await Promise.all([page.waitForLoadState('load').catch(() => {}), page.click(sel.entrar)]);
        await page.waitForTimeout(cfg.esperaPostLoginMs || 800);
        const bloqueado = [sel.errorLogin, sel.dosFactores, sel.captcha].filter(Boolean);
        for (const s of bloqueado) {
            if (await page.locator(s).first().isVisible().catch(() => false)) {
                return fallar(lib.SALIDA.LOGIN, 'LOGIN',
                    s === sel.errorLogin ? 'Parrot rechazó el usuario o la contraseña.'
                                         : 'Parrot pide verificación adicional (2FA/captcha): la descarga automática no puede continuar.', base, carpeta);
            }
        }
        if (sel.exitoLogin && !(await page.locator(sel.exitoLogin).first().isVisible().catch(() => false))) {
            return fallar(lib.SALIDA.LOGIN, 'LOGIN', 'No se detectó la sesión iniciada tras el login.', base, carpeta);
        }

        // 5. Reporte y filtro de fechas.
        await page.goto(cfg.urlReporte, { waitUntil: 'load' });
        await page.fill(sel.filtroInicio, lib.formatearFecha(inicio, cfg.formatoFecha));
        await page.fill(sel.filtroFin, lib.formatearFecha(fin, cfg.formatoFecha));
        await page.click(sel.aplicar);
        await page.waitForTimeout(cfg.esperaFiltroMs || 500);
        if (sel.sinDatos && await page.locator(sel.sinDatos).first().isVisible().catch(() => false)) {
            return fallar(lib.SALIDA.SIN_DATOS, 'SIN_DATOS', 'Parrot no tiene ventas entre ' + inicio + ' y ' + fin + '. No se guardó nada.', base, carpeta);
        }

        // 6. Descarga.
        let descarga;
        try {
            [descarga] = await Promise.all([page.waitForEvent('download', { timeout }), page.click(sel.descargar)]);
        } catch (e) {
            return fallar(lib.SALIDA.DESCARGA, 'DESCARGA', 'No se pudo descargar el reporte: ' + String(e.message).split('\n')[0], base, carpeta);
        }
        const crudo = path.join(tmp, 'crudo.xlsx');
        await descarga.saveAs(crudo);

        // 7. Minimizar: solo la hoja de ventas por SKU.
        let recorte;
        try {
            recorte = lib.recortarADetalle(fs.readFileSync(crudo), require('../../js/xlsx.full.min.js'));
        } catch (e) {
            return fallar(e.codigo === 'EXCEL' ? lib.SALIDA.EXCEL : lib.SALIDA.ERROR_GENERAL, e.codigo || 'EXCEL', e.message, base, carpeta);
        }
        if (recorte.filas === 0) {
            return fallar(lib.SALIDA.SIN_DATOS, 'SIN_DATOS', 'La hoja Detalle viene vacía para ' + inicio + ' a ' + fin + '. No se guardó nada.', base, carpeta);
        }

        // 8. Escritura atómica del resultado.
        const parcial = destino + '.part';
        fs.writeFileSync(parcial, recorte.buffer);
        fs.renameSync(parcial, destino);
        lib.escribirLog(carpeta, Object.assign({ resultado: 'ok', archivo: path.basename(destino), filas: recorte.filas, hojasDescartadas: recorte.hojasDescartadas }, base));
        console.log('✓ ' + destino + ' (' + recorte.filas + ' filas; hojas descartadas: ' + (recorte.hojasDescartadas.join(', ') || 'ninguna') + ')');
        console.log('  Siguiente paso: Ventas → Importar en BarInventory y confirma las fechas.');
    } catch (e) {
        return fallar(lib.SALIDA.ERROR_GENERAL, 'ERROR', String(e && e.message || e).split('\n')[0], base, carpeta);
    } finally {
        await navegador.close().catch(() => {});
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* limpieza best-effort */ }
    }
}

principal().catch(e => {
    console.error('✗ [' + (e.codigo || 'ERROR') + '] ' + e.message);
    process.exit(e.codigo === 'CONFIG' ? lib.SALIDA.CONFIG : lib.SALIDA.ERROR_GENERAL);
});

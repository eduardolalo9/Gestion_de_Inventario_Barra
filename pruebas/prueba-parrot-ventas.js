#!/usr/bin/env node
/**
 * prueba-parrot-ventas.js — FASE 1 de la descarga automática de ventas.
 * ═══════════════════════════════════════════════════════════════════════════
 * Cubre, sin red y sin credenciales reales (usa un Parrot SIMULADO local):
 *   1. lib.js: rango por omisión, reglas de semana/futuro, nombre, recorte.
 *   2. descargar.js de punta a punta contra el portal simulado: éxito, login
 *      fallido, credenciales ausentes, config incompleta, sin datos, Excel sin
 *      Detalle, idempotencia, rango inválido.
 *   3. Minimización: el archivo guardado solo trae la hoja Detalle y ningún
 *      dato personal del Resumen.
 *   4. Seguridad/alcance: credenciales solo por entorno, nada de Firestore,
 *      .gitignore, presupuesto de CSS intacto, reglas de Firestore intactas.
 *   5. Contrato con la app: el nombre generado lo lee la app (js/93-ventas.js).
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const vm = require('vm');

const RAIZ = path.resolve(__dirname, '..');
const lib = require('../herramientas/parrot-ventas/lib');
const XLSX = require('../js/xlsx.full.min.js');
const sim = require('./_parrot-simulado');

const C = [];
const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

function correr(args, env, cfgPath) {
    return new Promise((resolve) => {
        const p = spawn(process.execPath, [path.join(RAIZ, 'herramientas/parrot-ventas/descargar.js')].concat(args, cfgPath ? ['--config', cfgPath] : []),
            { env: Object.assign({}, process.env, { PARROT_USUARIO: '', PARROT_PASSWORD: '' }, env || {}), cwd: os.tmpdir() });
        let out = '', err = '';
        p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
        p.on('close', code => resolve({ code, out, err }));
    });
}
// Texto de TODAS las partes internas del .xlsx (zip descomprimido), no solo de las hojas visibles.
function contenidoCompleto(buf) {
    const wb = XLSX.read(buf, { type: 'buffer', bookFiles: true });
    const partes = (wb.files && wb.files.files) || wb.files || {};
    return Object.keys(partes).map(k => { const c = partes[k] && (partes[k].content || (partes[k]._data && partes[k]._data.getContent && partes[k]._data.getContent())); return k + ':' + (c ? Buffer.from(c).toString('utf8') : ''); }).join('\n');
}
function iniciarSim(o) { return new Promise(res => sim.iniciar(o, (srv, puerto, peticiones) => res({ srv, puerto, peticiones }))); }
function cfgPara(dir, puerto, extra) {
    const cfg = Object.assign({
        urlLogin: 'http://127.0.0.1:' + puerto + '/signin', urlReporte: 'http://127.0.0.1:' + puerto + '/reporte',
        formatoFecha: 'DD/MM/YYYY', timeoutMs: 8000,
        selectores: { usuario: '#usuario', password: '#clave', entrar: '#entrar', filtroInicio: '#desde', filtroFin: '#hasta',
                      aplicar: '#aplicar', descargar: '#descargar', errorLogin: '#err', exitoLogin: '#sesion', sinDatos: '#vacio:not([hidden])' }
    }, extra || {});
    const f = path.join(dir, 'cfg.json'); fs.writeFileSync(f, JSON.stringify(cfg)); return f;
}
function logLineas(dir) {
    const f = path.join(dir, 'parrot-ventas.log');
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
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

    // ── 2. descargar.js contra el Parrot simulado ──────────────────────────
    const hoy = lib.aISO(new Date());
    const ayer = lib.sumarDias(hoy, -1);
    // Rango válido: ayer mismo (siempre cae en una sola semana).
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
    const { srv, puerto, peticiones } = await iniciarSim({ vacios: [lib.sumarDias(hoy, -2)] });
    const salida = path.join(base, 'salida');
    const cfg = cfgPara(base, puerto);
    const cred = { PARROT_USUARIO: sim.USUARIO, PARROT_PASSWORD: sim.CLAVE };

    let r = await correr(['--salida', salida], cred, cfg);
    const esperado = path.join(salida, 'ventas_' + ayer + '_' + ayer + '.xlsx');
    chk('éxito: código 0 y archivo con el nombre contrato', r.code === 0 && fs.existsSync(esperado), r.code + ' ' + r.err + r.out);
    if (fs.existsSync(esperado)) {
        const w = XLSX.read(fs.readFileSync(esperado), { type: 'buffer' });
        chk('éxito: el archivo guardado solo tiene la hoja Detalle', JSON.stringify(w.SheetNames) === '["Detalle"]');
        chk('éxito: sin datos personales en ninguna parte del archivo guardado', !/CLIENTE FICTICIO|555-000/.test(contenidoCompleto(fs.readFileSync(esperado))) && /MARGARITA/.test(contenidoCompleto(fs.readFileSync(esperado))));
    }
    chk('éxito: sin archivos temporales ni .part', !fs.existsSync(path.join(salida, '.tmp')) && fs.readdirSync(salida).every(f => !f.endsWith('.part')));
    chk('éxito: log JSON con resultado ok, filas y hojas descartadas', (() => { const l = logLineas(salida).pop(); return l && l.resultado === 'ok' && l.filas === 4 && l.hojasDescartadas.length === 2; })());
    chk('log: no contiene usuario ni contraseña', !new RegExp(sim.USUARIO + '|' + sim.CLAVE).test(fs.readFileSync(path.join(salida, 'parrot-ventas.log'), 'utf8')));

    const antes = peticiones.length;
    r = await correr(['--salida', salida], cred, cfg);
    chk('idempotente: segunda corrida no vuelve a Parrot (código 0, "ya existe")', r.code === 0 && /Ya existe/.test(r.out) && peticiones.length === antes, r.out + r.err);
    chk('idempotente: queda registrado ya_existe', logLineas(salida).pop().resultado === 'ya_existe');
    r = await correr(['--salida', salida, '--forzar'], cred, cfg);
    chk('--forzar vuelve a descargar', r.code === 0 && peticiones.length > antes, r.out + r.err);

    r = await correr(['--salida', path.join(base, 's2')], { PARROT_USUARIO: sim.USUARIO, PARROT_PASSWORD: 'incorrecta' }, cfg);
    chk('login fallido: código 3 (LOGIN) y no se guarda nada', r.code === 3 && !fs.existsSync(path.join(base, 's2', 'ventas_' + ayer + '_' + ayer + '.xlsx')) && /LOGIN/.test(r.err), r.code + ' ' + r.err);
    chk('login fallido: la contraseña no aparece en consola ni en el log', !/incorrecta/.test(r.out + r.err + fs.readFileSync(path.join(base, 's2', 'parrot-ventas.log'), 'utf8')));

    r = await correr(['--salida', path.join(base, 's3')], {}, cfg);
    chk('sin credenciales: código 2 (CONFIG) y sin tocar la red', r.code === 2 && /PARROT_USUARIO/.test(r.err), r.code + ' ' + r.err);

    const cfgMal = cfgPara(base, puerto); const j = JSON.parse(fs.readFileSync(cfgMal, 'utf8')); j.selectores.descargar = 'COMPLETAR'; fs.writeFileSync(cfgMal, JSON.stringify(j));
    r = await correr(['--salida', path.join(base, 's4')], cred, cfgMal);
    chk('config con "COMPLETAR": código 2 y nombra el selector que falta', r.code === 2 && /selectores\.descargar/.test(r.err), r.err);
    r = await correr(['--salida', path.join(base, 's4')], cred, path.join(base, 'no-existe.json'));
    chk('sin config.json: código 2 con instrucción clara', r.code === 2 && /config\.ejemplo\.json/.test(r.err), r.err);

    const vacio = lib.sumarDias(hoy, -2);
    r = await correr(['--salida', path.join(base, 's5'), '--inicio', vacio], cred, cfgPara(base, puerto));
    chk('día sin ventas: código 4 (SIN_DATOS) y no se guarda archivo', r.code === 4 && !fs.existsSync(path.join(base, 's5', lib.nombreArchivo(vacio, vacio))), r.code + ' ' + r.err);

    r = await correr(['--salida', path.join(base, 's6'), '--inicio', hoy], cred, cfg);
    chk('rango con HOY: código 2 (RANGO) sin abrir navegador', r.code === 2 && /RANGO/.test(r.err), r.err);
    r = await correr(['--salida', path.join(base, 's6'), '--inicio', '2026-12-06', '--fin', '2026-12-07'], cred, cfg);
    chk('rango que cruza semana: código 2 (RANGO)', r.code === 2 && /cruza de semana/.test(r.err), r.err);
    r = await correr(['--opcion-rara'], cred, cfg);
    chk('opción desconocida: código 2', r.code === 2, r.err);
    srv.close();

    const s2 = await iniciarSim({ sinDetalle: true });
    r = await correr(['--salida', path.join(base, 's7')], cred, cfgPara(base, s2.puerto));
    chk('Excel sin hoja Detalle: código 6 (EXCEL) y no se guarda', r.code === 6 && !fs.existsSync(path.join(base, 's7', lib.nombreArchivo(ayer, ayer))), r.code + ' ' + r.err);
    s2.srv.close();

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

    fs.rmSync(base, { recursive: true, force: true });
    let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
    console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
    process.exit(mal ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

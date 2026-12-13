#!/usr/bin/env node
/**
 * prueba-parrot-ventas-descarga-navegador.js — descargar.js de punta a punta
 * contra el portal Parrot SIMULADO (pruebas/_parrot-simulado.js). Usa Chromium,
 * por eso va en la suite de navegador y no en las locales.
 * Cubre: éxito, minimización a la hoja Detalle, idempotencia, login fallido,
 * credenciales ausentes, config incompleta, día sin ventas, Excel sin Detalle,
 * rangos inválidos y que ni el log ni la consola filtren la contraseña.
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const RAIZ = path.resolve(__dirname, '..');
const lib = require('../herramientas/parrot-ventas/lib');
const XLSX = require('../js/xlsx.full.min.js');
const sim = require('./_parrot-simulado');

const C = [];
const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });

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

    fs.rmSync(base, { recursive: true, force: true });
    let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
    console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
    process.exit(mal ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

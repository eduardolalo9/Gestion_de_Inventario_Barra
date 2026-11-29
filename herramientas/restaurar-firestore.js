#!/usr/bin/env node
/**
 * restaurar-firestore.js — RECUPERAR los datos desde un respaldo de respaldo-firestore.js (v5.62)
 * ═══════════════════════════════════════════════════════════════════════════
 * Un respaldo que nunca se ha restaurado no es un respaldo, es una esperanza. Esta herramienta convierte el JSON (o el .gpg cifrado)
 * del respaldo semanal en datos de vuelta en Firestore, con cuatro barreras contra el accidente:
 *
 *   1. REVISAR (por defecto, no se conecta a nada): valida la integridad (huella SHA-256, conteos), la estructura de cada ruta y la
 *      compatibilidad con el esquema actual (las colecciones que declara firestore.rules), y muestra qué contiene.
 *   2. SIMULAR (--simular): lee el destino y dice, documento por documento, qué se crearía, qué se sobrescribiría y qué ya es igual.
 *      No escribe nada.
 *   3. RESTAURAR (--restaurar --modo …) solo con confirmación EXPLÍCITA, y antes de escribir saca un respaldo del destino tal como
 *      está (para poder deshacer). Después vuelve a leer cada documento y comprueba que quedó idéntico al respaldo.
 *   4. NUNCA BORRA. No existe un modo que elimine documentos del destino: lo que no está en el respaldo se queda como está.
 *
 * MODOS
 *   --modo faltantes   crea SOLO los documentos que no existen en el destino. No toca ninguno que exista. (el más seguro)
 *   --modo completo    además, sobrescribe con la versión del respaldo los documentos que hoy son distintos.
 *
 * DESTINO
 *   · Emulador (FIRESTORE_EMULATOR_HOST): confirmación con --confirmar "RESTAURAR <proyecto>".
 *   · Producción: exige --permitir-produccion, la clave de cuenta de servicio y ESCRIBIR a mano, en una terminal interactiva, la frase
 *     «RESTAURAR <proyecto> <N>» (N = documentos que se van a escribir). --confirmar no vale para producción: no se puede automatizar.
 *     Un respaldo del EMULADOR nunca se restaura en producción, ni un respaldo de otro proyecto sin --permitir-otro-proyecto.
 *
 * USO
 *   node herramientas/restaurar-firestore.js --listar respaldos
 *   node herramientas/restaurar-firestore.js --respaldo respaldos/respaldo-2026-11-30T09-17-00.json.gpg            (revisar)
 *   node herramientas/restaurar-firestore.js --respaldo <archivo> --simular  [--solo <ruta>]
 *   node herramientas/restaurar-firestore.js --respaldo <archivo> --restaurar --modo faltantes --confirmar "RESTAURAR demo-barinventory"
 *
 *   --solo <ruta>          restaura solo esa ruta y lo que cuelga de ella, p. ej.
 *                          inventarioApp/barra-principal/inventories/<id>   ·   recetario   ·   inventarioApp/barra-principal/compras
 *   --registro <carpeta>   dónde se guardan el registro de la operación y el respaldo previo (por defecto «restauraciones»)
 *   --incluir-desconocidas restaura también colecciones que la versión actual ya no declara en firestore.rules (por defecto se omiten)
 *   --json                 resumen de la revisión en JSON
 *
 *   Un .gpg se descifra en memoria (el JSON en claro no toca el disco) con gpg; la contraseña se toma de la variable de entorno
 *   RESPALDO_PASSPHRASE o gpg la pide. Nunca se pasa en la línea de comandos.
 *
 * SALIDA: 0 bien · 1 error o verificación fallida · 2 el archivo no es un respaldo válido · 3 detenido por seguridad
 *         (falta confirmación, destino no permitido) · 4 la integridad no coincide (archivo alterado o incompleto).
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { analizar } = require('./verificar-respaldo');

const VERSIONES_ADMITIDAS = [1];
const PROFUNDIDAD_MAX = 8;
const LOTE = 400;                 // escrituras por lote (Firestore admite 500)
const SALIDA = { ok: 0, error: 1, invalido: 2, seguridad: 3, integridad: 4 };

function argumento(argv, nombre, porDefecto) {
    const i = argv.indexOf('--' + nombre);
    return (i !== -1 && argv[i + 1] !== undefined && argv[i + 1].indexOf('--') !== 0) ? argv[i + 1] : porDefecto;
}
function bandera(argv, nombre) { return argv.indexOf('--' + nombre) !== -1; }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

/** JSON con las claves ordenadas: dos documentos iguales dan el mismo texto aunque Firestore devuelva los campos en otro orden. */
function canonico(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canonico).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function(k) { return JSON.stringify(k) + ':' + canonico(v[k]); }).join(',') + '}';
}

// ─── Colecciones que el esquema ACTUAL declara (se leen de firestore.rules: lo que las reglas no declaran, la app no lo puede usar) ───
function coleccionesDelEsquema(rutaReglas) {
    const archivo = rutaReglas || path.join(__dirname, '..', 'firestore.rules');
    const out = new Set();
    let texto = '';
    try { texto = fs.readFileSync(archivo, 'utf8'); } catch (e) { return null; }
    const re = /match\s+\/(\S+)\s*\{/g;      // la ruta completa: /stockAreas/{area}/productos/{productId} → stockAreas, productos
    let m;
    while ((m = re.exec(texto))) {
        const segs = m[1].split('/').filter(Boolean);
        if (segs[0] === 'databases') continue;
        segs.forEach(function(s, i) { if (i % 2 === 0 && s.charAt(0) !== '{') out.add(s); });
    }
    return out;
}

// ─── Validación de estructura: cada nodo debe estar exactamente donde dice estar (nada de rutas fabricadas) ───
const ID_VALIDO = function(id) { return typeof id === 'string' && id.length > 0 && id.length <= 1500 && id.indexOf('/') === -1 && id !== '.' && id !== '..' && !/^__.*__$/.test(id); };

/** Recorre el respaldo y devuelve { docs: [{ruta, datos, coleccion}], errores[], colecciones:Set }. No toca Firestore. */
function aplanar(r) {
    const docs = [], errores = [], colecciones = new Set(), vistas = new Set();
    function nodo(n, rutaEsperada, profundidad) {
        if (!n || typeof n !== 'object') { errores.push('Nodo inválido en ' + rutaEsperada); return; }
        if (!ID_VALIDO(n.__id)) { errores.push('Identificador inválido en ' + rutaEsperada + ': ' + JSON.stringify(n.__id)); return; }
        if (n.__ruta !== rutaEsperada) { errores.push('Ruta que no corresponde a su lugar: «' + n.__ruta + '» debería ser «' + rutaEsperada + '»'); return; }
        if (vistas.has(n.__ruta)) { errores.push('Documento repetido: ' + n.__ruta); return; }
        vistas.add(n.__ruta);
        if (profundidad > PROFUNDIDAD_MAX) { errores.push('Anidamiento excesivo en ' + n.__ruta); return; }
        if (n.__existe) {
            if (!n.datos || typeof n.datos !== 'object' || Array.isArray(n.datos)) { errores.push('Documento sin datos válidos: ' + n.__ruta); return; }
            docs.push({ ruta: n.__ruta, datos: n.datos });
        }
        const subs = n.subcolecciones || {};
        Object.keys(subs).forEach(function(sub) {
            if (!ID_VALIDO(sub)) { errores.push('Subcolección con nombre inválido bajo ' + n.__ruta + ': ' + JSON.stringify(sub)); return; }
            colecciones.add(sub);
            if (!Array.isArray(subs[sub])) { errores.push('Subcolección que no es lista: ' + n.__ruta + '/' + sub); return; }
            subs[sub].forEach(function(h) { nodo(h, n.__ruta + '/' + sub + '/' + (h && h.__id), profundidad + 1); });
        });
    }
    if (!r || typeof r !== 'object') { errores.push('El archivo no es un objeto.'); return { docs, errores, colecciones }; }
    if (r.inventarioApp) { colecciones.add('inventarioApp'); nodo(r.inventarioApp, 'inventarioApp/' + r.__docPrincipal, 0); }
    (Array.isArray(r.inventarioAppOtros) ? r.inventarioAppOtros : []).forEach(function(h) { nodo(h, 'inventarioApp/' + (h && h.__id), 0); });
    Object.keys(r.raiz || {}).forEach(function(col) {
        if (!ID_VALIDO(col)) { errores.push('Colección raíz con nombre inválido: ' + JSON.stringify(col)); return; }
        if (col === 'inventarioApp') { errores.push('La colección inventarioApp no puede venir dentro de «raiz».'); return; }
        colecciones.add(col);
        if (!Array.isArray(r.raiz[col])) { errores.push('Colección raíz que no es lista: ' + col); return; }
        r.raiz[col].forEach(function(h) { nodo(h, col + '/' + (h && h.__id), 0); });
    });
    return { docs, errores, colecciones };
}

/** Colección a la que pertenece un documento: penúltimo segmento de la ruta. */
function coleccionDe(ruta) { const s = ruta.split('/'); return s[s.length - 2]; }

/**
 * Revisión completa, sin conexión: integridad + estructura + compatibilidad. Devuelve
 * { ok, bloqueos[], avisos[], resumen, docs[] (los que se restaurarían), omitidos[] }.
 */
function revisar(r, opciones) {
    const op = opciones || {};
    const bloqueos = [], avisos = [];
    const a = analizar(r, { permitirEmulador: true });
    if (a.noEsRespaldo) return { ok: false, invalido: true, bloqueos: a.graves, avisos: [], resumen: a.resumen, docs: [], omitidos: [] };
    if (VERSIONES_ADMITIDAS.indexOf(r.__version) === -1) bloqueos.push('Versión de respaldo no admitida: ' + r.__version + ' (esta herramienta admite ' + VERSIONES_ADMITIDAS.join(', ') + ').');
    a.graves.forEach(function(g) {
        if (/huella|dice \d+ documentos/i.test(g)) bloqueos.push(g);       // integridad: nunca se restaura un archivo alterado
        else avisos.push(g);                                              // p. ej. «no trae usuarios»: se informa, el operador decide
    });
    a.avisos.forEach(function(x) { avisos.push(x); });
    const plano = aplanar(r);
    plano.errores.forEach(function(e) { bloqueos.push('Estructura: ' + e); });
    if (!r.__docPrincipal || !ID_VALIDO(r.__docPrincipal)) bloqueos.push('Falta o es inválido __docPrincipal.');
    const esquema = op.esquema === undefined ? coleccionesDelEsquema() : op.esquema;
    const desconocidas = [];
    if (esquema) plano.colecciones.forEach(function(c) { if (!esquema.has(c)) desconocidas.push(c); });
    else avisos.push('No se pudo leer firestore.rules: no se comprobó la compatibilidad de colecciones.');
    if (desconocidas.length) avisos.push('Colecciones que la versión actual no declara en firestore.rules (la app no las usa): ' + desconocidas.join(', ') + (op.incluirDesconocidas ? ' — se restaurarán (--incluir-desconocidas).' : ' — se OMITEN (usa --incluir-desconocidas para incluirlas).'));
    const solo = op.solo ? String(op.solo).replace(/\/+$/, '') : null;
    const docs = [], omitidos = [];
    plano.docs.forEach(function(d) {
        const segs = d.ruta.split('/');
        const fuera = segs.some(function(s, i) { return i % 2 === 0 && desconocidas.indexOf(s) !== -1; });
        if (fuera && !op.incluirDesconocidas) { omitidos.push({ ruta: d.ruta, motivo: 'colección no declarada' }); return; }
        if (solo && !(d.ruta === solo || d.ruta.indexOf(solo + '/') === 0)) return;
        docs.push(d);
    });
    if (solo && !docs.length) bloqueos.push('Con --solo «' + solo + '» no hay ningún documento que restaurar en este respaldo.');
    const porColeccion = {};
    docs.forEach(function(d) { const c = coleccionDe(d.ruta); porColeccion[c] = (porColeccion[c] || 0) + 1; });
    return { ok: bloqueos.length === 0, bloqueos, avisos, resumen: Object.assign({}, a.resumen, { aRestaurar: docs.length, porColeccion, omitidos: omitidos.length, version: r.__version, docPrincipal: r.__docPrincipal, emulador: !!r.__emulador }), docs, omitidos };
}

// ─── Tipos de Firestore: inverso exacto de serializar() de respaldo-firestore.js ───
function deserializar(v, tipos) {
    if (v === null || v === undefined) return v === undefined ? null : v;
    if (Array.isArray(v)) return v.map(function(x) { return deserializar(x, tipos); });
    if (typeof v === 'object') {
        const k = Object.keys(v);
        if (v.__tipo === 'timestamp' && typeof v.valor === 'string' && k.length === 2) {
            const d = new Date(v.valor); if (isNaN(d.getTime())) throw new Error('Fecha inválida en el respaldo: ' + v.valor);
            return tipos.Timestamp.fromDate(d);
        }
        if (v.__tipo === 'geopoint' && typeof v.lat === 'number' && typeof v.lng === 'number' && k.length === 3) return new tipos.GeoPoint(v.lat, v.lng);
        if (v.__tipo === 'referencia' && typeof v.ruta === 'string' && k.length === 2) return tipos.doc(v.ruta);
        if (v.__tipo === 'bytes' && typeof v.base64 === 'string' && k.length === 2) return Buffer.from(v.base64, 'base64');
        const o = {};
        k.forEach(function(c) { o[c] = deserializar(v[c], tipos); });
        return o;
    }
    return v;
}

// ─── Leer el respaldo (.json o .json.gpg descifrado en memoria) ───
function leerRespaldo(archivo, entorno) {
    const env = entorno || process.env;
    const bytes = fs.readFileSync(archivo);
    let texto;
    if (/\.gpg$/i.test(archivo)) {
        const pass = env.RESPALDO_PASSPHRASE;
        const args = pass ? ['--batch', '--yes', '--quiet', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', '--decrypt', archivo]
                          : ['--quiet', '--decrypt', archivo];
        const r = spawnSync('gpg', args, { input: pass ? pass + '\n' : undefined, stdio: pass ? ['pipe', 'pipe', 'pipe'] : ['inherit', 'pipe', 'pipe'], maxBuffer: 1024 * 1024 * 1024 });
        if (r.error) throw Object.assign(new Error('No se pudo ejecutar gpg (¿está instalado?): ' + r.error.message), { codigo: SALIDA.error });
        if (r.status !== 0) throw Object.assign(new Error('gpg no pudo descifrar el respaldo (contraseña incorrecta o archivo dañado/alterado): ' + String(r.stderr || '').trim().split('\n').slice(-2).join(' ')), { codigo: SALIDA.integridad });
        texto = r.stdout.toString('utf8');
    } else texto = bytes.toString('utf8');
    let datos;
    try { datos = JSON.parse(texto); } catch (e) { throw Object.assign(new Error('El archivo no es JSON válido: ' + e.message), { codigo: SALIDA.invalido }); }
    return { datos, sha256Archivo: sha256(bytes), bytes: bytes.length };
}

function listar(carpeta) {
    let nombres = [];
    try { nombres = fs.readdirSync(carpeta); } catch (e) { return []; }
    return nombres.filter(function(n) { return /^respaldo-.*\.json(\.gpg)?$/i.test(n); }).map(function(n) {
        const f = path.join(carpeta, n), st = fs.statSync(f);
        const item = { archivo: f, nombre: n, cifrado: /\.gpg$/i.test(n), bytes: st.size, fecha: (n.match(/(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})/) || [])[1] || null };
        if (!item.cifrado) { try { const r = JSON.parse(fs.readFileSync(f, 'utf8')); const a = analizar(r, { permitirEmulador: true }); item.generado = r.__generado; item.documentos = a.resumen.total; item.integridad = a.resumen.integridad; item.proyecto = r.__proyecto; } catch (e) { item.error = e.message; } }
        return item;
    }).sort(function(x, y) { return String(y.fecha || y.nombre).localeCompare(String(x.fecha || x.nombre)); });
}

// ─── Conexión y plan ───
function cargarAdmin() {
    const appMod = require('firebase-admin/app');
    const fsMod = require('firebase-admin/firestore');
    return { initializeApp: appMod.initializeApp, applicationDefault: appMod.applicationDefault, getFirestore: fsMod.getFirestore, Timestamp: fsMod.Timestamp, GeoPoint: fsMod.GeoPoint };
}

/** Lee el destino y clasifica cada documento del respaldo: crear (no existe) · diferente · igual. No escribe. */
async function planificar(db, docs, serializar) {
    const plan = { crear: [], diferente: [], igual: [] };
    for (let i = 0; i < docs.length; i += 300) {
        const tramo = docs.slice(i, i + 300);
        const snaps = await db.getAll.apply(db, tramo.map(function(d) { return db.doc(d.ruta); }));
        snaps.forEach(function(s, j) {
            const d = tramo[j];
            if (!s.exists) plan.crear.push(d);
            else if (canonico(serializar(s.data())) === canonico(d.datos)) plan.igual.push(d);
            else plan.diferente.push(d);
        });
    }
    return plan;
}

/** Escribe por lotes. «crear» usa create() (falla si alguien lo creó entretanto: no se pisa). «sobrescribir» usa set() completo. */
async function escribir(db, tipos, lista, accion, registro) {
    let hechos = 0, yaExistian = 0;
    for (let i = 0; i < lista.length; i += LOTE) {
        const tramo = lista.slice(i, i + LOTE);
        const lote = db.batch();
        tramo.forEach(function(d) { const ref = db.doc(d.ruta), datos = deserializar(d.datos, tipos); if (accion === 'crear') lote.create(ref, datos); else lote.set(ref, datos); });
        try { await lote.commit(); hechos += tramo.length; }
        catch (e) {
            if (accion !== 'crear') throw e;
            // Un create del lote falló (el documento apareció después del plan): se reintenta uno por uno y los existentes NO se tocan.
            for (const d of tramo) {
                try { await db.doc(d.ruta).create(deserializar(d.datos, tipos)); hechos++; }
                catch (e2) { if (e2 && (e2.code === 6 || /ALREADY_EXISTS/i.test(e2.message))) { yaExistian++; registro.errores.push('Ya existía (no se tocó): ' + d.ruta); } else throw e2; }
            }
        }
    }
    return { hechos, yaExistian };
}

/** Vuelve a leer cada documento y comprueba que es idéntico al del respaldo. */
async function verificar(db, docs, serializar, permitirExistentes) {
    const fallidos = [];
    for (let i = 0; i < docs.length; i += 300) {
        const tramo = docs.slice(i, i + 300);
        const snaps = await db.getAll.apply(db, tramo.map(function(d) { return db.doc(d.ruta); }));
        snaps.forEach(function(s, j) {
            const d = tramo[j];
            if (!s.exists) fallidos.push(d.ruta + ' (no existe)');
            else if (canonico(serializar(s.data())) !== canonico(d.datos) && !(permitirExistentes && permitirExistentes.has(d.ruta))) fallidos.push(d.ruta + ' (distinto)');
        });
    }
    return fallidos;
}

function preguntar(texto) {
    return new Promise(function(ok) {
        const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
        rl.question(texto, function(resp) { rl.close(); ok(String(resp || '').trim()); });
    });
}

function guardarRegistro(dir, registro) {
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'restauracion-' + registro.inicio.replace(/[:.]/g, '-').slice(0, 19) + '-' + process.pid + '.json');
    fs.writeFileSync(f, JSON.stringify(registro, null, 1), { encoding: 'utf8', flag: 'wx' });
    return f;
}

async function principal(argv, entorno) {
    const env = entorno || process.env;
    const log = console.log;
    if (bandera(argv, 'listar')) {
        const carpeta = argumento(argv, 'listar', 'respaldos');
        const l = listar(carpeta);
        if (!l.length) { log('\n  No hay respaldos (respaldo-*.json[.gpg]) en ' + carpeta + '\n'); return SALIDA.ok; }
        log('\n  Respaldos en ' + carpeta + ' (el más reciente primero):');
        l.forEach(function(x, i) { log('   ' + String(i + 1).padStart(2) + '. ' + x.nombre + '  ·  ' + Math.round(x.bytes / 1024) + ' KB' + (x.cifrado ? '  ·  cifrado' : '  ·  ' + x.documentos + ' documentos · integridad ' + x.integridad)); });
        log('');
        return SALIDA.ok;
    }
    const archivo = argumento(argv, 'respaldo', null);
    if (!archivo) { console.error('Uso: node herramientas/restaurar-firestore.js --respaldo <archivo.json|.json.gpg> [--simular | --restaurar --modo faltantes|completo]   (o --listar <carpeta>)'); return SALIDA.invalido; }
    const simular = bandera(argv, 'simular'), restaurar = bandera(argv, 'restaurar');
    const modo = argumento(argv, 'modo', null);
    const solo = argumento(argv, 'solo', null);
    const dirRegistro = argumento(argv, 'registro', 'restauraciones');
    if (restaurar && modo !== 'faltantes' && modo !== 'completo') { console.error('\n  --restaurar exige --modo faltantes (solo crea lo que falta) o --modo completo (también sobrescribe lo distinto).\n'); return SALIDA.seguridad; }
    if (simular && restaurar) { console.error('\n  Usa --simular o --restaurar, no los dos.\n'); return SALIDA.invalido; }

    let leido;
    try { leido = leerRespaldo(archivo, env); } catch (e) { console.error('\n  ❌ ' + e.message + '\n'); return e.codigo || SALIDA.error; }
    const r = leido.datos;
    const rev = revisar(r, { solo: solo, incluirDesconocidas: bandera(argv, 'incluir-desconocidas') });

    if (bandera(argv, 'json') && !simular && !restaurar) { log(JSON.stringify({ ok: rev.ok, bloqueos: rev.bloqueos, avisos: rev.avisos, resumen: rev.resumen, sha256Archivo: leido.sha256Archivo }, null, 1)); return rev.invalido ? SALIDA.invalido : (rev.ok ? SALIDA.ok : SALIDA.integridad); }
    log('\n  Respaldo: ' + path.basename(archivo) + '  (' + Math.round(leido.bytes / 1024) + ' KB · SHA-256 del archivo ' + leido.sha256Archivo.slice(0, 16) + '…)');
    log('  Generado: ' + (r.__generado || '?') + ' · proyecto ' + (r.__proyecto || '?') + (r.__emulador ? ' · (EMULADOR)' : '') + ' · versión ' + r.__version);
    log('  Integridad: ' + (rev.resumen.integridad || '?') + ' · ' + (rev.resumen.total || 0) + ' documentos en total');
    Object.keys(rev.resumen.secciones || {}).forEach(function(k) { log('    ' + String(rev.resumen.secciones[k]).padStart(7) + '  ' + k); });
    log('  A restaurar' + (solo ? ' (solo ' + solo + ')' : '') + ': ' + rev.docs.length + ' documentos' + (rev.omitidos.length ? ' · omitidos ' + rev.omitidos.length : ''));
    rev.avisos.forEach(function(x) { log('  ⚠️  ' + x); });
    rev.bloqueos.forEach(function(x) { log('  ❌ ' + x); });
    if (rev.invalido) return SALIDA.invalido;
    if (!rev.ok) { log('\n  ❌ Este respaldo NO se puede restaurar.\n'); return SALIDA.integridad; }
    if (!simular && !restaurar) { log('\n  ✅ Revisión correcta. Siguiente paso: --simular contra el destino.\n'); return SALIDA.ok; }

    // ─── Destino ───
    const enEmulador = !!env.FIRESTORE_EMULATOR_HOST;
    const proyecto = env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || (enEmulador ? 'demo-barinventory' : 'gestor-de-inventarios-76c19');
    if (!enEmulador) {
        if (!bandera(argv, 'permitir-produccion')) { console.error('\n  🛑 El destino NO es el emulador (falta FIRESTORE_EMULATOR_HOST). Para tocar un proyecto real hace falta --permitir-produccion.\n     Primero ensaya en el emulador. Detenido sin conectarse a nada.\n'); return SALIDA.seguridad; }
        if (!env.GOOGLE_APPLICATION_CREDENTIALS) { console.error('\n  🛑 Falta GOOGLE_APPLICATION_CREDENTIALS (clave de cuenta de servicio). Detenido.\n'); return SALIDA.seguridad; }
        if (r.__emulador) { console.error('\n  🛑 Es un respaldo del EMULADOR: nunca se restaura en un proyecto real.\n'); return SALIDA.seguridad; }
    }
    if (r.__proyecto && r.__proyecto !== proyecto && !r.__emulador && !enEmulador && !bandera(argv, 'permitir-otro-proyecto')) {
        console.error('\n  🛑 El respaldo es del proyecto «' + r.__proyecto + '» y el destino es «' + proyecto + '». Usa --permitir-otro-proyecto si es a propósito.\n'); return SALIDA.seguridad;
    }

    const A = cargarAdmin();
    const { serializar, generarRespaldo } = require('./respaldo-firestore');
    const app = A.initializeApp(enEmulador ? { projectId: proyecto } : { credential: A.applicationDefault(), projectId: proyecto }, 'restaurar-' + process.pid);
    const db = A.getFirestore(app);
    const tipos = { Timestamp: A.Timestamp, GeoPoint: A.GeoPoint, doc: function(ruta) { return db.doc(ruta); } };
    const destino = enEmulador ? 'emulador ' + env.FIRESTORE_EMULATOR_HOST + ' · proyecto ' + proyecto : 'PROYECTO REAL ' + proyecto;

    const plan = await planificar(db, rev.docs, serializar);
    const escribira = plan.crear.length + (modo === 'completo' ? plan.diferente.length : 0);
    log('\n  Destino: ' + destino);
    log('  Plan: ' + plan.crear.length + ' por crear (no existen) · ' + plan.diferente.length + ' distintos' + (restaurar ? (modo === 'completo' ? ' (se SOBRESCRIBEN)' : ' (NO se tocan en modo faltantes)') : '') + ' · ' + plan.igual.length + ' ya iguales');
    plan.diferente.slice(0, 15).forEach(function(d) { log('     distinto: ' + d.ruta); });
    if (plan.diferente.length > 15) log('     … y ' + (plan.diferente.length - 15) + ' más');
    log('  Nada se borra: los documentos del destino que no están en el respaldo se quedan como están.');
    if (simular) { log('\n  (simulación: no se escribió nada)\n'); return SALIDA.ok; }

    const registro = { herramienta: 'restaurar-firestore.js (v5.62)', inicio: new Date().toISOString(), destino: { tipo: enEmulador ? 'emulador' : 'produccion', proyecto: proyecto },
        respaldo: { archivo: path.basename(archivo), sha256Archivo: leido.sha256Archivo, generado: r.__generado, proyecto: r.__proyecto, emulador: !!r.__emulador, huella: rev.resumen.huella || null, integridad: rev.resumen.integridad },
        modo: modo, solo: solo, plan: { crear: plan.crear.length, distintos: plan.diferente.length, iguales: plan.igual.length, omitidos: rev.omitidos.length },
        escritos: { creados: 0, sobrescritos: 0, yaExistian: 0 }, verificacion: null, respaldoPrevio: null, resultado: null, errores: [] };

    if (!escribira) { registro.resultado = 'sin cambios (todo ya coincide)'; registro.fin = new Date().toISOString(); log('\n  ✅ No hay nada que escribir: el destino ya coincide. Registro: ' + guardarRegistro(dirRegistro, registro) + '\n'); return SALIDA.ok; }

    // ─── Confirmación explícita ───
    const fraseEmu = 'RESTAURAR ' + proyecto, fraseProd = 'RESTAURAR ' + proyecto + ' ' + escribira;
    let confirmado = false;
    if (enEmulador) {
        const c = argumento(argv, 'confirmar', null);
        if (c !== null) confirmado = c === fraseEmu;
        else if (process.stdin.isTTY) confirmado = (await preguntar('\n  Escribe «' + fraseEmu + '» para continuar: ')) === fraseEmu;
    } else {
        if (argumento(argv, 'confirmar', null) !== null) log('\n  (--confirmar no se acepta para un proyecto real: hay que escribir la frase)');
        if (process.stdin.isTTY) confirmado = (await preguntar('\n  ⚠️  Vas a escribir ' + escribira + ' documentos en ' + destino + '.\n  Escribe exactamente «' + fraseProd + '»: ')) === fraseProd;
    }
    if (!confirmado) {
        registro.resultado = 'cancelada (sin confirmación)'; registro.fin = new Date().toISOString();
        console.error('\n  🛑 Sin la confirmación exacta no se escribe nada. Registro: ' + guardarRegistro(dirRegistro, registro) + '\n');
        return SALIDA.seguridad;
    }

    // ─── Respaldo previo del destino (para poder deshacer) ───
    try {
        const previo = await generarRespaldo(db, { proyecto: proyecto, emulador: enEmulador });
        fs.mkdirSync(dirRegistro, { recursive: true });
        const fPrevio = path.join(dirRegistro, 'antes-de-restaurar-' + registro.inicio.replace(/[:.]/g, '-').slice(0, 19) + '-' + process.pid + '.json');
        fs.writeFileSync(fPrevio, JSON.stringify(previo.respaldo, null, 1), { encoding: 'utf8', flag: 'wx' });
        registro.respaldoPrevio = { archivo: fPrevio, documentos: previo.cuenta.documentos, huella: previo.respaldo.__integridad.huella };
        log('\n  Respaldo previo del destino: ' + fPrevio + ' (' + previo.cuenta.documentos + ' documentos)');
    } catch (e) {
        registro.resultado = 'cancelada (no se pudo sacar el respaldo previo)'; registro.errores.push(e.message); registro.fin = new Date().toISOString();
        console.error('\n  🛑 No se pudo respaldar el destino antes de escribir: ' + e.message + '. No se escribió nada. Registro: ' + guardarRegistro(dirRegistro, registro) + '\n');
        return SALIDA.error;
    }

    // ─── Escritura y verificación ───
    try {
        const c = await escribir(db, tipos, plan.crear, 'crear', registro);
        registro.escritos.creados = c.hechos; registro.escritos.yaExistian = c.yaExistian;
        if (modo === 'completo') registro.escritos.sobrescritos = (await escribir(db, tipos, plan.diferente, 'sobrescribir', registro)).hechos;
        const comprobar = modo === 'completo' ? plan.crear.concat(plan.diferente, plan.igual) : plan.crear.concat(plan.igual);
        const yaExistian = new Set(registro.errores.filter(function(x) { return /^Ya existía/.test(x); }).map(function(x) { return x.replace(/^Ya existía \(no se tocó\): /, ''); }));
        const fallidos = await verificar(db, comprobar, serializar, yaExistian);
        registro.verificacion = { comprobados: comprobar.length, identicos: comprobar.length - fallidos.length, fallidos: fallidos };
        registro.resultado = fallidos.length ? 'completada con diferencias' : 'completada y verificada';
    } catch (e) {
        registro.resultado = 'fallida'; registro.errores.push(e.message);
    }
    registro.fin = new Date().toISOString();
    const fReg = guardarRegistro(dirRegistro, registro);
    log('  Escritos: ' + registro.escritos.creados + ' creados · ' + registro.escritos.sobrescritos + ' sobrescritos' + (registro.escritos.yaExistian ? ' · ' + registro.escritos.yaExistian + ' ya existían (no se tocaron)' : ''));
    if (registro.verificacion) log('  Verificación: ' + registro.verificacion.identicos + '/' + registro.verificacion.comprobados + ' documentos idénticos al respaldo');
    log((registro.resultado === 'completada y verificada' ? '\n  ✅ ' : '\n  ❌ ') + 'Restauración ' + registro.resultado + '. Registro: ' + fReg + '\n');
    return registro.resultado === 'completada y verificada' ? SALIDA.ok : SALIDA.error;
}

module.exports = { revisar, aplanar, deserializar, canonico, coleccionesDelEsquema, leerRespaldo, listar, planificar, principal, SALIDA };

if (require.main === module) {
    principal(process.argv.slice(2)).then(function(c) { process.exit(c); }).catch(function(e) { console.error('\n  ❌ Falló la restauración: ' + (e && e.message ? e.message : e) + '\n'); process.exit(SALIDA.error); });
}

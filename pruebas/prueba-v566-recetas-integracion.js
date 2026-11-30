/**
 * prueba-v566-recetas-integracion.js — v5.66: recetas duplicadas, contra Firestore real (emulador) con las reglas.
 * ═══════════════════════════════════════════════════════════════════════════
 * El recetario de producción (copia de la PC, 30-nov-2026) tenía 2,306 recetas: 1,344 PV únicos y 962 copias
 * idénticas con otro id. Aquí se reproduce con datos FICTICIOS y se ejercita el código REAL de
 * js/20 (_mergeArrayByIdPreferCloud), js/50 (publicar, recibir, suscribirse) y js/91 (unificar):
 *
 *   A ★ Un dispositivo 5.66 que recibe el documento duplicado muestra cada receta una vez.
 *   B ★ Publicar sube la lista sin copias y el contenido de cada PV no cambia.
 *   C ★ Un dispositivo con la lista vieja duplicada en memoria recibe la publicación y no la vuelve a duplicar.
 *   D ★ La causa: recetas creadas con otro id antes de que llegara la nube NO se suman a las de la nube.
 *   E   PV iguales con contenido distinto se conservan (no se borra nada que no sea idéntico).
 *   F ★ Sin conexión: se edita y publica, al reconectar llega a la nube y al otro dispositivo, sin copias.
 *   G   Recibir dos veces la misma publicación no cambia nada (idempotente).
 *
 *   npx firebase emulators:exec --only firestore --project demo-barinventory \
 *     "node pruebas/prueba-v566-recetas-integracion.js"
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';

const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const PROJECT_ID = 'demo-barinventory';
let fallos = 0, total = 0;
function chk(nombre, ok, detalle) {
    total++;
    if (ok) console.log('  ✅ ' + nombre);
    else { fallos++; console.error('  ❌ ' + nombre + (detalle ? '  ← ' + detalle : '')); }
}
const esperar = (ms) => new Promise(r => setTimeout(r, ms));
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
async function esperarQue(fn, ms) {
    const limite = Date.now() + (ms || 5000);
    while (Date.now() < limite) { if (fn()) return true; await esperar(30); }
    return fn();
}
function extraerFuncion(fuente, nombre) {
    const m = new RegExp('(async\\s+)?function ' + nombre + '\\(').exec(fuente);
    if (!m) throw new Error('No se encontró ' + nombre);
    let nivel = 0, dentro = false;
    for (let j = m.index; j < fuente.length; j++) {
        if (fuente[j] === '{') { nivel++; dentro = true; }
        else if (fuente[j] === '}') { nivel--; if (dentro && nivel === 0) return fuente.slice(m.index, j + 1); }
    }
    throw new Error('No se pudo delimitar ' + nombre);
}
function tramo(fuente, desde, hasta) {
    const a = fuente.indexOf(desde), b = fuente.indexOf(hasta, a);
    if (a < 0 || b < 0) throw new Error('No se encontró el tramo ' + desde);
    return fuente.slice(a, b);
}

// ── Datos ficticios con la forma real: dos lotes de la misma carta (ids distintos), algunos triples ──
const ING = (i) => [{ productoId: 'P' + (i % 40), cantidad: 1.5, uom: 'oz' }, { productoId: 'P' + ((i + 7) % 40), cantidad: 60, uom: 'ml' }];
function receta(i, lote, extra) {
    return Object.assign({ id: 'rec_' + lote + '_' + i, pv: 'PVB10' + String(1000 + i), nombre: 'FICTICIA ' + i + (i % 3 ? ' BOTELLA' : ' COPA'),
        categoria: 'DESTILADOS', activa: true, ingredientes: ING(i), metodo: '', cristaleria: '', hielo: '', decoracion: '', _v: 1,
        creadoPor: 'jefe', creadoEn: (lote === 'sep' ? 1790000000000 : 1795000000000) + i, actualizadoPor: 'jefe', actualizadoEn: 1795000000000 + i }, extra || {});
}
const UNICAS = 120;
const original = Array.from({ length: UNICAS }, (_, i) => receta(i, 'sep'));
const copias = Array.from({ length: 100 }, (_, i) => receta(i, 'nov'));                 // 100 copias idénticas, otro id
const triples = Array.from({ length: 5 }, (_, i) => receta(i, 'oct', { creadoEn: 1793000000000 + i }));
const duplicadoEnNube = original.concat(copias, triples);                                // 225 = 120 + 105 copias
const firmaPV = (lista) => { const m = {}; lista.forEach(r => { m[r.pv] = JSON.stringify([r.nombre, r.ingredientes, r.activa]); }); return m; };

function montar(db, uid, deviceId) {
    const avisos = [];
    const almacen = { _d: {}, getItem(k) { return this._d[k] === undefined ? null : this._d[k]; },
        setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
    const idb = {};
    const deps = {
        _db: db, currentUserUid: uid, _deviceId: deviceId, recetas: [], activeTab: 'inicio', localStorage: almacen,
        hasPermission: () => true, showNotification: (t) => avisos.push(String(t)), renderTab() {}, saveToLocalStorage() { deps._guardados = (deps._guardados || 0) + 1; },
        crearNotificacion: async () => {}, consumoTeoricoInvalidar() {}, _idbGet: (k) => Promise.resolve(idb[k] === undefined ? null : idb[k]),
        _idbSet: (k, v) => { idb[k] = JSON.parse(JSON.stringify(v)); return Promise.resolve(); }, _unsubRecetario: null,
        console: { warn() {}, error: (...a) => { if (process.env.DEPURAR) console.error('[app]', ...a); }, info() {}, log() {} },
        Map, Set, JSON, Number, String, Array, Infinity, Promise, Date, Math, Object, parseInt, setTimeout
    };
    deps.window = deps;
    const per = leer('js/20-persistencia.js'), roles = leer('js/50-roles-permisos.js'), rec = leer('js/91-recetario.js');
    const codigo =
        extraerFuncion(per, '_comparaVersion') + '\n' + extraerFuncion(per, '_mergeArrayByIdPreferCloud') + '\n' +
        extraerFuncion(rec, '_pareceCodigoPV') + '\n' + extraerFuncion(rec, '_migrarRecetasNomenclatura') + '\n' +
        tramo(rec, '        function _recetaClavePV(', '        // ── Navegación de la pestaña') + '\n' +
        tramo(roles, '        // v5.66 — true cuando este dispositivo ya recibió', '        function subscribeRecetarioUsuario(') + '\n' +
        extraerFuncion(roles, 'publicarRecetarioFirestore') + '\n' + extraerFuncion(roles, 'subscribeRecetarioAdmin') + '\n' +
        '; return { publicar: publicarRecetarioFirestore, suscribir: subscribeRecetarioAdmin, aplicar: _aplicarSnapshotRecetario, ' +
        '  unificar: _consolidarRecetasDuplicadas, conflictos: () => _recetasConflictoPV, nubeLista: () => (!_db || _recetarioNubeRecibida) };';
    const api = new Function('deps', 'with (deps) {\n' + codigo + '\n}')(deps);
    api.deps = deps; api.avisos = avisos; api.idb = idb;
    api.soltar = () => { if (typeof deps._unsubRecetario === 'function') deps._unsubRecetario(); };
    return api;
}

async function main() {
    const testEnv = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: { rules: leer('firestore.rules'), host: 'localhost', port: 8080 }
    });
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const d = ctx.firestore();
        await d.doc('usuarios/jefe').set({ uid: 'jefe', role: 'ADMIN', status: 'activo' });
        await d.doc('recetario/recetas').set({ recetas: duplicadoEnNube, publicadoPor: 'jefe', publicadoEn: 1796000000000, version: 1796000000000 });
    });
    const leerNube = async () => { let r; await testEnv.withSecurityRulesDisabled(async (ctx) => { r = (await ctx.firestore().doc('recetario/recetas').get()).data(); }); return r; };

    // ═══ A · PC con la 5.66 recibe el documento duplicado ═══
    const dbPC = testEnv.authenticatedContext('jefe').firestore();
    const pc = montar(dbPC, 'jefe', 'pc');
    chk('Antes de recibir la nube, el importador está bloqueado (era la causa de las copias)', pc.nubeLista() === false);
    pc.suscribir();
    await esperarQue(() => pc.deps.recetas.length > 0);
    chk('★ A · Llegan 225 recetas de la nube (120 PV + 105 copias) y en el dispositivo quedan 120, una por PV',
        pc.deps.recetas.length === UNICAS && new Set(pc.deps.recetas.map(r => r.pv)).size === UNICAS, String(pc.deps.recetas.length));
    chk('A · Ya recibió la nube: el importador se habilita', pc.nubeLista() === true);
    chk('A · Se conserva el id más antiguo de cada receta (el de septiembre, igual en todos los dispositivos)', pc.deps.recetas.every(r => /^rec_sep_/.test(r.id)));
    await esperarQue(() => Array.isArray(pc.idb.recetasRetiradas));
    chk('A · Las 105 copias retiradas quedan completas en IndexedDB (recetasRetiradas) para revertir',
        Array.isArray(pc.idb.recetasRetiradas) && pc.idb.recetasRetiradas.length === 105 && pc.idb.recetasRetiradas.every(e => e.receta && e.receta.ingredientes && e.conservadaId), String((pc.idb.recetasRetiradas || []).length));
    chk('A · El contenido de cada PV es idéntico al de la nube (ingredientes, cantidades, unidades)', JSON.stringify(firmaPV(pc.deps.recetas)) === JSON.stringify(firmaPV(duplicadoEnNube)));
    let nube = await leerNube();
    chk('A · Recibir NO escribe en la nube (sigue igual hasta que alguien publique)', nube.recetas.length === 225);

    // ═══ B · Publicar ═══
    await pc.publicar();
    nube = await leerNube();
    chk('★ B · Publicar sube 120 recetas, sin PV repetido', nube.recetas.length === UNICAS && new Set(nube.recetas.map(r => r.pv)).size === UNICAS, String(nube.recetas.length));
    chk('B · Mismo contenido por PV que antes de publicar', JSON.stringify(firmaPV(nube.recetas)) === JSON.stringify(firmaPV(duplicadoEnNube)));
    chk('B · El dispositivo que publica recuerda su versión (no vuelve a mezclar su propia publicación)', pc.deps.localStorage.getItem('inventarioApp_recetarioVersion') === String(nube.version));
    await esperar(300);
    chk('B · Su propia publicación no le cambia la lista', pc.deps.recetas.length === UNICAS);
    await pc.publicar(); nube = await leerNube();
    chk('B · Publicar otra vez no agrega nada', nube.recetas.length === UNICAS);

    // ═══ C · Teléfono que todavía tenía la lista duplicada (5.65) ═══
    const dbTel = testEnv.authenticatedContext('jefe').firestore();
    const tel = montar(dbTel, 'jefe', 'tel');
    tel.deps.recetas = JSON.parse(JSON.stringify(duplicadoEnNube));
    tel.suscribir();
    await esperarQue(() => tel.nubeLista() && tel.deps.recetas.length <= UNICAS);
    chk('★ C · El teléfono con 225 en memoria recibe la publicación limpia y queda en 120 (las copias locales no se re-agregan)', tel.deps.recetas.length === UNICAS, String(tel.deps.recetas.length));
    chk('C · PC y teléfono muestran exactamente los mismos registros', JSON.stringify(tel.deps.recetas.map(r => r.id).sort()) === JSON.stringify(pc.deps.recetas.map(r => r.id).sort()));

    // ═══ D · La causa: un dispositivo creó las mismas recetas con OTRO id antes de recibir la nube ═══
    const dbNuevo = testEnv.authenticatedContext('jefe').firestore();
    const nuevo = montar(dbNuevo, 'jefe', 'nuevo');
    nuevo.deps.recetas = original.map((r, i) => receta(i, 'dic'));       // mismo contenido, ids nuevos (como un importe «todo Nuevo»)
    nuevo.suscribir();
    await esperarQue(() => nuevo.nubeLista());
    await esperar(200);
    chk('★ D · Al llegar la nube NO se suman: 120 recetas, no 240', nuevo.deps.recetas.length === UNICAS && new Set(nuevo.deps.recetas.map(r => r.pv)).size === UNICAS, String(nuevo.deps.recetas.length));
    await nuevo.publicar(); nube = await leerNube();
    chk('D · …y su publicación tampoco duplica la nube', nube.recetas.length === UNICAS, String(nube.recetas.length));

    // ═══ E · Mismo PV con contenido distinto: se conservan los dos ═══
    const listaE = JSON.parse(JSON.stringify(original.slice(0, 10)));
    listaE.push(receta(3, 'nov', { ingredientes: [{ productoId: 'P9', cantidad: 2, uom: 'oz' }] }));      // mismo PV, otra receta
    listaE.push({ id: 'manual_1', nombre: 'FICTICIA 3 COPA', categoria: '', activa: true, ingredientes: [] }); // mismo nombre, sin PV
    const nE = pc.unificar(listaE, 'prueba');
    chk('E · Mismo PV con ingredientes distintos y mismo nombre sin PV: no se retira nada y se cuenta 1 conflicto', nE === 0 && listaE.length === 12 && pc.conflictos() === 1, nE + ' / ' + listaE.length + ' / ' + pc.conflictos());

    // ═══ F · Sin conexión ═══
    await esperarQue(() => tel.deps.localStorage.getItem('inventarioApp_recetarioVersion') === String(nube.version));
    await dbPC.disableNetwork();
    const r0 = pc.deps.recetas.find(r => r.pv === 'PVB101005');
    r0.ingredientes = [{ productoId: 'P1', cantidad: 2, uom: 'oz' }]; r0._v = 2; r0.actualizadoEn = Date.now();
    const pub = pc.publicar();                                   // queda pendiente en la cola de Firestore
    await esperar(400);
    nube = await leerNube();
    chk('F · Sin red la publicación queda pendiente (la nube aún no la tiene)', !nube.recetas.find(r => r.pv === 'PVB101005' && r._v === 2));
    await dbPC.enableNetwork();
    await pub;
    nube = await leerNube();
    chk('★ F · Al reconectar la edición llega a la nube, con 120 recetas', nube.recetas.length === UNICAS && nube.recetas.find(r => r.pv === 'PVB101005')._v === 2, String(nube.recetas.length));
    await esperarQue(() => { const t = tel.deps.recetas.find(r => r.pv === 'PVB101005'); return t && t._v === 2; });
    chk('★ F · El teléfono recibe la edición y sigue en 120', tel.deps.recetas.length === UNICAS && tel.deps.recetas.find(r => r.pv === 'PVB101005').ingredientes[0].cantidad === 2, String(tel.deps.recetas.length));

    // ═══ G · Idempotente ═══
    const antesG = JSON.stringify(tel.deps.recetas);
    tel.aplicar({ exists: true, data: () => ({ recetas: nube.recetas, version: nube.version + 1 }) });
    tel.aplicar({ exists: true, data: () => ({ recetas: nube.recetas, version: nube.version + 2 }) });
    chk('G · Recibir dos veces lo mismo no cambia la lista', JSON.stringify(tel.deps.recetas) === antesG);

    [pc, tel, nuevo].forEach(d => d.soltar());
    await testEnv.cleanup();
    console.log('\n  ' + total + ' comprobaciones · ' + (total - fallos) + ' pasaron · ' + fallos + ' fallaron\n');
    process.exit(fallos ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });

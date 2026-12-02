/**
 * prueba-dos-dispositivos-integracion.js — v5.67 · La MISMA cuenta en la PC y
 * en el teléfono ve el MISMO número, y un aparato atrasado no borra lo que
 * corrigió el otro.
 * ═══════════════════════════════════════════════════════════════════════════
 * Contra Firestore REAL (emulador) con firestore.rules aplicadas y con el
 * código REAL de js/40-firestore.js (syncMyAuditoriaToFirestore) y de
 * js/45-inventario-datos.js (subscribeMyAuditoria).
 *
 * EL DEFECTO (reportado por Eduardo, 1-dic-2026): lo que se corrige desde el
 * muestreo / Físico vs Sistema en la PC no aparece igual en el teléfono.
 *   Las dos pantallas de la misma cuenta escriben el MISMO documento
 *   userAuditoria/{uid}, pero cada aparato guarda su conteo en memoria
 *   (myAuditoriaConteo) y el listener propio nunca lo actualizaba desde la
 *   nube: solo leía sesión, desbloqueos y reaperturas. Resultado:
 *     · el teléfono seguía mostrando el número viejo (Lista de reconteo,
 *       modal de conteo), y
 *     · al guardar CUALQUIER otro producto, el teléfono subía su mapa entero
 *       con merge y REGRESABA en el servidor la corrección de la PC.
 *
 *   D1 ★ La corrección de la PC sobrevive a que el teléfono suba otro conteo.
 *   D2 ★ Tras subir, el teléfono tiene el número de la PC (mismo número).
 *   D3 ★ Sin que el teléfono guarde nada, el listener le trae la corrección.
 *   D4   Si el teléfono vuelve a contar DESPUÉS, gana el teléfono (no se
 *        congela el primer valor): gana el más reciente, como en el cierre.
 *   D5   Lo de un inventario anterior no se mezcla con el vigente.
 *
 *   npx firebase emulators:exec --only firestore --project demo-barinventory \
 *     "node pruebas/prueba-dos-dispositivos-integracion.js"
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';

const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const compat = require('firebase/compat/app');
require('firebase/compat/firestore');
const fb = compat.default || compat;
const fs   = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const PROJECT_ID = 'demo-barinventory';
const DOC_ID = 'barra-principal';
const R = 'inventarioApp/' + DOC_ID;

const casos = [];
function chk(n, ok, d) { casos.push({ n, ok: !!ok, d: d || '' }); }
function leer(f) { return fs.readFileSync(path.join(RAIZ, f), 'utf8'); }
const esperar = (ms) => new Promise(r => setTimeout(r, ms));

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

/** Un aparato: su propia memoria y su propio localStorage, la cuenta 'jefe'. */
function montar(db, uid, sesion, rol) {
    const datos = leer('js/45-inventario-datos.js');
    const avisos = [];
    const deps = {
        navigator: { onLine: true }, _db: db, FIRESTORE_DOC_ID: DOC_ID, currentUserUid: uid,
        AREAS_CONTEO: ['almacen', 'barra1', 'barra2'],
        myAuditoriaConteo: {}, myAuditoriaStatus: {}, myAuditoriaUnlocks: {}, myAuditoriaFinalizadas: {},
        _auditoriaSessionId: sesion, _auditSyncPending: false, _unsubMyAuditoria: null,
        isAdmin: () => true, hasPermission: () => true, puedeVerConteosAjenos: () => true,
        allUsersAuditoria: {}, auditoriaConteo: {}, _unsubAllUsers: null, _adminRenderTimer: null, activeTab: 'inicio',
        handleAuditSessionChange: () => ({ procesado: false }),
        showNotification: (t) => avisos.push(String(t)),
        renderTab() {}, saveToLocalStorage() {},
        firebase: fb, _auth: { currentUser: { uid: uid, email: uid + '@barra.mx' } },
        localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
        console: { warn() {}, error() {}, info() {}, log() {} },
        setTimeout: setTimeout, clearTimeout: clearTimeout
    };
    if (rol === 'subjefe') { deps.isAdmin = () => false; deps.puedeVerConteosAjenos = () => true; }
    deps.window = deps;
    const codigo =
        extraerFuncion(leer('js/30-indexeddb.js'), '_contarEntradasConteo') + '\n' +
        leer('js/40-firestore.js') + '\n' +
        extraerFuncion(datos, 'subscribeMyAuditoria') + '\n' +
        extraerFuncion(leer('js/00-nucleo.js'), 'estadoAreasVacio') + '\n' +
        extraerFuncion(datos, 'subscribeAllUsersAuditoria') + '\n' +
        extraerFuncion(datos, '_abiertasDivergen') + '\n' +
        extraerFuncion(datos, '_recalcAdminAggregatedConteo') + '\n' +
        // Sin nombrar funciones nuevas: así la prueba corre también contra el
        // código anterior y demuestra qué fallaba.
        '; return { syncMyAuditoriaToFirestore, subscribeMyAuditoria, subscribeAllUsersAuditoria };';
    const api = new Function('deps', 'with (deps) {\n' + codigo + '\n}')(deps);
    api.deps = deps; api.avisos = avisos;
    return api;
}

async function main() {
    const testEnv = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: { rules: leer('firestore.rules'), host: 'localhost', port: 8080 }
    });
    const servidor = async () => {
        let d;
        await testEnv.withSecurityRulesDisabled(async (ctx) => { d = (await ctx.firestore().doc(R + '/userAuditoria/jefe').get()).data(); });
        return d || {};
    };
    try {
        await testEnv.clearFirestore();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const d = ctx.firestore();
            await d.doc('usuarios/jefe').set({ uid: 'jefe', role: 'ADMIN', status: 'activo' });
            await d.doc(R).set({ _auditoriaSessionId: 'S1', _auditoriaStartedBy: 'jefe', _lastModified: 1 });
            await d.doc(R + '/inventories/S1').set({ inventoryId: 'S1', numero: 7, estado: 'SINCRONIZADO', fechaCreacion: 1 });
        });

        // Los dos aparatos arrancan con el mismo conteo ya sincronizado.
        const base = { P1: { barra1: { enteras: 5, abiertas: [], _ts: 1000 } } };
        const pc  = montar(testEnv.authenticatedContext('jefe').firestore(), 'jefe', 'S1');
        const tel = montar(testEnv.authenticatedContext('jefe').firestore(), 'jefe', 'S1');
        pc.deps.myAuditoriaConteo  = JSON.parse(JSON.stringify(base));
        tel.deps.myAuditoriaConteo = JSON.parse(JSON.stringify(base));
        await pc.syncMyAuditoriaToFirestore();

        // La PC corrige P1/barra1 a 7 desde el muestreo / Físico vs Sistema.
        pc.deps.myAuditoriaConteo.P1.barra1 = { enteras: 7, abiertas: [], _ts: 2000, _fvs: true };
        await pc.syncMyAuditoriaToFirestore();
        let s = await servidor();
        chk('Arranque: la corrección de la PC llega al servidor (7)', s.conteo && s.conteo.P1.barra1.enteras === 7, JSON.stringify(s.conteo));

        // ── D1/D2: el teléfono (atrasado) guarda OTRO producto ──────────────
        tel.deps.myAuditoriaConteo.P2 = { almacen: { enteras: 3, abiertas: [], _ts: 3000 } };
        await tel.syncMyAuditoriaToFirestore();
        s = await servidor();
        chk('★ D1 · La corrección de la PC sigue en el servidor después de que el teléfono sube otro conteo',
            s.conteo && s.conteo.P1 && s.conteo.P1.barra1.enteras === 7, 'servidor P1/barra1 = ' + JSON.stringify(s.conteo && s.conteo.P1));
        chk('D1 · Y lo nuevo del teléfono también quedó (P2 = 3)',
            s.conteo && s.conteo.P2 && s.conteo.P2.almacen.enteras === 3, JSON.stringify(s.conteo && s.conteo.P2));
        chk('★ D2 · Tras subir, el teléfono muestra el mismo número que la PC (7)',
            tel.deps.myAuditoriaConteo.P1.barra1.enteras === 7, 'teléfono P1/barra1 = ' + JSON.stringify(tel.deps.myAuditoriaConteo.P1.barra1));

        // ── D3: sin guardar nada, el listener trae la corrección ────────────
        const tel2 = montar(testEnv.authenticatedContext('jefe').firestore(), 'jefe', 'S1');
        tel2.deps.myAuditoriaConteo = JSON.parse(JSON.stringify(base));
        tel2.subscribeMyAuditoria();
        await esperar(800);
        chk('★ D3 · El listener del teléfono le trae la corrección de la PC sin que guarde nada',
            tel2.deps.myAuditoriaConteo.P1.barra1.enteras === 7, 'teléfono P1/barra1 = ' + JSON.stringify(tel2.deps.myAuditoriaConteo.P1.barra1));
        chk('D3 · …y también lo que el otro aparato contó y este no tenía (P2)',
            tel2.deps.myAuditoriaConteo.P2 && tel2.deps.myAuditoriaConteo.P2.almacen.enteras === 3, JSON.stringify(tel2.deps.myAuditoriaConteo.P2));
        if (typeof tel2.deps._unsubMyAuditoria === 'function') tel2.deps._unsubMyAuditoria();

        // ── D4: un reconteo POSTERIOR en el teléfono gana ───────────────────
        tel.deps.myAuditoriaConteo.P1.barra1 = { enteras: 6, abiertas: [], _ts: 4000 };
        await tel.syncMyAuditoriaToFirestore();
        s = await servidor();
        chk('D4 · Si el teléfono vuelve a contar después (6), gana el más reciente',
            s.conteo.P1.barra1.enteras === 6, 'servidor P1/barra1 = ' + JSON.stringify(s.conteo.P1.barra1));
        chk('D4 · El registro no queda mezclado: el 6 del teléfono no hereda la marca _fvs de la corrección de la PC',
            s.conteo.P1.barra1._fvs === undefined, JSON.stringify(s.conteo.P1.barra1));
        await pc.syncMyAuditoriaToFirestore();
        s = await servidor();
        chk('D4 · Y la PC, con su 7 más viejo, ya no lo regresa (6 se queda)',
            s.conteo.P1.barra1.enteras === 6 && pc.deps.myAuditoriaConteo.P1.barra1.enteras === 6,
            'servidor = ' + JSON.stringify(s.conteo.P1.barra1) + ' · PC = ' + JSON.stringify(pc.deps.myAuditoriaConteo.P1.barra1));

        // ── D6: en modo ADMIN no hay listener propio; el de todos los conteos
        //        trae al aparato lo que la misma cuenta corrigió en el otro ──
        const telAdmin = montar(testEnv.authenticatedContext('jefe').firestore(), 'jefe', 'S1');
        telAdmin.deps.myAuditoriaConteo = JSON.parse(JSON.stringify(base));
        telAdmin.subscribeAllUsersAuditoria();
        await esperar(800);
        chk('★ D6 · Admin: el listener de todos los conteos trae a SU conteo la corrección del otro aparato (6)',
            telAdmin.deps.myAuditoriaConteo.P1.barra1.enteras === 6, 'teléfono admin P1/barra1 = ' + JSON.stringify(telAdmin.deps.myAuditoriaConteo.P1.barra1));
        chk('D6 · …y el consolidado (Físico vs Sistema) muestra lo mismo',
            telAdmin.deps.auditoriaConteo.P1 && telAdmin.deps.auditoriaConteo.P1.barra1.enteras === 6, JSON.stringify(telAdmin.deps.auditoriaConteo.P1));
        if (typeof telAdmin.deps._unsubAllUsers === 'function') telAdmin.deps._unsubAllUsers();

        // ── D7: un Subjefe con inventory.viewAll (no admin) ve el consolidado ──
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const d = ctx.firestore();
            await d.doc('roles/SUBJEFE_BARRA').set({ roleId: 'SUBJEFE_BARRA', nombre: 'Subjefe', esSistema: true, permissions: ['inventory.count', 'inventory.viewAll'] });
            await d.doc('usuarios/sub1').set({ uid: 'sub1', role: 'SUBJEFE_BARRA', status: 'activo' });
        });
        const sub = montar(testEnv.authenticatedContext('sub1').firestore(), 'sub1', 'S1', 'subjefe');
        sub.subscribeAllUsersAuditoria();
        await esperar(800);
        chk('★ D7 · Un Subjefe con viewAll (no admin) recibe en vivo el consolidado: el mismo 6 que la PC del admin',
            sub.deps.auditoriaConteo.P1 && sub.deps.auditoriaConteo.P1.barra1.enteras === 6,
            'subjefe ve ' + JSON.stringify(sub.deps.auditoriaConteo.P1) + ' · avisos: ' + sub.avisos.join(' | '));
        if (typeof sub.deps._unsubAllUsers === 'function') sub.deps._unsubAllUsers();

        // ── D5: nada de un inventario anterior entra al vigente ─────────────
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const d = ctx.firestore();
            await d.doc(R).set({ _auditoriaSessionId: 'S2', _lastModified: 2 }, { merge: true });
            await d.doc(R + '/inventories/S2').set({ inventoryId: 'S2', numero: 8, estado: 'SINCRONIZADO', fechaCreacion: 2 });
        });
        const nuevo = montar(testEnv.authenticatedContext('jefe').firestore(), 'jefe', 'S2');
        nuevo.deps.myAuditoriaConteo = { P3: { barra2: { enteras: 1, abiertas: [], _ts: 5000 } } };
        await nuevo.syncMyAuditoriaToFirestore();
        s = await servidor();
        chk('D5 · Al pasar al inventario nuevo, el conteo del anterior (P1, P2) no se mezcla',
            s.sessionId === 'S2' && !s.conteo.P1 && !s.conteo.P2 && s.conteo.P3 && !nuevo.deps.myAuditoriaConteo.P1,
            JSON.stringify(s.conteo));
    } finally {
        await testEnv.cleanup();
    }

    const fallos = casos.filter(c => !c.ok);
    casos.forEach(c => console.log((c.ok ? '  ✅ ' : '  ❌ ') + c.n + (c.ok ? '' : '  ← ' + c.d)));
    console.log('\n  ' + casos.length + ' comprobaciones de integración · ' + (casos.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
    process.exit(fallos.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });

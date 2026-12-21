/**
 * prueba-v569-bartender-correccion-integracion.js — v5.69 · El bartender ve,
 * en su «Lista de reconteo», el número que administración corrigió.
 * ═══════════════════════════════════════════════════════════════════════════
 * Decisión de Eduardo (2-dic-2026). Contra Firestore REAL (emulador) con
 * firestore.rules aplicadas y con el código REAL de js/85-ui-inventario-fisico.js
 * (lista de muestreo, _muestreoPublicarCorreccion y renderMuestreoConteo).
 *
 *   B1 ★ Administración publica su corrección de un producto de la lista y el
 *        bartender, con SU cuenta, la lee en el documento del inventario.
 *   B2 ★ La «Lista de reconteo» del bartender muestra su conteo Y
 *        «Administración: 7».
 *   B3   Un producto que NO está en la lista no se publica (el resto del
 *        inventario sigue en conteo ciego).
 *   B4 ★ Un bartender no puede publicar (ni por la app ni escribiendo directo).
 *   B5   Quitar el producto de la lista retira también su corrección.
 *
 *   npx firebase emulators:exec --only firestore --project demo-barinventory \
 *     "node pruebas/prueba-v569-bartender-correccion-integracion.js"
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';

const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
const compat = require('firebase/compat/app');
require('firebase/compat/firestore');
const fb = compat.default || compat;
const fs   = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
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

function montar(db, uid, admin) {
    const ui = leer('js/85-ui-inventario-fisico.js');
    const avisos = [];
    const deps = {
        _db: db, FIRESTORE_DOC_ID: DOC_ID, currentUserUid: uid, firebase: fb,
        _inventarioActivo: null, _inventarioActivoId: 'S1', _auditoriaSessionId: 'S1',
        FVS_MUESTREO_LS: 'inventarioApp_fvsMuestreo', FVS_MUESTREO_MAX: 300, _fvsMuestreoCache: null, _fvsMuestreoMigrado: true,
        AREAS_CONTEO: ['almacen', 'barra1', 'barra2'],
        areasAuditoria: { almacen: 'Almacén', barra1: 'Barra Restaurante', barra2: 'Barra Bar' },
        products: [{ id: 'P1', name: 'TEQUILA', unit: 'PZA', group: 'Tequila' }, { id: 'P2', name: 'GINEBRA', unit: 'PZA', group: 'Ginebra' }],
        myAuditoriaConteo: {}, _mcVista: { grupo: null, rev: 'todos' },
        isAdmin: () => admin, hasPermission: () => true, tieneConversion: () => false,
        inventarioAbierto: (inv) => !!inv && inv.estado === 'SINCRONIZADO',
        UI: { cabecera: (t) => '<header>' + t + '</header>' },
        escapeHtml: (x) => String(x), showNotification: (t) => avisos.push(String(t)), renderTab() {},
        localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
        console: { warn() {}, error() {}, info() {}, log() {} }
    };
    deps.window = deps;
    const nombres = ['_fvsMuestreoEnNube', '_fvsMuestreoLocalLeer', '_fvsMuestreo', '_fvsMuestreoMigrarLocal', '_fvsMuestreoPuedeEditar',
                     '_fvsMuestreoRef', '_fvsMuestreoCambiar', 'fvsMuestreoQuitar', '_muestreoPublicarCorreccion',
                     '_fvsAreasLista', '_fvsEtiquetaArea', '_fvsUsaBotella', '_fvsFmtCant', '_fvsDesglose',
                     '_muestreoConteoIds', '_muestreoConteoPuede', '_muestreoMiRegistro', '_muestreoTotal',
                     '_mcProd', '_mcPublicado', '_mcIdsFiltrados', '_mcTotalesHtml', '_mcFiltrosHtml', '_mcTarjetaHtml', 'renderMuestreoConteo'];
    const codigo = nombres.map(n => extraerFuncion(ui, n)).join('\n') +
        '\n; return { _muestreoPublicarCorreccion, fvsMuestreoQuitar, renderMuestreoConteo };';
    const api = new Function('deps', 'with (deps) {\n' + codigo + '\n}')(deps);
    api.deps = deps; api.avisos = avisos;
    /** Lo que haría el listener de inventories/{id}: traer el documento vigente. */
    api.recargar = async () => { deps._inventarioActivo = (await db.doc(R + '/inventories/S1').get()).data(); };
    return api;
}

async function main() {
    const testEnv = await initializeTestEnvironment({
        projectId: 'demo-barinventory',
        firestore: { rules: leer('firestore.rules'), host: 'localhost', port: 8080 }
    });
    try {
        await testEnv.clearFirestore();
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const d = ctx.firestore();
            await d.doc('usuarios/jefe').set({ uid: 'jefe', role: 'ADMIN', status: 'activo' });
            await d.doc('usuarios/bart1').set({ uid: 'bart1', role: 'BARTENDER', status: 'activo' });
            await d.doc('roles/BARTENDER').set({ roleId: 'BARTENDER', nombre: 'Bartender', esSistema: true, permissions: ['inventory.count'] });
            await d.doc(R).set({ _auditoriaSessionId: 'S1', _lastModified: 1 });
            await d.doc(R + '/inventories/S1').set({ inventoryId: 'S1', numero: 9, estado: 'SINCRONIZADO', fechaCreacion: 1,
                muestreo: { ids: ['P1'], revisados: {} } });
        });

        const admin = montar(testEnv.authenticatedContext('jefe').firestore(), 'jefe', true);
        const bart  = montar(testEnv.authenticatedContext('bart1').firestore(), 'bart1', false);
        await admin.recargar();

        // ── B1 ──
        const pub = admin._muestreoPublicarCorreccion('P1', 'barra1', { enteras: 7, abiertas: [] });
        await esperar(400);
        await bart.recargar();
        const corr = (((bart.deps._inventarioActivo || {}).muestreo || {}).corregidos || {});
        chk('★ B1 · Administración publica y el bartender (con SU cuenta) lee la corrección: P1/barra1 = 7',
            pub === true && corr.P1 && corr.P1.barra1 && corr.P1.barra1.enteras === 7 && corr.P1.barra1.por === 'jefe', JSON.stringify(corr));

        // ── B2 ──
        bart.deps.myAuditoriaConteo = { P1: { barra1: { enteras: 5, abiertas: [], _ts: 1 } } };
        const html = bart.renderMuestreoConteo();
        chk('★ B2 · La Lista de reconteo del bartender muestra su conteo (5) y «Administración: 7»',
            /tu conteo/.test(html) && />5</.test(html) && /Admin: 7/.test(html), html.replace(/\s+/g, ' ').slice(0, 600));
        chk('B2 · …también en el nombre accesible del botón (lector de pantalla)', /aria-label="[^"]*· Administración: 7"/.test(html));
        chk('B2 · Un área sin corrección no muestra «Administración»', (html.match(/Admin: /g) || []).length === 1 && (html.match(/Administración: /g) || []).length === 1,   // texto visible + aria-label, solo barra1
            'apariciones: ' + (html.match(/Admin: /g) || []).length + '/' + (html.match(/Administración: /g) || []).length);

        // ── B3 ──
        const fuera = admin._muestreoPublicarCorreccion('P2', 'barra1', { enteras: 3, abiertas: [] });
        await esperar(300); await bart.recargar();
        const corr3 = bart.deps._inventarioActivo.muestreo.corregidos || {};
        chk('B3 · Un producto fuera de la lista NO se publica (sigue en conteo ciego)', fuera === false && !corr3.P2, JSON.stringify(corr3));

        // ── B4 ──
        await bart.recargar();
        const intento = bart._muestreoPublicarCorreccion('P1', 'almacen', { enteras: 99, abiertas: [] });
        chk('★ B4 · El bartender no puede publicar desde la app', intento === false);
        let negado = false;
        try { await assertFails(testEnv.authenticatedContext('bart1').firestore().doc(R + '/inventories/S1').update({ 'muestreo.corregidos.P1.almacen': { enteras: 99 } })); negado = true; } catch (_) { negado = false; }
        chk('★ B4 · …ni escribiendo directo en Firestore (las reglas lo niegan)', negado);

        // ── B5 ──
        await admin.recargar();
        admin.fvsMuestreoQuitar('P1');
        await esperar(400); await bart.recargar();
        const m5 = bart.deps._inventarioActivo.muestreo || {};
        chk('B5 · Quitar P1 de la lista retira también su corrección publicada', !(m5.ids || []).includes('P1') && !((m5.corregidos || {}).P1), JSON.stringify(m5));
    } finally {
        await testEnv.cleanup();
    }
    const fallos = casos.filter(c => !c.ok);
    casos.forEach(c => console.log((c.ok ? '  ✅ ' : '  ❌ ') + c.n + (c.ok ? '' : '  ← ' + c.d)));
    console.log('\n  ' + casos.length + ' comprobaciones de integración · ' + (casos.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
    process.exit(fallos.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });

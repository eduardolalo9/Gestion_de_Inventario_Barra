#!/usr/bin/env node
/**
 * prueba-compras-puente.js — v5.89 · Puente portal → Compras (Eduardo, 23-dic-2026)
 * Código REAL de js/88-compras.js + js/88b-compras-puente.js.
 *   node pruebas/prueba-compras-puente.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const leer = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const casos = []; let fallos = 0;
function chk(n, ok, d) { casos.push({ n, ok: !!ok, d: d || '' }); if (!ok) fallos++; }

const comp = leer('js/88-compras.js'), puente = leer('js/88b-compras-puente.js'), html = leer('index.html'), sw = leer('sw.js');

// Catálogo mínimo: los códigos de la prueba existen y se cuentan en piezas.
const productos = [
    { id: '1060031', name: 'VELVET SODA POMPELO 225 ML CAJA 24 PZ', unit: 'Piezas' },
    { id: '1090013', name: 'AMSTEL ULTRA 325 ML CAJA 24 PZ', unit: 'Piezas' },
    { id: '1130059', name: 'ST GERMAIN 750 ML', unit: 'Piezas' }
];
const notas = [];
let render = 0;
const base = { window: {}, document: { getElementById: () => null, addEventListener() {} }, console: { warn() {}, info() {}, log() {}, error() {} },
               products: productos, compras: [], hasPermission: () => true, showNotification: m => notas.push(m), renderTab() { render++; },
               escapeHtml: s => String(s) };
const ctx = new Proxy(base, { has: (t, k) => typeof k === 'string' && k !== 'ctx' && (k in t || !(k in globalThis)), get: (t, k) => k in t ? t[k] : undefined, set: (t, k, v) => (t[k] = v, true) });
let A;
try {
    A = new Function('ctx', 'with (ctx) {' + leer('js/15-ciclo-semanal.js') + '\n' + comp + '\n' + puente + `
      comprasVerificarDuplicados = async function(p) { p.verificando = false; p.verificacionCompleta = true; };
      return { comprasFilasDesdePortal, comprasPrevisualizarDesdePortal, _parsearExcelCompras,
               pend() { return _comprasImportPendiente; }, vista() { return comprasImportView; } };
    }`)(ctx);
    chk('88-compras.js + 88b-compras-puente.js se ejecutan completos', true);
} catch (e) { chk('88-compras.js + 88b-compras-puente.js se ejecutan completos', false, String(e && e.stack || e)); }

// Entrada tal como la entrega el portal (campos reales de /reports/goods-receipts/{id}).
const entrada = (extra) => Object.assign({
    id: 37581, supplier_code: 'P0012', supplier_name: 'CERVEZAS CUAUHTEMOC MOCTEZUMA', doc_date: '2026-12-22',
    warehouse_code: '12', warehouse_name: 'BARRA MOCHOMOS MONTERREY', sap_doc_num: '32347', status: 'synced', cancelled_at: null,
    items: [
        { item_code: '1090013', item_name: 'AMSTEL ULTRA 325 ML CAJA 24 PZ', uom_code: 'PZA', quantity: '144.000000', price: '20.521458', warehouse_code: '12', discount_percent: '8.226145' },
        { item_code: '1130059', item_name: 'ST GERMAIN 750 ML', uom_code: 'PZA', quantity: '5.000000', price: '818.104000', warehouse_code: '12' }
    ]
}, extra || {});

(async function() {
    if (A) {
        const r = A.comprasFilasDesdePortal([entrada()]);
        chk('Filas: una por partida', r.filas.length === 2 && r.omitidas.length === 0);
        const f = r.filas[0];
        chk('Filas: mismas columnas que el Excel', ['Folio', 'Doc SAP', 'Proveedor', 'Fecha', 'Código', 'Artículo', 'UoM', 'Almacén', 'Cantidad', 'Precio', 'Total línea'].every(k => k in f));
        chk('Filas: folio y Doc SAP del portal', f['Folio'] === '37581' && f['Doc SAP'] === '32347');
        chk('Filas: proveedor y almacén con em-dash', f['Proveedor'] === 'P0012 — CERVEZAS CUAUHTEMOC MOCTEZUMA' && f['Almacén'] === '12 — BARRA MOCHOMOS MONTERREY');
        chk('Filas: números del portal convertidos', f['Cantidad'] === 144 && Math.abs(f['Precio'] - 20.521458) < 1e-9);
        chk('Filas: Total línea = cantidad × precio de lista (sin descuento)', f['Total línea'] === 2955.09);

        const parsed = A._parsearExcelCompras(r.filas);
        chk('Parser real: un grupo con id determinista por Doc SAP', parsed.grupos.length === 1 && parsed.grupos[0].compraId === 'sap-32347');
        chk('Parser real: importe = suma de líneas a precio de lista', parsed.grupos[0].importe === Math.round((2955.09 + 4090.52) * 100) / 100);

        // Omitidas
        const om = A.comprasFilasDesdePortal([
            entrada({ id: 1, status: 'draft' }), entrada({ id: 2, cancelled_at: '2026-12-22' }), entrada({ id: 3, items: [] }), null, entrada({ id: null })
        ]);
        chk('Omite borradores, canceladas, sin partidas y vacías', om.filas.length === 0 && om.omitidas.length === 5);
        chk('Sin arreglo no truena', A.comprasFilasDesdePortal(undefined).filas.length === 0);

        // Partida de otro almacén: el parser real la deja fuera de la barra
        const otro = A.comprasFilasDesdePortal([entrada({ items: [{ item_code: '1060031', item_name: 'X', uom_code: 'PZA', quantity: '1', price: '10', warehouse_code: '11', warehouse_name: 'COCINA' }] })]);
        chk('Partida de cocina: queda fuera de alcance', A._parsearExcelCompras(otro.filas).fueraDeAlcance === 1);

        // Sin Doc SAP: id por folio
        const sinSap = A._parsearExcelCompras(A.comprasFilasDesdePortal([entrada({ sap_doc_num: null })]).filas);
        chk('Sin Doc SAP: id por folio del portal', sinSap.grupos[0].compraId === 'folio-37581');

        // Vista previa completa
        const res = await A.comprasPrevisualizarDesdePortal([entrada(), entrada({ id: 9, status: 'pending' })]);
        const p = A.pend();
        chk('Vista previa: abierta con la entrada', res.ok && A.vista() === 'vista_previa' && p && p.grupos.length === 1);
        chk('Vista previa: marcada como origen portal', p.grupos[0].origen === 'portal' && p.desdePortal === true && p.desdeCarpeta === false);
        chk('Vista previa: fecha de ingreso = fecha del documento', p.grupos[0].fecha === '2026-12-22');
        chk('Vista previa: avisa de la omitida', res.omitidas.length === 1 && notas.some(n => /no se tomaron/.test(n)));
        chk('Vista previa: nada se guarda sin Confirmar', !p.grupos[0].guardada);

        // Permiso
        base.hasPermission = () => false;
        const sp = await A.comprasPrevisualizarDesdePortal([entrada()]);
        chk('Sin permiso purchases.import: no abre nada', sp.ok === false && sp.motivo === 'sin_permiso');
        base.hasPermission = () => true;
    }

    // Conexiones
    chk('Confirmar guarda origen portal cuando viene del puente', /origen: \(g\.origen === 'portal' \? 'portal' : 'excel'\)/.test(comp));
    chk('La tarjeta dice "importada del portal"', /importada del portal/.test(comp));
    chk('index.html carga 88b justo después de 88', /js\/88-compras\.js\?v=[\d.]+"><\/script>\s*<script src="js\/88b-compras-puente\.js\?v=[\d.]+">/.test(html));
    chk('sw.js precachea 88b', /'\.\/js\/88b-compras-puente\.js\?v=' \+ APP_VERSION/.test(sw));

    casos.forEach(c => console.log((c.ok ? '  ✅ ' : '  ❌ ') + c.n + (c.ok || !c.d ? '' : '\n       ' + c.d)));
    console.log('\n' + (casos.length - fallos) + '/' + casos.length + ' casos OK');
    process.exit(fallos ? 1 : 0);
})();

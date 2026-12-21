#!/usr/bin/env node
/**
 * prueba-compras-carpeta.js — v5.86 · Compras: varios archivos a la vez, entradas
 * desmarcables y carpeta de informes (Eduardo, 20-dic-2026) · código REAL de js/88-compras.js
 *   node pruebas/prueba-compras-carpeta.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const leer = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const casos = []; let fallos = 0;
function chk(n, ok, d) { casos.push({ n, ok: !!ok, d: d || '' }); if (!ok) fallos++; }

const comp = leer('js/88-compras.js'), html = leer('index.html'), sw = leer('sw.js');

// ── Montaje: se ejecuta el archivo real con un entorno mínimo (lo no definido es inerte) ──
const base = { window: {}, document: { getElementById: () => null, addEventListener() {} }, console: { warn() {}, info() {}, log() {}, error() {} }, products: [], compras: [],
               hasPermission: () => true, showNotification() {}, renderTab() {}, escapeHtml: s => String(s) };
const ctx = new Proxy(base, { has: (t, k) => typeof k === 'string' && k !== 'ctx' && (k in t || !(k in globalThis)), get: (t, k) => k in t ? t[k] : undefined, set: (t, k, v) => (t[k] = v, true) });
let A;
try {
    A = new Function('ctx', 'with (ctx) {' + leer('js/15-ciclo-semanal.js') + '\n' + comp + `
      return { comprasFusionarParseos, comprasEsArchivoExcelCarpeta, _comprasGruposImportables, _comprasClaveArchivo,
               _comprasCarpetaMarcarHechos, _comprasHechosLeer, _parsearExcelCompras, comprasAlternarIncluirEntrada,
               setPend(p) { _comprasImportPendiente = p; }, setCarpeta(c) { _comprasCarpeta = c; } };
    }`)(ctx);
    chk('js/88-compras.js se ejecuta completo', true);
} catch (e) { chk('js/88-compras.js se ejecuta completo', false, String(e && e.stack || e)); }

if (A) {
    const g = (id, extra) => Object.assign({ compraId: id, fechaInvalida: false, incidencias: [], lineas: [], importe: 1 }, extra || {});
    const f = A.comprasFusionarParseos([
        { nombre: 'a.xlsx', clave: 'a|1|1', parsed: { grupos: [g('sap-1'), g('sap-2')], fueraDeAlcance: 3, filasIgnoradas: 1, totalFilas: 9 } },
        { nombre: 'b.xlsx', clave: 'b|2|2', parsed: { grupos: [g('sap-3')], fueraDeAlcance: 2, filasIgnoradas: 1, totalFilas: 5 } },
        { nombre: 'c.xlsx', clave: 'c|3|3', parsed: { grupos: [], fueraDeAlcance: 4, filasIgnoradas: 0, totalFilas: 4 } }
    ]);
    chk('Fusionar: junta las entradas de todos los archivos', f.grupos.length === 3);
    chk('Fusionar: cada entrada recuerda su archivo', f.grupos[0].archivo === 'a.xlsx' && f.grupos[2].archivo === 'b.xlsx');
    chk('Fusionar: suma lo descartado y las filas', f.fueraDeAlcance === 9 && f.filasIgnoradas === 2 && f.totalFilas === 18);
    chk('Fusionar: un archivo sin entradas de barra queda registrado', f.archivosOrigen.length === 3 && f.archivosOrigen[2].entradas.length === 0);
    chk('Fusionar: sin partes no truena', A.comprasFusionarParseos([]).grupos.length === 0);

    // desmarcar
    f.grupos[1].excluida = true;
    chk('Desmarcada: no es importable', A._comprasGruposImportables(f).map(x => x.compraId).join() === 'sap-1,sap-3');
    f.grupos[1].duplicado = { bloquea: true };
    chk('Bloqueada por duplicado: tampoco', A._comprasGruposImportables(f).length === 2);
    A.setPend(f); A.comprasAlternarIncluirEntrada('sap-2', true);
    chk('Volver a incluir la entrada la hace importable (si no está bloqueada)', f.grupos[1].excluida === false);

    // archivos de la carpeta
    chk('Carpeta: acepta .xlsx y .xls', A.comprasEsArchivoExcelCarpeta('entrada-mercancia-32216.xlsx') && A.comprasEsArchivoExcelCarpeta('X.XLS'));
    chk('Carpeta: ignora PDF, temporales de Excel y ocultos', !A.comprasEsArchivoExcelCarpeta('reporte.pdf') && !A.comprasEsArchivoExcelCarpeta('~$a.xlsx') && !A.comprasEsArchivoExcelCarpeta('.a.xlsx'));
    chk('Clave de archivo = nombre|tamaño|fecha', A._comprasClaveArchivo({ name: 'a.xlsx', size: 10, lastModified: 5 }) === 'a.xlsx|10|5');

    // marcar hechos (localStorage simulado)
    const store = {}; base.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
    const p = { desdeCarpeta: true,
        archivosOrigen: [{ nombre: 'a', clave: 'ka', entradas: ['sap-1'] }, { nombre: 'b', clave: 'kb', entradas: ['sap-2'] }, { nombre: 'c', clave: 'kc', entradas: [] }],
        grupos: [g('sap-1', { archivoClave: 'ka', guardada: true }), g('sap-2', { archivoClave: 'kb', excluida: true })] };
    A.setCarpeta({ archivos: [{ clave: 'ka', sel: true }, { clave: 'kb', sel: true }] });
    A._comprasCarpetaMarcarHechos(p);
    const h = A._comprasHechosLeer();
    chk('Hechos: el archivo guardado queda como importado', !!h.ka);
    chk('Hechos: el archivo con una entrada desmarcada NO se da por hecho', !h.kb);
    chk('Hechos: un archivo sin entradas de barra se oculta', !!h.kc);
    const p2 = { desdeCarpeta: false, archivosOrigen: [{ clave: 'kz', entradas: [] }], grupos: [] };
    A._comprasCarpetaMarcarHechos(p2);
    chk('Hechos: solo recuerda lo que vino de la carpeta', !A._comprasHechosLeer().kz);

    // archivos reales (si existen en esta máquina)
    const XLSX = (() => { try { const m = { exports: {} }; new Function('module', 'exports', 'self', 'window', leer('js/xlsx.full.min.js') + ';')(m, m.exports, undefined, undefined); return m.exports.XLSX || m.exports; } catch (e) { return null; } })();
    const dir = path.join(process.env.USERPROFILE || '', 'Downloads', 'Informes portal descargas');
    const reales = fs.existsSync(dir) && XLSX && XLSX.read ? fs.readdirSync(dir).filter(n => /^entrada-mercancia-.*\.xlsx$/.test(n)) : [];
    if (reales.length) {
        const partes = reales.map(n => { const wb = XLSX.read(fs.readFileSync(path.join(dir, n)), { type: 'buffer' });
            return { nombre: n, clave: n, parsed: A._parsearExcelCompras(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])) }; });
        const m = A.comprasFusionarParseos(partes);
        chk('Archivos reales: ' + reales.length + ' archivos → ' + m.grupos.length + ' entradas', m.grupos.length > 0);
        const e216 = m.grupos.find(x => /32216/.test(x.docSap || x.folio || ''));
        if (e216) chk('Real 32216: solo líneas de barra = 17 · $14,759.56', e216.totalLineas === 17 && Math.abs(e216.importe - 14759.56) < 0.01, e216.totalLineas + ' / ' + e216.importe);
    } else chk('Archivos reales: omitido (no están en esta máquina o no se pudo cargar SheetJS)', true);
}

// ── Estáticas ──
chk('index.html: el selector de Compras acepta varios archivos', /id="fileInputCompras"[^>]*\bmultiple\b/.test(html));
chk('El botón «Carpeta de informes» solo aparece si el navegador lo soporta', /_comprasCarpetaSoportada\(\)\)\s*\{[\s\S]{0,200}Carpeta de informes/.test(comp));
chk('El permiso de la carpeta vive en su propia base (no toca BarInventoryDB)', /indexedDB\.open\('BarInventoryCarpetas'/.test(comp));
chk('La carpeta se abre en solo lectura', /showDirectoryPicker\(\{[^}]*mode: 'read'/.test(comp));
chk('Confirmar sigue haciendo respaldo, re-verificación y permiso', /_crearBackupNombrado\('pre_importacion_compras_'/.test(comp) && /await comprasVerificarDuplicados\(parsed\)/.test(comp) && /purchases\.import/.test(comp));
chk('Confirmar omite las entradas desmarcadas', /if \(g\.excluida\) continue;/.test(comp));
chk('Versión: sw.js e index.html coinciden', (() => { const v = /APP_VERSION = '([^']+)'/.exec(sw)[1]; return !/\?v=(?!(?:)$)/.test('') && html.match(/\?v=[\d.]+/g).every(x => x === '?v=' + v) ; })());

casos.forEach(c => console.log((c.ok ? '  ✔ ' : '  ✘ ') + c.n + (c.ok ? '' : '   → ' + c.d)));
console.log('\n' + (casos.length - fallos) + '/' + casos.length + (fallos ? '  — HAY FALLOS' : '  — todo bien'));
process.exit(fallos ? 1 : 0);

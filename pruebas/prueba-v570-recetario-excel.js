/**
 * prueba-v570-recetario-excel.js — v5.70 · Exportar el recetario a Excel y
 * volverlo a importar SIN errores (pedido de Eduardo, 5-dic-2026).
 * ═══════════════════════════════════════════════════════════════════════════
 * Usa el código REAL: el exportador y el importador de js/92, los lectores de
 * Excel de js/88 y la librería XLSX que carga la app (js/xlsx.full.min.js).
 * El archivo se genera en bytes .xlsx, se vuelve a leer como lo hace
 * handleFileImportRecetario y pasa por _parsearExcelRecetario.
 *
 *   I1 ★ Ida y vuelta: cada receta con PV regresa con su nombre, categoría,
 *        Activa e insumos (código, cantidad exacta, UoM) idénticos.
 *   I2 ★ Contra el recetario de origen todas salen «Actualización» de SU receta
 *        (ninguna duplicada) y sin incidencias nuevas.
 *   I3   Casos de borde: receta sin insumos, inactiva, insumo fuera del
 *        catálogo (descripción guardada), cantidad escrita como texto, UoM
 *        vacía, código con ceros a la izquierda, acentos y comas.
 *   I4 ★ Lo que el importador no podría reconstruir se AVISA al exportar
 *        (sin PV, PV repetido, cantidad inválida) — nunca se pierde en silencio.
 *   I5   Idempotente: aplicar lo importado y volver a exportar da las mismas filas.
 *   I6   Formato: hoja «Recetas» con las columnas del importador; Código y PV
 *        como texto; hoja «Instrucciones».
 *
 *   node pruebas/prueba-v570-recetario-excel.js
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';
const fs = require('fs');
const path = require('path');
const XLSX = require('../js/xlsx.full.min.js');

const RAIZ = path.resolve(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const C = [];
const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });

function extraerFuncion(fuente, nombre) {
    const m = new RegExp('function ' + nombre + '\\(').exec(fuente);
    if (!m) throw new Error('No se encontró ' + nombre);
    let nivel = 0, dentro = false;
    for (let j = m.index; j < fuente.length; j++) {
        if (fuente[j] === '{') { nivel++; dentro = true; }
        else if (fuente[j] === '}') { nivel--; if (dentro && nivel === 0) return fuente.slice(m.index, j + 1); }
    }
    throw new Error('No se pudo delimitar ' + nombre);
}

// ── Montaje: js/88 (lectores) + js/92 completo, sin navegador ──────────────
const j88 = leer('js/88-compras.js'), j92 = leer('js/92-recetario-importar.js');
const avisos = [];
const deps = {
    products: [], recetas: [], XLSX,
    hasPermission: () => true, showNotification: (t) => avisos.push(String(t)),
    _recetarioNubeLista: () => true, fechaISOLocal: () => '2026-12-05',
    window: {}, console: { warn() {}, error() {}, info() {}, log() {} }
};
const codigo = "const ALMACEN_BARRA_CODIGO = '12';\n"
    + ['_normCabCompras', '_findColCompras', '_numeroExcel'].map(n => extraerFuncion(j88, n)).join('\n') + '\n'
    + j92 + '\n; return { recetarioExportFilas, recetarioExportLibro, _parsearExcelRecetario, RECETARIO_EXPORT_CABECERAS, COLUMNAS_EXCEL_RECETARIO };';
const api = new Function('deps', 'with (deps) {\n' + codigo + '\n}')(deps);

/** Lo mismo que hace handleFileImportRecetario con el archivo elegido. */
function leerComoImportador(bytes) {
    const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' });
    const hoja = wb.SheetNames.find(n => n.toLowerCase() === 'recetas') || wb.SheetNames[0];
    return { wb, hoja, filas: XLSX.utils.sheet_to_json(wb.Sheets[hoja]) };
}
const clon = (x) => JSON.parse(JSON.stringify(x));
const ingsNorm = (ings) => (ings || []).map(i => ({ productoId: String(i.productoId), cantidad: Number(i.cantidad), uom: String(i.uom || '') }));

// ── Datos de prueba (no se guardan en ningún lado) ─────────────────────────
deps.products = [
    { id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', unit: 'PZA' },
    { id: '1020064', name: 'LIMÓN, KG', unit: 'KGS' },
    { id: '0012345', name: 'JARABE NATURAL', unit: 'LTS' },
    { id: '1300010', name: 'CERVEZA "VICTORIA" 355', unit: 'PZA' }
];
const ORIGEN = [
    { id: 'r1', pv: 'PVB1000006', nombre: 'MARGARITA', categoria: 'COCTELERÍA', activa: true,
      ingredientes: [{ productoId: '1180001', cantidad: 0.0857, uom: 'PZA' }, { productoId: '1020064', cantidad: 0.03, uom: 'KGS' }, { productoId: '0012345', cantidad: 0.015, uom: 'LTS' }],
      metodo: 'Shake', cristaleria: 'Copa margarita', hielo: 'Frappé', decoracion: 'Sal' },
    { id: 'r2', pv: 'PVB1001308', nombre: 'TÉ GOURMET', categoria: 'CALIENTES', activa: true, ingredientes: [] },
    { id: 'r3', pv: 'PVB1000777', nombre: 'MICHELADA, CLÁSICA', categoria: 'CERVEZA', activa: false,
      ingredientes: [{ productoId: '1300010', cantidad: '1', uom: 'PZA' }, { productoId: '9999999', cantidad: 0.02, uom: 'KGS', descripcionExcel: 'CHAMOY ESPECIAL' }] },
    { id: 'r4', pv: 'PVB1000888', nombre: 'SHOT DON JULIO', categoria: 'SHOTS', activa: true,
      ingredientes: [{ productoId: '1180001', cantidad: 0.0429, uom: '' }] }
];

// ═══ I1 · I2 · I3 — ida y vuelta ═══════════════════════════════════════════
deps.recetas = clon(ORIGEN);
const datos = api.recetarioExportFilas(deps.recetas, deps.products);
const bytes = api.recetarioExportLibro(XLSX, datos);
const leido = leerComoImportador(bytes);

deps.recetas = [];   // recetario vacío: todas deberían salir como «Nueva»
const p0 = api._parsearExcelRecetario(leido.filas);
const porPV = {}; p0.recetas.forEach(g => { porPV[g.pv] = g; });
chk('★ I1 · Las 4 recetas con PV regresan (ninguna descartada ni fuera de alcance)',
    p0.recetas.length === 4 && p0.filasSinPV === 0 && p0.lineasFueraDeAlcance === 0 && p0.recetasOtroAlmacen === 0, JSON.stringify({ n: p0.recetas.length, sinPV: p0.filasSinPV, fuera: p0.lineasFueraDeAlcance }));
let iguales = true; const difs = [];
ORIGEN.forEach(r => {
    const g = porPV[r.pv];
    const ok = g && g.nombre === r.nombre && g.categoria === r.categoria && g.activa === (r.activa !== false)
        && JSON.stringify(ingsNorm(g.ingredientes)) === JSON.stringify(ingsNorm(r.ingredientes));
    if (!ok) { iguales = false; difs.push(r.pv + ' → ' + JSON.stringify(g && { n: g.nombre, c: g.categoria, a: g.activa, i: g.ingredientes })); }
});
chk('★ I1 · Nombre, categoría, Activa e insumos (código, cantidad exacta, UoM) idénticos al recetario de origen', iguales, difs.join(' | '));

deps.recetas = clon(ORIGEN);
const p1 = api._parsearExcelRecetario(leido.filas);
chk('★ I2 · Contra el recetario de origen: todas son «Actualización» de SU receta (ninguna duplicada)',
    p1.recetas.length === 4 && p1.recetas.every(g => !g.esNueva && g.recetaExistenteId === ORIGEN.find(r => r.pv === g.pv).id),
    JSON.stringify(p1.recetas.map(g => [g.pv, g.esNueva, g.recetaExistenteId])));
const incid = [].concat(...p1.recetas.map(g => g.incidencias.map(i => g.pv + ':' + i.tipo + ':' + i.codigo)));
chk('★ I2 · Sin incidencias, salvo la que ya existía en el origen (el insumo 9999999 que no está en el catálogo)',
    incid.length === 1 && incid[0] === 'PVB1000777:sin_catalogo:9999999', incid.join(' | '));

chk('I3 · Receta sin insumos (TÉ GOURMET) se importa con 0 insumos', porPV.PVB1001308 && porPV.PVB1001308.ingredientes.length === 0);
chk('I3 · Receta inactiva sigue inactiva (Activa = No)', porPV.PVB1000777 && porPV.PVB1000777.activa === false);
chk('I3 · Insumo fuera del catálogo conserva su código y su descripción', (() => { const i = porPV.PVB1000777.ingredientes.find(x => x.productoId === '9999999'); return i && i.descripcionExcel === 'CHAMOY ESPECIAL' && i.cantidad === 0.02; })());
chk('I3 · Cantidad guardada como texto («1») vuelve como número 1', porPV.PVB1000777.ingredientes.find(x => x.productoId === '1300010').cantidad === 1);
chk('I3 · UoM vacía no se inventa (sigue vacía)', porPV.PVB1000888.ingredientes[0].uom === '');
chk('I3 · Código con ceros a la izquierda (0012345) llega intacto', porPV.PVB1000006.ingredientes.some(x => x.productoId === '0012345'));
chk('I3 · Acentos, comas y comillas en nombres y categorías llegan intactos', porPV.PVB1000777.nombre === 'MICHELADA, CLÁSICA' && porPV.PVB1000006.categoria === 'COCTELERÍA' && porPV.PVB1001308.nombre === 'TÉ GOURMET');
chk('I3 · Sin avisos al exportar un recetario sano', datos.sinPV.length === 0 && datos.pvRepetidos.length === 0 && datos.cantidadesInvalidas.length === 0, JSON.stringify(datos));

// ═══ I4 · Lo que no se podría reconstruir se avisa ═════════════════════════
const RARO = clon(ORIGEN).concat([
    { id: 'r5', pv: '', nombre: 'RECETA A MANO SIN PV', categoria: 'X', activa: true, ingredientes: [{ productoId: '1180001', cantidad: 0.05, uom: 'PZA' }] },
    { id: 'r6', pv: 'pvb1000006', nombre: 'MARGARITA (COPIA)', categoria: 'X', activa: true, ingredientes: [{ productoId: '1020064', cantidad: 0.02, uom: 'KGS' }] },
    { id: 'r7', pv: 'PVB1000999', nombre: 'CANTIDAD MAL', categoria: 'X', activa: true, ingredientes: [{ productoId: '1180001', cantidad: 0, uom: 'PZA' }, { productoId: '', cantidad: '', uom: '' }] }
]);
const d4 = api.recetarioExportFilas(RARO, deps.products);
chk('★ I4 · Avisa la receta sin PV (el importador la descartaría)', d4.sinPV.length === 1 && d4.sinPV[0] === 'RECETA A MANO SIN PV', JSON.stringify(d4.sinPV));
chk('★ I4 · Avisa el PV repetido (se unirían al importar), sin distinguir mayúsculas', d4.pvRepetidos.length === 1, JSON.stringify(d4.pvRepetidos));
chk('★ I4 · Avisa la cantidad 0 (se omitiría) y NO cuenta el renglón vacío del editor', d4.cantidadesInvalidas.length === 1 && /CANTIDAD MAL · 1180001/.test(d4.cantidadesInvalidas[0]), JSON.stringify(d4.cantidadesInvalidas));
const wb4 = XLSX.read(new Uint8Array(api.recetarioExportLibro(XLSX, d4)), { type: 'array' });
const notas = XLSX.utils.sheet_to_json(wb4.Sheets.Instrucciones, { header: 1 }).map(r => r[0]).join('\n');
chk('I4 · Los tres avisos quedan escritos en la hoja «Instrucciones»', /sin PV/.test(notas) && /PV repetidos/.test(notas) && /cantidad vacía o ≤ 0/.test(notas), notas.slice(-400));

// ═══ I5 · Idempotente ══════════════════════════════════════════════════════
// Aplica lo importado como lo hace confirmarImportacionRecetario (mismos campos) y vuelve a exportar.
deps.recetas = clon(ORIGEN);
p1.recetas.forEach(g => { const r = deps.recetas.find(x => x.id === g.recetaExistenteId); Object.assign(r, { pv: g.pv, nombre: g.nombre, categoria: g.categoria, activa: g.activa, ingredientes: g.ingredientes }); });
const d5 = api.recetarioExportFilas(deps.recetas, deps.products);
const norm = (f) => JSON.stringify(f.map(r => r.map(c => (c === '' ? '' : String(c)))));
chk('I5 · Importar lo exportado y volver a exportar da exactamente las mismas filas', norm(d5.filas) === norm(datos.filas));
chk('I5 · Importar actualiza solo lo del Excel: método, cristalería, hielo y decoración se conservan (los pone confirmarImportacionRecetario)',
    /receta\.ingredientes = g\.ingredientes;/.test(j92) && !/receta\.(metodo|cristaleria|hielo|decoracion) =/.test(j92) && deps.recetas[0].cristaleria === 'Copa margarita');

// ═══ I6 · Formato ══════════════════════════════════════════════════════════
const ws = leido.wb.Sheets.Recetas;
const cab = XLSX.utils.sheet_to_json(ws, { header: 1 })[0];
chk('★ I6 · Hoja «Recetas» (la que busca el importador) con exactamente las columnas de su plantilla', leido.hoja === 'Recetas'
    && JSON.stringify(cab) === JSON.stringify(['PV', 'Receta', 'Categoría', 'Activa', 'Código insumo', 'Descripción insumo', 'Cantidad', 'UoM', 'Almacén']), JSON.stringify(cab));
const plantilla = /cabeceras: \['PV', 'Receta', 'Categoría', 'Activa', 'Código insumo', 'Descripción insumo', 'Cantidad', 'UoM', 'Almacén'\]/.test(leer('js/96-importar.js'));
chk('I6 · Mismas columnas que la plantilla de «Importar desde Excel → Recetario»', plantilla);
const colsImp = Object.values(api.COLUMNAS_EXCEL_RECETARIO).map(v => v[0]);
chk('I6 · Cada columna exportada es el primer nombre que reconoce el importador', colsImp.every(c => cab.includes(c)), JSON.stringify(colsImp));
const celdaCod = ws.E4 || ws.E2, celdaPV = ws.A2, celdaAlm = ws.I2;
chk('I6 · Código insumo, PV y Almacén van como TEXTO (Excel no les quita ceros)', celdaCod.t === 's' && celdaPV.t === 's' && celdaAlm.t === 's' && celdaAlm.v === '12', JSON.stringify({ celdaCod, celdaPV, celdaAlm }));
chk('I6 · Cantidad va como NÚMERO', Object.keys(ws).filter(k => /^G\d+$/.test(k) && k !== 'G1').every(k => ws[k].t === 'n'));
chk('I6 · Trae la hoja «Instrucciones» y filtros en la cabecera', leido.wb.SheetNames.includes('Instrucciones') && !!ws['!autofilter']);
chk('I6 · Solo lee: exportar no modificó el recetario de origen', JSON.stringify(RARO.slice(0, 4)) === JSON.stringify(ORIGEN));

// ═══ Integración con la pantalla ═══════════════════════════════════════════
const j91 = leer('js/91-recetario.js');
chk('Recetario: el encabezado lleva el ⋮ (recetarioCabeceraHtml) en la lista y en el panel de escritorio', (j91.match(/_recetarioCab\(\)/g) || []).length >= 3);
chk('⋮ Nueva → openRecetaModal(); Importar → recetarioImportarExcel() (con su vista previa); Publicar → publicarRecetarioFirestore(); Exportar → recetarioExportarExcel()',
    /acc === 'nueva'\) openRecetaModal\(\)/.test(j92) && /acc === 'publicar'\) publicarRecetarioFirestore\(\)/.test(j92) && /acc === 'importar'\) recetarioImportarExcel\(\)/.test(j92) && /acc === 'exportar'\) recetarioExportarExcel\(\)/.test(j92));
chk('Permisos: Nueva, Importar y Publicar solo con recipe.edit; Exportar con recipe.read', /if \(hasPermission\('recipe\.edit'\)\) \{\s*h \+= '<button[^']*data-rch-accion="nueva"[\s\S]*data-rch-accion="importar"[\s\S]*data-rch-accion="publicar"/.test(extraerFuncion(j92, 'recetarioMenuHtml'))
    && /hasPermission\('recipe\.read'\)/.test(extraerFuncion(j92, 'recetarioExportarExcel')));
chk('Exportar no corre con el recetario de la nube sin cargar (saldría la copia vieja del teléfono)', /_recetarioNubeLista\(\)/.test(extraerFuncion(j92, 'recetarioExportarExcel')));
chk('Tras importar se sugiere publicar: botón «Publicar recetario ahora»', /Publicar recetario ahora/.test(j92) && /onclick="publicarRecetarioFirestore\(\)"/.test(j92));

C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
const f = C.filter(c => !c.ok).length;
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
process.exit(f ? 1 : 0);

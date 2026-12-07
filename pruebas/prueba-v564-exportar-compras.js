// v5.64 — Exportar compras a Excel («Costos de compra»).
//   node pruebas/prueba-v564-exportar-compras.js
// Capa pura + archivo .xlsx REAL (se escribe con el módulo y se relee con la
// SheetJS de la app y con el XML crudo) + botón y flujo de la pantalla con
// dobles mínimos. No necesita navegador ni red.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const RAIZ = path.join(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });

const XLSX = require(path.join(RAIZ, 'js/xlsx.full.min.js'));
const modCompras = leer('js/88-compras.js');
const mod = leer('js/97-exportar-compras.js');
const idx = leer('index.html');
const sw = leer('sw.js');
const css = leer('css/densidad.css');

// ── Contexto: el módulo de compras real + el de exportación ─────────────
function nuevoContexto(extra) {
    const notas = [], descargas = [];
    const ctx = Object.assign({
        console, Math, Date, String, Number, Array, Object, isFinite, JSON, RegExp, Promise, TextEncoder, TextDecoder,
        setTimeout, clearTimeout, setInterval, clearInterval,
        XLSX, products: [], compras: [], movimientos: [],
        _comprasFiltroProveedor: '', _comprasFiltroClase: 'total', _comprasSearchTerm: '',
        _permisos: { 'purchases.read': true },
        showNotification: (m) => notas.push(String(m)),
        showConfirm: () => {},
        _exDescargar: (bytes, nombre) => descargas.push({ bytes, nombre }),
        biDinero: (v) => '$' + Number(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        parseFechaLocal: (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s)); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; },
        fechaISOLocal: (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
        semanaId: () => 'S',
        navigator: { onLine: true },
        document: { getElementById: () => null, querySelector: () => null },
        _db: null
    }, extra || {});
    ctx.hasPermission = (p) => !!ctx._permisos[p];
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(modCompras, ctx);
    vm.runInContext(mod, ctx);
    return { ctx, notas, descargas };
}

const catalogo = [
    { id: '1020110', name: 'Granada', unit: 'KG' },
    { id: '0012', name: 'Licor «cero inicial»', unit: 'PZA' }
];
const listaBase = [
    { compraId: 'sap-31195', docSap: '31195', folio: '3800', fecha: '2026-11-28', fechaIngreso: '2026-11-28',
      proveedorNombre: 'DEPOSITOS FRESCOS DEL VALLE', importe: 1358.68,
      lineas: [
        { productoId: '1020110', descripcionSap: 'GRANADA KG', cantidadDocumento: 10, cantidadInventario: 10, costoUnitario: 131.6, importe: 1316 },
        { productoId: '1020082', descripcionSap: 'PINA KG', cantidadDocumento: 2.2, cantidadInventario: 2.2, costoUnitario: 19.4, importe: 42.68 }
      ] },
    { compraId: 'folio-M-0007', docSap: null, folio: 'M-0007', fecha: '2026-11-24', fechaIngreso: '2026-11-24', origen: 'manual',
      proveedorNombre: 'Vinos & Licores <Norte> "Sur"', importe: 30.3,
      lineas: [
        // sin importe guardado → cantidad × costo; descripción vacía → nombre del catálogo
        { productoId: '0012', descripcionSap: '', cantidadDocumento: 3, cantidadInventario: 3, costoUnitario: 10.1 }
      ] },
    { compraId: 'sap-30971', docSap: '30971', folio: '3700', fecha: '2026-11-24', fechaIngreso: '2026-11-25',
      proveedorNombre: 'VINOTECA MEXICO', importe: 0.3,
      lineas: [
        { productoId: '1130046', descripcionSap: 'LICOR 43\u0007 700 ML', cantidadDocumento: 1, cantidadInventario: 1, costoUnitario: 0.1, importe: 0.1 },
        { productoId: '1130044', descripcionSap: 'KAHLUA 1000 ML', cantidadDocumento: 1, cantidadInventario: 1, costoUnitario: 0.2, importe: 0.2 }
      ] },
    { compraId: 'sap-99999', docSap: '99999', folio: '1', fecha: '2026-11-26', fechaIngreso: '2026-11-26', cancelada: true,
      proveedorNombre: 'CANCELADO SA', importe: 5000,
      lineas: [{ productoId: '1', descripcionSap: 'NO DEBE SALIR', cantidadDocumento: 1, costoUnitario: 5000, importe: 5000 }] }
];

// ══ 1. Capa pura ═════════════════════════════════════════════════════════
{
    const { ctx } = nuevoContexto();
    chk('★ Columnas exactas del ejemplo «costos_compra.xlsx»',
        JSON.stringify(vm.runInContext('COMPRAS_EXPORT_COLUMNAS', ctx)) === JSON.stringify(
            ['Fecha', 'Tipo', 'Documento', 'Proveedor', 'Código', 'Descripción', 'Clasificación', 'Excluido', 'Almacén', 'Nombre almacén', 'Cantidad', 'Importe']));
    const r = ctx.comprasExportFilas(listaBase, catalogo);
    chk('★ Una fila por LÍNEA de compra (no por documento); la cancelada no sale',
        r.filas.length === 5 && !r.filas.some(f => /NO DEBE SALIR/.test(f.descripcion)) && r.canceladas === 1 && r.documentos === 3,
        r.filas.length + ' filas');
    chk('★ TOTAL = suma exacta de los importes vigentes (1316 + 42.68 + 30.3 + 0.1 + 0.2 = 1389.28)', r.total === 1389.28, r.total);
    chk('Orden de la pantalla: fecha de ingreso más reciente primero',
        r.filas.map(f => f.documento).join(',') === '31195,31195,30971,30971,M-0007', r.filas.map(f => f.documento).join(','));
    chk('★ Documento = Doc SAP; sin Doc SAP, el folio', r.filas[0].documento === '31195' && r.filas[4].documento === 'M-0007');
    chk('Fecha = fecha del documento SAP (no la de ingreso)', r.filas[2].fecha === '2026-11-24');
    chk('Constantes del reporte: Entrada · Inventario · No · 12 · BARRA MOCHOMOS MONTERREY',
        r.filas.every(f => f.tipo === 'Entrada' && f.clasificacion === 'Inventario' && f.excluido === 'No' && f.almacen === '12' && f.almacenNombre === 'BARRA MOCHOMOS MONTERREY'));
    chk('Importe faltante = cantidad × costo unitario (3 × 10.1 = 30.3)', r.filas[4].importe === 30.3, r.filas[4].importe);
    chk('Descripción vacía → nombre del catálogo', r.filas[4].descripcion === 'Licor «cero inicial»');
    chk('Código siempre texto ("0012" conserva el cero)', r.filas[4].codigo === '0012');
    chk('Lista vacía o inválida → cero filas y total 0, sin error',
        ctx.comprasExportFilas(null, null).filas.length === 0 && ctx.comprasExportFilas([], []).total === 0);
    chk('Nombre del archivo con el periodo exportado',
        ctx.comprasExportNombre('2026-11-01', '2026-11-30') === 'Costos_compra_2026-11-01_a_2026-11-30.xlsx'
        && ctx.comprasExportNombre('2026-11-05', '2026-11-05') === 'Costos_compra_2026-11-05.xlsx'
        && ctx.comprasExportNombre('2026-11-05', '') === 'Costos_compra_desde_2026-11-05.xlsx'
        && ctx.comprasExportNombre('', '', new Date(2026, 10, 30, 23, 59)) === 'Costos_compra_2026-11-30.xlsx');
}

// ══ 2. Archivo .xlsx real ════════════════════════════════════════════════
{
    const { ctx } = nuevoContexto();
    const r = ctx.comprasExportFilas(listaBase, catalogo);
    const bytes = ctx.comprasExportBytes(XLSX, ctx.comprasExportArchivos(r.filas, r.total, { usuario: 'prueba', avisos: [] }));
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    chk('El archivo es un ZIP (firma PK)', u8[0] === 0x50 && u8[1] === 0x4B);

    const wb = XLSX.read(u8, { type: 'array', cellDates: true, cellFormula: true, cellNF: true });
    chk('★ Una sola hoja «Costos de compra» cuando no hay avisos (igual que el ejemplo)',
        wb.SheetNames.length === 1 && wb.SheetNames[0] === 'Costos de compra', wb.SheetNames.join(','));
    const ws = wb.Sheets['Costos de compra'];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    chk('Encabezados exactos en la fila 1', JSON.stringify(aoa[0]) === JSON.stringify(vm.runInContext('COMPRAS_EXPORT_COLUMNAS', ctx)));
    chk('Filas + fila TOTAL (1 + 5 + 1 = 7) y rango A1:L7', aoa.length === 7 && ws['!ref'] === 'A1:L7', ws['!ref']);
    const a2 = ws['A2'];
    chk('★ Fecha es una FECHA de Excel (no texto) con formato yyyy-mm-dd y día correcto (sin desfase UTC)',
        a2 && a2.t === 'd' && /yyyy\\?-mm\\?-dd/.test(a2.z || '') && a2.v.getUTCFullYear() === 2026 && a2.v.getUTCMonth() === 10 && a2.v.getUTCDate() === 28,
        a2 && (a2.t + ' ' + a2.z + ' ' + a2.v.toISOString()));
    chk('★ Documento y Código como TEXTO', ws['C2'].t === 's' && ws['C2'].v === '31195' && ws['E6'].t === 's' && ws['E6'].v === '0012');
    chk('★ Cantidad numérica con #,##0.00 e Importe numérico con "$"#,##0.00',
        ws['K3'].t === 'n' && ws['K3'].v === 2.2 && ws['K3'].z === '#,##0.00' && ws['L2'].t === 'n' && ws['L2'].v === 1316 && ws['L2'].z === '"$"#,##0.00',
        ws['K3'].z + ' | ' + ws['L2'].z);
    chk('★ Fila TOTAL: K = «TOTAL», L = SUM(L2:L6) con el valor ya calculado',
        ws['K7'].v === 'TOTAL' && ws['L7'].f === 'SUM(L2:L6)' && ws['L7'].v === 1389.28 && ws['L7'].z === '"$"#,##0.00',
        ws['L7'] && (ws['L7'].f + ' = ' + ws['L7'].v));
    chk('Caracteres especiales intactos (& < > ")', ws['D6'].v === 'Vinos & Licores <Norte> "Sur"', ws['D6'].v);
    chk('Carácter de control quitado (Excel lo rechazaría)', ws['F4'].v === 'LICOR 43 700 ML', JSON.stringify(ws['F4'].v));
    chk('La entrada cancelada no aparece en el archivo', !aoa.some(f => f.indexOf('NO DEBE SALIR') !== -1));

    // XML crudo: estilos del encabezado, fila fija y anchos (lo que SheetJS no relee).
    const z = XLSX.CFB.read(u8, { type: 'array' });
    const txt = (p) => Buffer.from(XLSX.CFB.find(z, p).content).toString('utf8');
    const hoja = txt('/xl/worksheets/sheet1.xml'), est = txt('/xl/styles.xml');
    chk('★ Fila 1 fija (pane ySplit=1 frozen)', /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/.test(hoja));
    chk('Anchos de columna del ejemplo (12,10,12,32,14,40,14,10,12,24,12,14)',
        (hoja.match(/width="(\d+)"/g) || []).map(s => s.replace(/\D/g, '')).join(',') === '12,10,12,32,14,40,14,10,12,24,12,14');
    const xfs = (est.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1].match(/<xf [^>]*?(\/>|>[\s\S]*?<\/xf>)/g);
    const fonts = (est.match(/<fonts[^>]*>([\s\S]*?)<\/fonts>/) || [])[1].match(/<font>[\s\S]*?<\/font>/g);
    const fills = (est.match(/<fills[^>]*>([\s\S]*?)<\/fills>/) || [])[1].match(/<fill>[\s\S]*?<\/fill>/g);
    const sCab = (/<c r="A1" t="s" s="(\d+)"/.exec(hoja) || [])[1];
    const xfCab = xfs[+sCab] || '';
    const fontCab = fonts[+(/fontId="(\d+)"/.exec(xfCab) || [])[1]] || '';
    const fillCab = fills[+(/fillId="(\d+)"/.exec(xfCab) || [])[1]] || '';
    chk('★ Encabezado: negritas, blanco, Calibri 11, relleno #1E3A5F, centrado',
        /<b\/>/.test(fontCab) && /FFFFFFFF/.test(fontCab) && /<sz val="11"\/>/.test(fontCab) && /FF1E3A5F/.test(fillCab) && /horizontal="center"/.test(xfCab),
        fontCab + ' ' + fillCab + ' ' + xfCab);
    chk('Todas las celdas del encabezado usan ese estilo', (hoja.match(/<c r="[A-L]1" t="s" s="1">/g) || []).length === 12);
    const sTot = (/<c r="K7" t="s" s="(\d+)"/.exec(hoja) || [])[1], sTotL = (/<c r="L7" s="(\d+)"/.exec(hoja) || [])[1];
    chk('TOTAL en negritas (etiqueta e importe)',
        /<b\/>/.test(fonts[+(/fontId="(\d+)"/.exec(xfs[+sTot]) || [])[1]]) && /<b\/>/.test(fonts[+(/fontId="(\d+)"/.exec(xfs[+sTotL]) || [])[1]]));
    chk('Archivo sin la marca interna de SheetJS ni archivos de más',
        z.FullPaths.filter(p => !/\/$/.test(p)).every(p => /\[Content_Types\]\.xml$|\.rels$|\/docProps\/(core|app)\.xml$|\/xl\/(workbook|styles|sharedStrings)\.xml$|\/xl\/worksheets\/sheet\d\.xml$|^Root Entry$|Sh33tJ5/.test(p)));

    // Con avisos → hoja Información.
    const b2 = ctx.comprasExportBytes(XLSX, ctx.comprasExportArchivos(r.filas, r.total, { usuario: 'prueba', periodo: 'X', avisos: ['El rango puede estar incompleto.'] }));
    const wb2 = XLSX.read(b2, { type: 'array' });
    const inf = XLSX.utils.sheet_to_json(wb2.Sheets['Información'] || {}, { header: 1 });
    chk('★ Con avisos: segunda hoja «Información» con el aviso escrito',
        wb2.SheetNames.join('|') === 'Costos de compra|Información' && inf.some(f => f[0] === 'Aviso 1' && /incompleto/.test(f[1])));

    // Sin filas: el TOTAL queda en 0 sin fórmula rota.
    const b3 = ctx.comprasExportBytes(XLSX, ctx.comprasExportArchivos([], 0, {}));
    const ws3 = XLSX.read(b3, { type: 'array', cellFormula: true }).Sheets['Costos de compra'];
    chk('Sin filas: TOTAL 0 sin fórmula SUM(L2:L1)', ws3['L2'] && ws3['L2'].v === 0 && !ws3['L2'].f);
}

// ══ 3. Pantalla: botón y flujo ═══════════════════════════════════════════
{
    const { ctx } = nuevoContexto();
    const m = ctx.comprasMenuHtml();
    chk('Menú ⋮ con purchases.read: botón de tres puntos y opción «Exportar a Excel» (cerrada al inicio)',
        /id="cpMenuBtn"[^>]*aria-haspopup="menu"/.test(m) && /fa-ellipsis-vertical/.test(m) && /id="cpExportarBtn"[^>]*data-cp-accion="exportar"/.test(m)
        && /<span>Exportar a Excel<\/span>/.test(m) && /id="cpMenuLista" role="menu" aria-label="Compras" hidden/.test(m));
    chk('El menú no usa manejadores en línea (compatible con CSP estricto)', !/onclick=/.test(m));
    ctx._permisos = {};
    chk('★ Sin purchases.read no hay menú', ctx.comprasMenuHtml() === '');
}

(async function() {
    // v5.65 — sin rango de fechas NO se exporta (y el menú no aparece).
    {
        const { ctx, notas, descargas } = nuevoContexto({ compras: listaBase, products: catalogo });
        const res = await ctx.exportarComprasExcel();
        chk('★ v5.65 — Sin rango de fechas no exporta y lo dice', !res.ok && res.motivo === 'sin_rango' && descargas.length === 0 && notas.some(n => /rango de fechas/.test(n)), res.motivo);
    }
    // Con rango que abarca todo: exporta lo vigente, descarga una vez, total = resumen de la pantalla.
    {
        const { ctx, notas, descargas } = nuevoContexto({ compras: listaBase, products: catalogo });
        vm.runInContext("_comprasFiltroDesde = '2026-11-01'; _comprasFiltroHasta = '2026-11-30'; _comprasRangoCache = { clave: '2026-11-01|2026-11-30', items: [], estado: 'ok', truncado: false, motivo: '' }", ctx);
        const res = await ctx.exportarComprasExcel();
        const resumen = vm.runInContext('_resumenCompras(_comprasAlcance())', ctx);
        chk('★ Exporta y descarga un archivo con el periodo en el nombre', res.ok && descargas.length === 1 && descargas[0].nombre === 'Costos_compra_2026-11-01_a_2026-11-30.xlsx', JSON.stringify(res.motivo));
        chk('★ El TOTAL del Excel = «Total compras» de la pantalla', res.ok && Math.round(resumen.importe * 100) === Math.round(res.total * 100), resumen.importe + ' vs ' + res.total);
        chk('El aviso final menciona líneas, entradas y canceladas excluidas', notas.some(n => /5 línea\(s\) de 3 entrada\(s\)/.test(n) && /1 cancelada/.test(n)), notas.join(' | '));
    }
    // Proveedor elegido: solo ese proveedor.
    {
        const { ctx } = nuevoContexto({ compras: listaBase, products: catalogo });
        vm.runInContext("_comprasFiltroDesde = '2026-11-01'; _comprasFiltroHasta = '2026-11-30'; _comprasRangoCache = { clave: '2026-11-01|2026-11-30', items: [], estado: 'ok', truncado: false, motivo: '' }", ctx);
        vm.runInContext('_comprasFiltroProveedor = _claveProveedorCompra(compras[2])', ctx);
        const res = await ctx.exportarComprasExcel();
        chk('★ Con proveedor elegido: solo sus líneas', res.ok && res.filas.length === 2 && res.filas.every(f => f.proveedor === 'VINOTECA MEXICO'), res.filas && res.filas.length);
    }
    // Rango: solo las entradas con fecha de ingreso dentro.
    {
        const { ctx } = nuevoContexto({ compras: listaBase, products: catalogo });
        vm.runInContext("_comprasFiltroDesde = '2026-11-25'; _comprasFiltroHasta = '2026-11-28'; _comprasRangoCache = { clave: '2026-11-25|2026-11-28', items: [], estado: 'ok', truncado: false, motivo: '' }", ctx);
        const res = await ctx.exportarComprasExcel();
        chk('★ Con rango de fechas: solo las entradas del rango y nombre con el periodo',
            res.ok && res.filas.map(f => f.documento).join(',') === '31195,31195,30971,30971' && res.nombre === 'Costos_compra_2026-11-25_a_2026-11-28.xlsx', res.nombre);
    }
    // Rango consultándose: no exporta.
    {
        const { ctx, descargas } = nuevoContexto({ compras: listaBase, products: catalogo });
        vm.runInContext("_comprasFiltroDesde = '2026-11-01'; _comprasRangoCache = { clave: '2026-11-01|', items: [], estado: 'cargando', truncado: false, motivo: '' }", ctx);
        const res = await ctx.exportarComprasExcel();
        chk('★ Rango aún consultándose → NO exporta (nunca un archivo incompleto en silencio)', !res.ok && res.motivo === 'cargando' && descargas.length === 0);
    }
    // Rango parcial: pide confirmar; al confirmar, el archivo trae la hoja Información.
    {
        let confirmar = null;
        const { ctx, descargas } = nuevoContexto({ compras: listaBase, products: catalogo });
        ctx.showConfirm = (msg, ok) => { confirmar = { msg, ok }; };
        ctx.document = { getElementById: (id) => (id === '_confirmOverlay' && confirmar && !confirmar.hecho) ? {} : null, querySelector: () => null };
        vm.runInContext("_comprasFiltroDesde = '2026-11-01'; _comprasRangoCache = { clave: '2026-11-01|', items: [], estado: 'parcial', truncado: false, motivo: 'sin_conexion' }", ctx);
        const p = ctx.exportarComprasExcel();
        chk('★ Rango parcial → pide confirmar antes de descargar', confirmar && /incompleto/.test(confirmar.msg) && descargas.length === 0);
        confirmar.hecho = true; confirmar.ok();
        const res = await p;
        const wb = XLSX.read(res.bytes, { type: 'array' });
        chk('Al confirmar: descarga con hoja «Información»', res.ok && descargas.length === 1 && wb.SheetNames.indexOf('Información') !== -1);
    }
    // Sin permiso / sin filas / sin librería.
    {
        const { ctx, descargas } = nuevoContexto({ compras: listaBase, products: catalogo });
        vm.runInContext("_comprasFiltroDesde = '2026-11-01'; _comprasFiltroHasta = '2026-11-30'; _comprasRangoCache = { clave: '2026-11-01|2026-11-30', items: [], estado: 'ok', truncado: false, motivo: '' }", ctx);
        ctx._permisos = {};
        const r1 = await ctx.exportarComprasExcel();
        ctx._permisos = { 'purchases.read': true }; ctx.compras = [listaBase[3]];
        const r2 = await ctx.exportarComprasExcel();
        ctx.compras = listaBase; ctx.XLSX = undefined;
        const r3 = await ctx.exportarComprasExcel();
        chk('Sin permiso / solo canceladas / sin librería → no descarga y lo dice',
            r1.motivo === 'sin_permiso' && r2.motivo === 'sin_filas' && r3.motivo === 'sin_xlsx' && descargas.length === 0, [r1.motivo, r2.motivo, r3.motivo].join(','));
    }
    // Solo lee: no toca compras ni movimientos.
    {
        const { ctx } = nuevoContexto({ compras: JSON.parse(JSON.stringify(listaBase)), products: catalogo });
        vm.runInContext("_comprasFiltroDesde = '2026-11-01'; _comprasRangoCache = { clave: '2026-11-01|', items: [], estado: 'ok', truncado: false, motivo: '' }", ctx);
        const antes = JSON.stringify(ctx.compras) + JSON.stringify(ctx.movimientos);
        await ctx.exportarComprasExcel();
        chk('★ Solo lee: compras y movimientos idénticos después de exportar', antes === JSON.stringify(ctx.compras) + JSON.stringify(ctx.movimientos));
    }

    // ══ 4. Integración estática ═══════════════════════════════════════════
    // v5.66: se compara con la versión vigente de sw.js (antes estaba fija en 5.65)
    const verVigente = (sw.match(/const APP_VERSION = '([\d.]+)'/) || [])[1] || '';
    chk('index.html carga js/97-exportar-compras.js con la versión vigente', idx.includes('<script src="js/97-exportar-compras.js?v=' + verVigente + '"></script>'), verVigente);
    chk('sw.js lo precarga (funciona sin conexión)', /'\.\/js\/97-exportar-compras\.js\?v=' \+ APP_VERSION/.test(sw) && parseFloat(verVigente) >= 5.65);
    chk('★ renderComprasTab pone el menú ⋮ dentro del encabezado de Compras, SOLO con rango de fechas', /UI\.cabecera\('Compras'[\s\S]{0,500}if \(comprasRangoActivo\(\) && typeof comprasMenuHtml === 'function'\)[^\n]*comprasMenuHtml\(\) \+ '<\/header>'/.test(modCompras));
    chk('v5.65 — Al poner o quitar fechas el ⋮ se agrega o se quita sin reconstruir la pantalla', /_comprasRefrescarPanel[\s\S]{0,800}comprasMenuSincronizar\(\)/.test(modCompras));
    chk('Ya no hay botón suelto debajo del resumen', !/comprasExportBotonHtml/.test(modCompras) && !/\.cp-exportar\s*\{/.test(css));
    chk('Estilo del menú en el encabezado (.pg-cab > .cp-menu)', /\.pg-cab > \.cp-menu[\s,][^{]*\{/.test(css));
    chk('El módulo no escribe en Firestore ni en localStorage',
        !/\.set\(|\.update\(|\.add\(|\.delete\(|localStorage|guardarCompra|_db\.collection/.test(mod.replace(/^\s*\/\/.*$/gm, '')));

    const fallos = C.filter(c => !c.ok);
    C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)));
    console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
    process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

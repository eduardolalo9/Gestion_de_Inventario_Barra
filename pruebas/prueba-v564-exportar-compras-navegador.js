// v5.64 — Exportar compras a Excel, en Chromium real (servidor con CSP estricto).
//   node pruebas/prueba-v564-exportar-compras-navegador.js   (servidor en :8080)
// Clic REAL en «Exportar a Excel» de la pestaña Compras → se descarga el
// .xlsx → se relee con la SheetJS de la app y se comparan las cifras con el
// resumen de la pantalla. También: el botón en móvil y PC, sin desbordes.
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const XLSX = require(path.join(__dirname, '..', 'js', 'xlsx.full.min.js'));
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

const PRODS = [
  { id: '1020110', name: 'GRANADA', group: 'FRUTA', unit: 'KG', precio: 131.6, stockByArea: { almacen: 1 } },
  { id: '0012', name: 'LICOR CERO INICIAL', group: 'LICOR', unit: 'PZA', precio: 10, stockByArea: { almacen: 1 } }
];
const COMPRAS = [
  { compraId: 'sap-31195', docSap: '31195', folio: '3800', fecha: '2026-11-28', fechaIngreso: '2026-11-28', semanaId: 'S',
    proveedorNombre: 'DEPOSITOS FRESCOS DEL VALLE', proveedorCodigo: 'P1', importe: 1358.68, origen: 'excel',
    lineas: [
      { productoId: '1020110', descripcionSap: 'GRANADA KG', cantidadDocumento: 10, cantidadInventario: 10, costoUnitario: 131.6, importe: 1316, enCatalogo: true },
      { productoId: '1020082', descripcionSap: 'PINA KG', cantidadDocumento: 2.2, cantidadInventario: 2.2, costoUnitario: 19.4, importe: 42.68, enCatalogo: false }
    ] },
  { compraId: 'folio-M-0007', docSap: null, folio: 'M-0007', fecha: '2026-11-24', fechaIngreso: '2026-11-24', semanaId: 'S',
    proveedorNombre: 'Vinos & Licores <Norte>', importe: 30.3, origen: 'manual',
    lineas: [{ productoId: '0012', descripcionSap: 'LICOR CERO INICIAL', cantidadDocumento: 3, cantidadInventario: 3, costoUnitario: 10.1, importe: 30.3, enCatalogo: true }] },
  { compraId: 'sap-99999', docSap: '99999', folio: '1', fecha: '2026-11-26', fechaIngreso: '2026-11-26', semanaId: 'S', cancelada: true,
    proveedorNombre: 'CANCELADO SA', importe: 5000, origen: 'excel',
    lineas: [{ productoId: '1', descripcionSap: 'NO DEBE SALIR', cantidadDocumento: 1, cantidadInventario: 1, costoUnitario: 5000, importe: 5000 }] }
];

async function preparar(nav, vista) {
  const ctx = await nav.newContext({ viewport: { width: vista.w, height: vista.h }, acceptDownloads: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('inventarioApp_temaMarca', 'ultra-pro'); localStorage.setItem('inventarioApp_theme', 'light'); } catch (_) {} });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => {
    const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister()));
    const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k)));
  });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(700);
  await p.evaluate((d) => {
    document.getElementById('authLoadingScreen').classList.add('auth-hidden');
    document.getElementById('loginScreen').classList.add('auth-hidden');
    document.getElementById('appWrapper').classList.add('auth-visible');
    currentUserUid = 'u'; currentUserRole = 'admin';
    _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
    products = d.prods; compras = d.compras; movimientos = [];
    activeTab = 'compras'; comprasImportView = 'lista'; renderTab();
  }, { prods: PRODS, compras: COMPRAS });
  await p.waitForTimeout(300);
  return { ctx, p, errs };
}

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const v of [{ n: 'móvil 390', w: 390, h: 844 }, { n: 'PC 1440', w: 1440, h: 900 }]) {
    const { ctx, p, errs } = await preparar(nav, v);
    const tag = '[' + v.n + ']';
    const boton = await p.evaluate(() => {
      const b = document.getElementById('cpExportarBtn'); if (!b) return null;
      const q = b.getBoundingClientRect(); const res = document.getElementById('cp-resumen');
      return { txt: b.textContent.trim(), alto: q.height, izq: q.left, der: q.right, vw: window.innerWidth,
               despuesDelResumen: !!(res && b.closest('.cp-exportar') && b.closest('.cp-exportar').previousElementSibling === res) };
    });
    chk(tag + ' Botón «Exportar a Excel» visible debajo del resumen', boton && boton.txt === 'Exportar a Excel' && boton.despuesDelResumen, JSON.stringify(boton));
    chk(tag + ' Botón ≥ 40 px de alto y dentro de la pantalla', boton && boton.alto >= 40 && boton.izq >= 0 && boton.der <= boton.vw + 0.5, JSON.stringify(boton));
    chk(tag + ' Sin desplazamiento horizontal', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

    const totalPantalla = await p.evaluate(() => _resumenCompras(_comprasAlcance()).importe);
    const [descarga] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('#cpExportarBtn')]);
    const ruta = await descarga.path();
    const bytes = fs.readFileSync(ruta);
    chk(tag + ' ★ Clic real → descarga Costos_compra_AAAA-MM-DD.xlsx', /^Costos_compra_\d{4}-\d{2}-\d{2}\.xlsx$/.test(descarga.suggestedFilename()), descarga.suggestedFilename());
    const wb = XLSX.read(bytes, { type: 'buffer', cellDates: true, cellFormula: true });
    const ws = wb.Sheets['Costos de compra'];
    const aoa = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) : [];
    chk(tag + ' ★ Hoja «Costos de compra» con encabezados del reporte',
        aoa[0] && aoa[0].join('|') === 'Fecha|Tipo|Documento|Proveedor|Código|Descripción|Clasificación|Excluido|Almacén|Nombre almacén|Cantidad|Importe', aoa[0] && aoa[0].join('|'));
    chk(tag + ' ★ 3 líneas vigentes + TOTAL; la cancelada no sale', aoa.length === 5 && !aoa.some(f => f.indexOf('NO DEBE SALIR') !== -1), aoa.length);
    chk(tag + ' ★ TOTAL del Excel = «Total compras» de la pantalla (1,388.98)',
        ws && ws['K5'].v === 'TOTAL' && ws['L5'].v === 1388.98 && Math.round(totalPantalla * 100) === 138898 && ws['L5'].f === 'SUM(L2:L4)', ws && JSON.stringify(ws['L5']));
    chk(tag + ' Código «0012» como texto y fecha como fecha', ws && ws['E4'].v === '0012' && ws['E4'].t === 's' && ws['A2'].t === 'd');
    chk(tag + ' El botón vuelve a quedar disponible', await p.evaluate(() => { const b = document.getElementById('cpExportarBtn'); return !!b && !b.disabled; }));
    chk(tag + ' Aviso de éxito en pantalla', await p.evaluate(() => /Costos_compra_/.test(document.body.innerText)));
    chk(tag + ' Sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }

  // Sin permiso de ver compras: no hay botón (ni pestaña).
  {
    const { ctx, p } = await preparar(nav, { w: 390, h: 844 });
    const hay = await p.evaluate(() => { _authzState.permissions = new Set(['inventory.read']); renderTab(); return !!document.getElementById('cpExportarBtn'); });
    chk('Sin purchases.read no hay botón de exportar', !hay);
    await ctx.close();
  }
  await nav.close();

  const fallos = C.filter(c => !c.ok);
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)));
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
  process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

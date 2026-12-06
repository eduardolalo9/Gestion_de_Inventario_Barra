// v5.64 — Exportar compras a Excel, en Chromium real (servidor con CSP estricto).
//   node pruebas/prueba-v564-exportar-compras-navegador.js   (servidor en :8080)
// Clic REAL en ⋮ → «Exportar a Excel» de la pestaña Compras → se descarga el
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
  // v5.65 — el ⋮ solo existe con rango de fechas: sin fechas no hay menú.
  const sinRango = await p.evaluate(() => !document.getElementById('cpMenuBtn') && !document.getElementById('cpExportarBtn'));
  // Se elige el rango con los campos reales; la consulta al servidor (sin Firebase aquí) se simula como completa.
  await p.evaluate(() => { const d = document.getElementById('cp-per'); if (d) d.open = true; });   // v5.72: las fechas viven en un desplegable
  await p.fill('#cp-desde', '2026-11-01'); await p.fill('#cp-hasta', '2026-11-30');
  await p.evaluate(() => { _comprasRangoCache = { clave: _comprasClaveRango(), items: [], estado: 'ok', truncado: false, motivo: '' }; _comprasRefrescarPanel(); });
  await p.waitForTimeout(200);
  const conRango = await p.evaluate(() => !!document.getElementById('cpMenuBtn'));
  return { ctx, p, errs, sinRango, conRango };
}

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const v of [{ n: 'móvil 390', w: 390, h: 844 }, { n: 'PC 1440', w: 1440, h: 900 }]) {
    const { ctx, p, errs, sinRango, conRango } = await preparar(nav, v);
    const tag = '[' + v.n + ']';
    chk(tag + ' ★ v5.65 — Sin rango de fechas NO aparece el ⋮ de exportar', sinRango);
    chk(tag + ' ★ v5.65 — Al elegir Desde/Hasta aparece el ⋮ (sin recargar la pantalla)', conRango);
    const menu = await p.evaluate(() => {
      const b = document.getElementById('cpMenuBtn'); if (!b) return null;
      const q = b.getBoundingClientRect(); const cab = b.closest('.pg-cab');
      const l = document.getElementById('cpMenuLista');
      return { enCabecera: !!cab && !!cab.querySelector('.pg-cab__tit') && cab.querySelector('.pg-cab__tit').textContent === 'Compras',
               alto: q.height, ancho: q.width, izq: q.left, der: q.right, vw: window.innerWidth, cerrado: !!l && l.hidden,
               sinBotonSuelto: !document.querySelector('.cp-exportar') };
    });
    chk(tag + ' ★ Botón ⋮ en el encabezado de Compras, cerrado al inicio, sin botón suelto', menu && menu.enCabecera && menu.cerrado && menu.sinBotonSuelto, JSON.stringify(menu));
    chk(tag + ' Botón ⋮ de 44 px y dentro de la pantalla', menu && menu.alto >= 44 && menu.ancho >= 44 && menu.izq >= 0 && menu.der <= menu.vw + 0.5, JSON.stringify(menu));
    await p.click('#cpMenuBtn'); await p.waitForTimeout(120);
    const abierto = await p.evaluate(() => {
      const l = document.getElementById('cpMenuLista'); const it = document.getElementById('cpExportarBtn');
      if (!l || !it) return null; const q = it.getBoundingClientRect();
      return { visible: !l.hidden && q.height > 0, txt: it.textContent.trim(), alto: q.height, der: q.right, izq: q.left, vw: window.innerWidth,
               expandido: document.getElementById('cpMenuBtn').getAttribute('aria-expanded') };
    });
    chk(tag + ' ★ Al tocar ⋮ aparece «Exportar a Excel» (≥ 44 px, dentro de la pantalla)',
        abierto && abierto.visible && abierto.txt === 'Exportar a Excel' && abierto.alto >= 44 && abierto.izq >= 0 && abierto.der <= abierto.vw + 0.5 && abierto.expandido === 'true', JSON.stringify(abierto));
    chk(tag + ' Sin desplazamiento horizontal con el menú abierto', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await p.keyboard.press('Escape'); await p.waitForTimeout(80);
    chk(tag + ' Esc cierra el menú', await p.evaluate(() => document.getElementById('cpMenuLista').hidden));
    await p.click('#cpMenuBtn'); await p.waitForTimeout(80);
    await p.mouse.click(5, v.h - 200); await p.waitForTimeout(80);
    chk(tag + ' Tocar fuera cierra el menú', await p.evaluate(() => document.getElementById('cpMenuLista').hidden));
    await p.click('#cpMenuBtn'); await p.waitForTimeout(80);

    const totalPantalla = await p.evaluate(() => _resumenCompras(_comprasAlcance()).importe);
    const [descarga] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('#cpExportarBtn')]);
    const ruta = await descarga.path();
    const bytes = fs.readFileSync(ruta);
    chk(tag + ' ★ Clic real → descarga Costos_compra_2026-11-01_a_2026-11-30.xlsx', descarga.suggestedFilename() === 'Costos_compra_2026-11-01_a_2026-11-30.xlsx', descarga.suggestedFilename());
    const wb = XLSX.read(bytes, { type: 'buffer', cellDates: true, cellFormula: true });
    const ws = wb.Sheets['Costos de compra'];
    const aoa = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) : [];
    chk(tag + ' ★ Hoja «Costos de compra» con encabezados del reporte',
        aoa[0] && aoa[0].join('|') === 'Fecha|Tipo|Documento|Proveedor|Código|Descripción|Clasificación|Excluido|Almacén|Nombre almacén|Cantidad|Importe', aoa[0] && aoa[0].join('|'));
    chk(tag + ' ★ 3 líneas vigentes + TOTAL; la cancelada no sale', aoa.length === 5 && !aoa.some(f => f.indexOf('NO DEBE SALIR') !== -1), aoa.length);
    chk(tag + ' ★ TOTAL del Excel = «Total compras» de la pantalla (1,388.98)',
        ws && ws['K5'].v === 'TOTAL' && ws['L5'].v === 1388.98 && Math.round(totalPantalla * 100) === 138898 && ws['L5'].f === 'SUM(L2:L4)', ws && JSON.stringify(ws['L5']));
    chk(tag + ' Código «0012» como texto y fecha como fecha', ws && ws['E4'].v === '0012' && ws['E4'].t === 's' && ws['A2'].t === 'd');
    chk(tag + ' El menú se cierra al exportar y la opción vuelve a quedar disponible', await p.evaluate(() => { const b = document.getElementById('cpExportarBtn'); return !!b && !b.disabled && document.getElementById('cpMenuLista').hidden; }));
    chk(tag + ' Aviso de éxito en pantalla', await p.evaluate(() => /Costos_compra_/.test(document.body.innerText)));
    chk(tag + ' Sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    // Quitar las fechas → el ⋮ desaparece.
    await p.evaluate(() => comprasLimpiarRango()); await p.waitForTimeout(200);
    chk(tag + ' v5.65 — «Quitar fechas» quita el ⋮', await p.evaluate(() => !document.getElementById('cpMenuBtn')));
    await ctx.close();
  }

  // Sin permiso de ver compras: no hay botón (ni pestaña).
  {
    const { ctx, p } = await preparar(nav, { w: 390, h: 844 });
    const hay = await p.evaluate(() => { _authzState.permissions = new Set(['inventory.read']); renderTab(); return !!document.getElementById('cpExportarBtn') || !!document.getElementById('cpMenuBtn'); });
    chk('Sin purchases.read no hay menú ni opción de exportar', !hay);
    await ctx.close();
  }
  await nav.close();

  const fallos = C.filter(c => !c.ok);
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)));
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
  process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

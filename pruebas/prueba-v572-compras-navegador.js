// v5.72 en la app real (Chromium): rediseño de Compras (opción A autorizada por Eduardo, 6-dic-2026).
//
// Vigila las dos mitades del trato:
//   · el aspecto: acciones de 44 px, periodo + fechas en UN desplegable, resumen en una franja (Total destacado),
//     selector de proveedor sin fila propia, tarjeta compacta sin la fila «Ver productos» y la lista más arriba;
//     sin desborde a 360 / 412 px (Honor Magic 7 Lite) ni en PC; los dos temas;
//   · que no se perdió NADA: mismas cifras (_resumenCompras), el contador dice cuántas canceladas hay (cuadra con
//     el resumen), la tarjeta sigue abriendo el detalle (comprasVerDetalle), el rango sigue funcionando y abre el
//     desplegable, y el ⋮ «Exportar a Excel» sigue apareciendo SOLO con un rango elegido (decisión v5.65).
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok, d });
const PUERTO = process.env.PUERTO || '8080';

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  const errs = [];

  async function abrir(ancho, alto, tema) {
    const ctx = await nav.newContext({ viewport: { width: ancho, height: alto } });
    await ctx.addInitScript(t => { try { localStorage.setItem('inventarioApp_theme', t); localStorage.setItem('inventarioApp_temaMarca', 'ultra-pro'); } catch (_) {} }, tema);
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => {
      const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister()));
      const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k)));
    });
    await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1000);
    await p.evaluate(() => {
      document.getElementById('authLoadingScreen').classList.add('auth-hidden');
      document.getElementById('loginScreen').classList.add('auth-hidden');
      document.getElementById('appWrapper').classList.add('auth-visible');
      currentUserUid = 'u'; _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
      products = [{ id: 'DJ7', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA', precio: 1480, stockByArea: {} },
                  { id: 'VIC', name: 'CERVEZA VICTORIA 355 ML', group: 'CERVEZA', unit: 'PZA', precio: 19.5, stockByArea: {} }];
      const L = (id, q, c) => ({ productoId: id, cantidadDocumento: q, unidadDocumento: 'PZA', cantidadInventario: q, unidadInventario: 'PZA', costoUnitario: c, importe: q * c });
      compras = [
        { compraId: 'C1', folio: 'CM-0007', origen: 'manual', proveedorNombre: 'DISTRIBUIDORA ALTOS', proveedorCodigo: 'P0012', fecha: '2026-12-05', fechaIngreso: '2026-12-05', lineas: [L('DJ7', 6, 1480)], importe: 8880 },
        { compraId: 'C2', folio: '4501', docSap: '4501', origen: 'excel', proveedorNombre: 'GRUPO MODELO', fecha: '2026-12-03', fechaIngreso: '2026-12-05', lineas: [L('VIC', 96, 19.5), L('DJ7', 2, 1480)], importe: 4832 },
        { compraId: 'C4', folio: '4499', docSap: '4499', origen: 'excel', proveedorNombre: 'GRUPO MODELO', fecha: '2026-12-02', fechaIngreso: '2026-12-02', lineas: [L('VIC', 48, 19.5)], importe: 936, cancelada: true, motivoCancelacion: 'Se importó duplicada' }];
      allUsersAuditoria = {}; _inventarioActivo = null; cart = [];
      switchTab('compras');
    });
    await p.waitForTimeout(300);
    return { p, ctx };
  }

  // ── A · Honor Magic 7 Lite (412 px), oscuro ────────────────────────────
  let { p, ctx } = await abrir(412, 915, 'dark');
  const a = await p.evaluate(() => {
    const per = document.getElementById('cp-per'), sum = per && per.querySelector('summary');
    const tarj = [...document.querySelectorAll('.cp-tarjeta')];
    const t0 = tarj[0].getBoundingClientRect();
    return {
      acc: [...document.querySelectorAll('.cp-acciones .bt')].map(b => Math.round(b.getBoundingClientRect().height)),
      carpeta: _comprasCarpetaSoportada(),
      perCerrado: !!per && !per.open, sumAlto: sum && Math.round(sum.getBoundingClientRect().height), perTxt: (document.getElementById('cp-per-txt') || {}).textContent,
      menu: !!document.getElementById('cpMenuBtn'),
      kpisViejos: document.querySelectorAll('#cp-resumen .kpi').length,
      total: (document.querySelector('#cp-resumen .cp-sum__tot b') || {}).textContent,
      det: (document.querySelector('#cp-resumen .cp-sum__det') || {}).textContent,
      contador: (document.querySelector('#sbx-res-compras .sbx-resumen') || {}).textContent,
      verViejo: document.querySelectorAll('.cp-tarjeta__ver').length, flechas: document.querySelectorAll('.cp-tarjeta .cp-tarjeta__ir').length,
      altoTarjeta: Math.round(t0.height), primera: Math.round(t0.top + window.scrollY),
      estilosEnLinea: document.querySelectorAll('.cp-tarjeta [style], #cp-resumen [style], .cp-per [style]').length,
      provEtq: (document.querySelector('label[for="cp-filtro-prov"]') || {}).textContent, provAlto: Math.round(document.getElementById('cp-filtro-prov').getBoundingClientRect().height),
      desborde: document.documentElement.scrollWidth > window.innerWidth
    };
  });
  // v5.86: si el navegador lee carpetas, hay una tercera acción («Carpeta de informes»); el resto no cambia.
  chk('Acciones «Captura manual», «Importar archivo» (y «Carpeta de informes» si hay soporte) visibles, de 44–46 px', a.acc.length === (a.carpeta ? 3 : 2) && a.acc.every(h => h >= 44 && h <= 46), JSON.stringify([a.acc, a.carpeta]));
  chk('★ Periodo y fechas en un desplegable de ≥ 44 px, cerrado sin rango y con el texto del periodo', a.perCerrado && a.sumAlto >= 44 && /Semana en curso y anterior/.test(a.perTxt), JSON.stringify(a));
  chk('Sin rango no hay ⋮ de exportar (decisión v5.65 intacta)', !a.menu);
  chk('★ Resumen en franja: Total $13,712.00 destacado; 2 entradas · 2 proveedores · 3 líneas; 1 cancelada que no suma (ya no hay 4 recuadros)',
      a.kpisViejos === 0 && a.total === '$13,712.00' && /2 entradas/.test(a.det) && /2 proveedores/.test(a.det) && /3 líneas/.test(a.det) && /1 cancelada, no suma/.test(a.det), JSON.stringify([a.total, a.det]));
  chk('★ El contador de la lista dice cuántas están canceladas (3 entradas · 1 cancelada): cuadra con el resumen', /3\s*entradas/.test(a.contador) && /1 cancelada/.test(a.contador), a.contador);
  chk('★ Tarjeta compacta: sin la fila «Ver productos», con flecha › y ≤ 100 px', a.verViejo === 0 && a.flechas === 3 && a.altoTarjeta <= 100, JSON.stringify([a.verViejo, a.flechas, a.altoTarjeta]));
  // v5.74 — la fila de clasificación (Total · Inventario · Gasto · Otros, 48 px) empuja la lista ~56 px: 518 → 574 px.
  chk('★ La lista sigue más arriba que antes de v5.72 (primera entrada antes de 600 px; entonces 685 px)', a.primera < 600, a.primera);
  chk('Sin estilos en línea en tarjetas, resumen y desplegable', a.estilosEnLinea === 0, a.estilosEnLinea);
  chk('Proveedor: sin fila de etiqueta, con nombre accesible y 44 px', a.provEtq === 'Proveedor' && a.provAlto >= 44, JSON.stringify([a.provEtq, a.provAlto]));
  chk('Sin desborde horizontal a 412 px', !a.desborde);

  // La tarjeta sigue abriendo el detalle
  await p.click('.cp-tarjeta[data-compra-id="C2"]'); await p.waitForTimeout(200);
  chk('★ Tocar la tarjeta abre el detalle de la entrada (comprasVerDetalle)', await p.evaluate(() => !!document.getElementById('cd-wrap') && /GRUPO MODELO/.test(document.getElementById('cd-titulo').textContent)));
  await p.evaluate(() => comprasCerrarDetalle());

  // El desplegable se abre y el rango funciona
  await p.click('#cp-per summary'); await p.waitForTimeout(80);
  const ab = await p.evaluate(() => ({ open: document.getElementById('cp-per').open, d: Math.round(document.getElementById('cp-desde').getBoundingClientRect().height), h: Math.round(document.getElementById('cp-hasta').getBoundingClientRect().height) }));
  chk('Tocar el periodo abre Desde / Hasta (44 px)', ab.open && ab.d >= 44 && ab.h >= 44, JSON.stringify(ab));
  await p.evaluate(() => comprasCambiarRango('desde', '2026-12-05')); await p.waitForTimeout(250);
  await p.evaluate(() => comprasCambiarRango('hasta', '2026-12-05')); await p.waitForTimeout(250);
  const r = await p.evaluate(() => ({ txt: document.getElementById('cp-per-txt').textContent, menu: !!document.getElementById('cpMenuBtn'), limpiar: !document.getElementById('cp-rango-limpiar').hidden, total: document.querySelector('#cp-resumen .cp-sum__tot b').textContent }));
  chk('★ Con rango: el texto del periodo lo nombra, aparece «Quitar fechas» y el ⋮ de exportar; el Total sigue al rango', /05\/12\/2026/.test(r.txt) && r.limpiar && r.menu && r.total === '$13,712.00', JSON.stringify(r));
  await p.evaluate(() => renderTab()); await p.waitForTimeout(150);
  chk('Al volver a pintar con un rango elegido, el desplegable aparece abierto', await p.evaluate(() => document.getElementById('cp-per').open));
  await p.click('#cp-rango-limpiar'); await p.waitForTimeout(250);
  chk('«Quitar fechas» regresa a «Semana en curso y anterior» y quita el ⋮', await p.evaluate(() => /Semana en curso y anterior/.test(document.getElementById('cp-per-txt').textContent) && !document.getElementById('cpMenuBtn')));
  await ctx.close();

  // ── B · 360 px y PC, en los dos temas ───────────────────────────────────
  for (const [w, h, tema] of [[360, 780, 'light'], [360, 780, 'dark'], [1440, 900, 'light'], [1440, 900, 'dark']]) {
    ({ p, ctx } = await abrir(w, h, tema));
    const b = await p.evaluate(() => ({ desborde: document.documentElement.scrollWidth > window.innerWidth,
      tot: getComputedStyle(document.querySelector('.cp-sum__tot b')).color, fondo: getComputedStyle(document.querySelector('.cp-sum')).backgroundColor }));
    chk(`${w} px · ${tema}: sin desborde; la franja del resumen se pinta con los tokens del tema`, !b.desborde && b.tot !== b.fondo, JSON.stringify(b));
    await ctx.close();
  }

  chk('Sin errores de JavaScript en toda la prueba', errs.length === 0, errs.join(' | '));
  await nav.close();
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + (c.d || ''))));
  const f = C.filter(c => !c.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
  process.exit(f ? 1 : 0);
})();

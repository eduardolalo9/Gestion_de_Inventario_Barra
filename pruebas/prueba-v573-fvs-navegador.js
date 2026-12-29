// v5.73 en la app real (Chromium): rediseño de Físico vs Sistema (opción A + «quitar el Excel»,
// autorizado por Eduardo, 6-dic-2026).
//
// Vigila las dos mitades del trato:
//   · el aspecto: Dif. y Neto junto al producto (en el teléfono se leen SIN deslizar la tabla), resumen en una
//     franja con las insignias dentro, chips + controles en una fila, sin la leyenda de orden, «Exportar» en un ⋮
//     del encabezado (con su alcance), sin el botón «Excel» de la barra superior EN ESTA pantalla, casillas e
//     insignias con área táctil ≥ 44 px; sin desborde a 360 / 412 px (Honor Magic 7 Lite) ni en PC; los dos temas;
//   · que no se perdió NADA: mismas cifras por fila (dif., neto, físico, sistema), el ⋮ sigue llamando a
//     exportarDiferenciasExcel, sin permiso de exportar no hay ⋮, y el «Excel» del conteo sigue en las demás
//     vistas de Inventario.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

const MONTAJE = (a) => {
  try { localStorage.setItem('inventarioApp_theme', a.tema); } catch (_) {}
  document.documentElement.setAttribute('data-theme', a.tema);
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'u1'; currentUserRole = a.rol === 'admin' ? 'admin' : 'user';
  _authzState.loaded = true; _authzState.overrides = {};
  _authzState.permissions = new Set(a.rol === 'admin' ? ['*'] : ['inventory.count', 'inventory.viewAll']);
  products = [
    { id: 'A', name: 'TEQUILA FALTANTE', group: 'TEQUILA', unit: 'Botellas', precio: 100, stockMinimo: 1, stockByArea: { almacen: 10 } },
    { id: 'B', name: 'RON SOBRANTE', group: 'RON', unit: 'Botellas', precio: 50, stockMinimo: 1, stockByArea: { almacen: 2 } },
    { id: 'C', name: 'VODKA SIN CONTAR', group: 'VODKA', unit: 'Botellas', precio: 20, stockMinimo: 1, stockByArea: { almacen: 5 } },
    { id: 'D', name: 'RON COINCIDE', group: 'RON', unit: 'Piezas', precio: 12.5, stockMinimo: 1, stockByArea: { almacen: 4 } }
  ];
  auditoriaConteo = { A: { almacen: { enteras: 6, abiertas: [] } }, B: { almacen: { enteras: 3, abiertas: [] }, barra1: { enteras: 2, abiertas: [] } },
    D: { almacen: { enteras: 4, abiertas: [] } } };
  myAuditoriaConteo = JSON.parse(JSON.stringify(auditoriaConteo));
  _auditoriaSessionId = 'INV1001'; _inventarioActivoId = 'INV1001';
  _inventarioActivo = { estado: 'SINCRONIZADO', numero: 1001, fechaCreacion: Date.now() };
  allUsersAuditoria = {}; activeTab = 'inventario'; auditoriaView = 'fisico_vs_sistema'; renderTab();
};

async function abrir(nav, vp, rol, tema) {
  const ctx = await nav.newContext({ viewport: vp, hasTouch: vp.width < 600 });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  p.on('dialog', d => d.dismiss());
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
  await p.waitForTimeout(600);
  await p.evaluate(MONTAJE, { rol, tema }); await p.waitForTimeout(250);
  return { ctx, p, errs };
}

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());

  // ═══ A · Honor Magic 7 Lite (412 px), oscuro, administración ═══
  let { ctx, p, errs } = await abrir(nav, { width: 1366, height: 800 }, 'admin', 'dark');
  const a = await p.evaluate(() => {
    const ths = Array.from(document.querySelectorAll('.fvs-t thead th')).map(t => t.textContent.replace(/\s+/g, ' ').trim());
    const filaA = Array.from(document.querySelectorAll('tr.fvs-t__fila')).find(tr => /TEQUILA FALTANTE/.test(tr.textContent));
    const tds = Array.from(filaA.querySelectorAll('td'));
    const dif = filaA.querySelector('.fvs-t__dif').getBoundingClientRect(), neto = filaA.querySelector('.fvs-t__neto').getBoundingClientRect();
    const f0 = document.querySelector('tr.fvs-t__fila').getBoundingClientRect();
    const res = document.querySelectorAll('.fvs-kpi');
    return {
      ths, celdas: tds.map(td => td.innerText.replace(/\s+/g, ' ').trim()),
      difDentro: dif.right <= innerWidth && dif.left >= 0, netoDentro: neto.right <= innerWidth && neto.left >= 0,
      scrollTabla: document.querySelector('.fvs-t-wrap').scrollLeft,
      primera: Math.round(f0.top + scrollY),
      franjas: res.length, badgesDentro: !!document.querySelector('.fvs-res .fvs-badges'),
      resTxt: res[0] ? res[0].textContent.replace(/\s+/g, ' ').trim() : '',
      fila: !!document.querySelector('.ps-bus #fvsFiltrosBtn'), orden: document.querySelectorAll('.fvs-orden').length,
      excelBarra: (document.getElementById('headerActions').innerHTML || '').trim(),
      menu: !!document.getElementById('fvsMenuBtn'), expEnCtl: !!document.querySelector('.fvs-ctl #fvsExportBtn'),
      desborde: document.documentElement.scrollWidth > innerWidth
    };
  });
  chk('★ Encabezado: Producto · Dif. · Neto primero; luego áreas, Físico y Sistema', a.ths[0] === 'Producto' && a.ths[1] === 'Dif.' && a.ths[2] === 'Neto' && a.ths[a.ths.length - 2] === 'Físico' && a.ths[a.ths.length - 1] === 'Sistema', JSON.stringify(a.ths));
  chk('★ Mismas cifras por fila: dif. −4 Faltante, neto −$400, físico 6, sistema 10', a.celdas[0] === '-4.00 Faltante' && a.celdas[1] === '-$400.00' && a.celdas[a.celdas.length - 2] === '6.00' && a.celdas[a.celdas.length - 1] === '10.00', JSON.stringify(a.celdas));
  chk('★ En el teléfono Dif. y Neto se leen sin deslizar la tabla (dentro de la pantalla)', a.difDentro && a.netoDentro && a.scrollTabla === 0, JSON.stringify([a.difDentro, a.netoDentro, a.scrollTabla]));
  chk('★ Resumen en UNA franja con Neto, faltante · sobrante y el avance; las insignias van dentro',
      a.franjas === 1 && a.badgesDentro && /neto/i.test(a.resTxt) && /Faltante/.test(a.resTxt) && /Sobrante/.test(a.resTxt) && /3\/4 contados/.test(a.resTxt) && /1 sin contar/.test(a.resTxt), a.resTxt);   // v5.93: resumen compacto
  chk('Chips y controles en una sola fila; sin la leyenda de orden', a.fila && a.orden === 0);
  // v5.73 — «Muestreo» se llama «Reconteo» (pedido de Eduardo); mismas funciones e identificadores.
  chk('★ La segunda pestaña se llama «Reconteo» (antes «Muestreo») y conserva su identificador', await p.evaluate(() => { const t = document.getElementById('fvsTab-muestreo');
    return !!t && /^Reconteo\s*0$/.test(t.textContent.trim()) && !/Muestreo/.test(document.getElementById('tabContent').textContent); }));
  chk('★ La lista empieza más arriba (primera fila antes de 700 px; antes 836 px)', a.primera < 700, a.primera);
  chk('★ Sin el «Excel» de la barra superior en esta pantalla; Exportar vive en el ⋮ del encabezado', a.excelBarra === '' && a.menu && !a.expEnCtl, JSON.stringify([a.excelBarra.slice(0, 80), a.menu, a.expEnCtl]));
  chk('Sin desborde horizontal a 412 px', !a.desborde);

  // Con importes reales de barra (Don Julio 70: −4 × $1,480 = −$5,920.00) Neto sigue a la vista: se mide contra el
  // borde de la TABLA, no de la pantalla (la primera versión de esta prueba medía la pantalla y no lo vio).
  const g = await p.evaluate(() => { products[0].precio = 1480; renderTab();
    const W = document.querySelector('.fvs-t-wrap').getBoundingClientRect();
    return Array.from(document.querySelectorAll('tr.fvs-t__fila .fvs-t__neto')).map(n => ({ t: n.textContent, ok: n.getBoundingClientRect().right <= W.right + 0.5 })); });
  chk('★ Con −$5,920.00 la columna Neto entera cabe en la tabla a 412 px, sin deslizar', g.length === 4 && g.every(x => x.ok) && g.some(x => x.t === '-$5,920.00'), JSON.stringify(g));
  await p.evaluate(() => { products[0].precio = 100; renderTab(); });

  // El ⋮ abre, el elemento mide ≥ 44 px, dice el alcance y llama a exportarDiferenciasExcel
  await p.click('#fvsMenuBtn'); await p.waitForTimeout(120);
  const m = await p.evaluate(() => { const b = document.getElementById('fvsExportBtn'), r = b.getBoundingClientRect();
    return { vis: r.height > 0, h: Math.round(r.height), dentro: r.right <= innerWidth + 1 && r.left >= 0, txt: b.innerText.replace(/\s+/g, ' ').trim() }; });
  chk('★ El ⋮ muestra «Exportar diferencias a Excel» con su alcance (4 productos · Todos los grupos), ≥ 44 px y dentro', m.vis && m.h >= 44 && m.dentro && /Exportar diferencias a Excel/.test(m.txt) && /4 productos · Todos los grupos/.test(m.txt), JSON.stringify(m));
  await p.evaluate(() => { window.__exp = 0; const o = window.exportarDiferenciasExcel; window.exportarDiferenciasExcel = function () { window.__exp++; return { ok: true }; }; window.__expO = o; });
  await p.click('#fvsExportBtn'); await p.waitForTimeout(120);
  chk('★ Tocar Exportar llama a exportarDiferenciasExcel (la misma función de siempre)', await p.evaluate(() => window.__exp === 1));
  await p.evaluate(() => { window.exportarDiferenciasExcel = window.__expO; });

  // Áreas táctiles ampliadas (sin agrandar lo visible)
  const t = await p.evaluate(() => {
    const prueba = (el) => { const r = el.getBoundingClientRect(), x = r.left + r.width / 2;
      const arr = document.elementFromPoint(x, r.top - 5), aba = document.elementFromPoint(x, r.bottom + 5);
      return { h: Math.round(r.height), arriba: !!arr && el.contains(arr), abajo: !!aba && el.contains(aba) }; };
    const sel = document.querySelector('.fvs-t__selw'), bad = document.querySelector('.fvs-badges summary');
    return { sel: sel ? prueba(sel) : null, bad: bad ? prueba(bad) : null };
  });
  chk('Casilla de selección: área táctil de 44 px', t.sel && t.sel.h >= 44, JSON.stringify(t.sel));
  chk('Insignias: el toque a 5 px fuera de ellas todavía las abre (área ampliada)', t.bad && t.bad.arriba && t.bad.abajo, JSON.stringify(t.bad));
  await p.click('.fvs-t__selw input'); await p.waitForTimeout(150);
  chk('La casilla sigue respondiendo al toque directo', await p.evaluate(() => !!document.querySelector('.fvs-t__selw input:checked')));

  // Al salir de Físico vs Sistema vuelve el «Excel» del conteo
  await p.evaluate(() => { auditoriaView = 'selection'; renderTab(); }); await p.waitForTimeout(150);
  chk('★ En las demás vistas de Inventario el «Excel» del conteo sigue en la barra superior', await p.evaluate(() => /exportarAuditoriaExcel/.test(document.getElementById('headerActions').innerHTML)));
  chk('Sin errores de JavaScript (412 px)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // ═══ B · Sin permiso de exportar: no hay ⋮ ═══
  ({ ctx, p, errs } = await abrir(nav, { width: 1366, height: 800 }, 'ver', 'light'));
  chk('Sin permiso de exportar no aparece el ⋮ (ni el «Excel» de la barra)', await p.evaluate(() => !document.getElementById('fvsMenuBtn') && document.getElementById('headerActions').innerHTML.trim() === ''));
  await ctx.close();

  // ═══ C · 360 px y PC, en los dos temas ═══
  for (const [w, h, tema] of [[360, 780, 'light'], [360, 780, 'dark'], [1440, 900, 'light'], [1440, 900, 'dark']]) {
    ({ ctx, p, errs } = await abrir(nav, { width: w, height: h }, 'admin', tema));
    const b = await p.evaluate(() => { const r = document.querySelector('.fvs-res'), wrap = document.querySelector('.fvs-t-wrap') || { scrollWidth: 0, clientWidth: 0 };   /* v5.93: < 1280 px son tarjetas */
      return { desborde: document.documentElement.scrollWidth > innerWidth, fondo: getComputedStyle(r).backgroundColor,
        f: getComputedStyle(document.querySelector('.fvs-badge--f')).color, cabe: wrap.scrollWidth <= wrap.clientWidth + 1 }; });
    chk(`${w} px · ${tema}: sin desborde; franja con fondo y faltante en color` + (w > 1000 ? '; la tabla cabe completa' : ''),
        !b.desborde && b.fondo !== 'rgba(0, 0, 0, 0)' && b.f !== b.fondo && (w < 1000 || b.cabe), JSON.stringify(b));
    chk(`${w} px · ${tema}: sin errores de JavaScript`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }

  await nav.close();
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
  const f = C.filter(c => !c.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
  process.exit(f ? 1 : 0);
})();

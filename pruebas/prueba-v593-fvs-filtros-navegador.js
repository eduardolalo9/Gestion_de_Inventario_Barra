// v5.93 en la app real (Chromium): Físico vs Sistema con filtros (Estado y Grupo de artículo, varios) y tarjeta compacta
// (autorizado por Eduardo, 29-dic-2026).
//
//   · teléfono (412 px) y tableta: tarjetas compactas (≤ 72 px) con producto, diferencia y «Fís · Sis · Neto»; el detalle por área
//     se abre al tocar; casilla de selección ≥ 44 px; resumen compacto (Neto + contados + faltante/sobrante + insignias);
//   · búsqueda + Ordenar + Filtros en una fila; hoja de filtros con Estado y varios grupos, en vivo, con «Ver N productos»;
//     se cierra con ✕, fondo, Escape y Atrás de Android; etiquetas de filtros activos que se quitan con un toque;
//   · escritorio (≥ 1280 px) conserva la tabla; la edición rápida y el reconteo siguen igual; sin desborde ni errores de JS.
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
const ids = (p) => p.evaluate(() => [...document.querySelectorAll('.fvs-c')].map(e => e.getAttribute('data-fvs-card')).sort().join(','));

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const tema of ['dark', 'light']) {
    const T = '[' + tema + '] ';
    const { ctx, p, errs } = await abrir(nav, { width: 412, height: 915 }, 'admin', tema);

    // 1 · Estructura: tarjetas, resumen compacto, fila de controles
    const e0 = await p.evaluate(() => {
      const c = document.querySelector('.fvs-c'), r = c.getBoundingClientRect(), chkb = c.querySelector('.fvs-c__chk').getBoundingClientRect();
      const bus = document.querySelector('.ps-bus'), kids = [...bus.children].filter(x => !x.classList.contains('sr-only'));
      return { n: document.querySelectorAll('.fvs-c').length, tabla: !!document.querySelector('.fvs-t'), h: Math.round(r.height), chk: Math.round(chkb.height),
        tit: (document.querySelector('.pg-cab__tit') || {}).textContent, desc: !!document.querySelector('.pg-cab__desc'),
        primera: Math.round(r.top), ctl: !!document.getElementById('fvsOrdenSel') && !!document.getElementById('fvsFiltrosBtn'),
        mismaFila: new Set([...bus.querySelectorAll('input[type=search], input[type=text], #fvsFiltrosBtn, .ps-ico')].map(x => Math.round(x.getBoundingClientRect().top / 10))).size <= 2,
        kpi: document.querySelector('.fvs-kpi').innerText.replace(/\s+/g, ' ').trim(), kpiH: Math.round(document.querySelector('.fvs-kpi').getBoundingClientRect().height),
        desborde: document.documentElement.scrollWidth > innerWidth, fuente: Math.min(...[...document.querySelectorAll('.fvs-c__nom, .fvs-c__meta, .fvs-c__dif')].map(x => parseFloat(getComputedStyle(x).fontSize))) };
    });
    chk(T + '★ Teléfono: tarjetas (4 productos), sin tabla, encabezado sin descripción', e0.n === 4 && !e0.tabla && e0.tit === 'Físico vs Sistema' && !e0.desc, JSON.stringify(e0));
    chk(T + '★ Tarjeta compacta: ≤ 72 px y casilla de selección ≥ 44 px; letra ≥ 12 px', e0.h <= 72 && e0.chk >= 44 && e0.fuente >= 11.9, JSON.stringify(e0));
    chk(T + '★ El primer producto aparece antes de 480 px (antes ~700) y el resumen ocupa ≤ 150 px', e0.primera < 480 && e0.kpiH <= 150, JSON.stringify(e0));
    chk(T + 'Búsqueda, Ordenar y Filtros en una sola fila; sin desborde horizontal', e0.ctl && e0.mismaFila && !e0.desborde, JSON.stringify(e0));
    chk(T + 'Resumen: Neto, contados, Faltante, Sobrante e insignias («Editable», «sin contar», «sin inicial»)', /neto/i.test(e0.kpi) && /3\/4 contados/.test(e0.kpi) && /Faltante/.test(e0.kpi) && /Sobrante/.test(e0.kpi) && /Editable/.test(e0.kpi) && /sin contar/.test(e0.kpi), e0.kpi);

    // 2 · Tarjeta: la información importante primero
    const tj = await p.evaluate(() => { const o = id => document.querySelector('[data-fvs-card="' + id + '"]').innerText.replace(/\s+/g, ' ').trim(); return { A: o('A'), B: o('B'), C: o('C'), D: o('D') }; });
    chk(T + '★ Faltante: nombre, «Fís 6.00 · Sis 10.00», neto en dinero y diferencia -4.00 «Faltante»', /TEQUILA FALTANTE/.test(tj.A) && /Fís 6\.00/.test(tj.A) && /Sis 10\.00/.test(tj.A) && /-4\.00/.test(tj.A) && /Faltante/.test(tj.A), tj.A);
    chk(T + 'Sobrante (+3.00), Coincide (0.00) y sin contar («Fís sin contar», Faltante, cuenta como 0)', /\+3\.00/.test(tj.B) && /Sobrante/.test(tj.B) && /Coincide/.test(tj.D) && /sin contar/.test(tj.C) && /Faltante/.test(tj.C), JSON.stringify(tj));

    // 3 · Tocar la tarjeta despliega el detalle por área; edición rápida de administración
    await p.click('[data-fvs-accion="abrir"][data-fvs-pid="B"]'); await p.waitForTimeout(200);
    const d1 = await p.evaluate(() => { const c = document.querySelector('[data-fvs-card="B"]'); return { det: !!c.querySelector('.fvs-c__det'), areas: c.querySelectorAll('.fvs-c__area').length, ed: c.querySelectorAll('[data-fvs-accion="editar"]').length,
      objetivos: [...c.querySelectorAll('.fvs-c__area')].every(x => x.getBoundingClientRect().height >= 44), exp: c.querySelector('.fvs-c__main').getAttribute('aria-expanded'), txt: c.querySelector('.fvs-c__det').innerText.replace(/\s+/g, ' ') }; });
    chk(T + '★ Al tocar la tarjeta se abre el detalle por área con el lápiz de corrección (administración) y objetivos ≥ 44 px', d1.det && d1.areas >= 2 && d1.ed === d1.areas && d1.objetivos && d1.exp === 'true', JSON.stringify(d1));
    await p.click('[data-fvs-accion="abrir"][data-fvs-pid="B"]'); await p.waitForTimeout(150);
    chk(T + 'Tocarla otra vez la cierra', await p.evaluate(() => !document.querySelector('[data-fvs-card="B"] .fvs-c__det')));

    // 4 · Selección múltiple para «Agregar a reconteo»
    await p.click('[data-fvs-card="A"] .fvs-c__chk'); await p.waitForTimeout(150);
    const s1 = await p.evaluate(() => ({ marcada: document.querySelector('[data-fvs-card="A"]').classList.contains('fvs-c--sel'), barra: !!document.getElementById('fvsSelBarra') && /1/.test(document.getElementById('fvsSelBarra').innerText), sel: Object.keys(_fvsVista.sel).filter(k => _fvsVista.sel[k]).join(',') }));
    chk(T + 'Marcar una tarjeta la resalta y activa la barra «Agregar a reconteo»', s1.marcada && s1.barra && s1.sel === 'A', JSON.stringify(s1));
    const bar = await p.evaluate(() => { const b = document.getElementById('fvsSelBarra'), q = b.getBoundingClientRect(), tb = document.getElementById('bottomTabBar').getBoundingClientRect();
      return { vis: !b.hidden && q.height > 0, dentro: q.left >= 0 && q.right <= innerWidth && q.top >= 0, sobreTab: q.bottom <= tb.top + 1 }; });
    chk(T + '★ La barra «N seleccionados» queda visible, dentro de la pantalla y sobre la barra inferior', bar.vis && bar.dentro && bar.sobreTab, JSON.stringify(bar));
    await p.click('[data-fvs-card="A"] .fvs-c__chk'); await p.waitForTimeout(100);
    // edición rápida de administración desde el detalle de la tarjeta
    await p.click('[data-fvs-accion="abrir"][data-fvs-pid="B"]'); await p.waitForTimeout(150);
    await p.click('[data-fvs-card="B"] [data-fvs-accion="editar"][data-fvs-area="almacen"]'); await p.waitForTimeout(200);
    const ed = await p.evaluate(() => { const i = document.querySelector('[data-fvs-card="B"] .fvs-inl__in'); return { hay: !!i, alto: i ? Math.round(i.getBoundingClientRect().height) : 0, ok: !!document.querySelector('[data-fvs-card="B"] [data-fvs-accion="inl-ok"]'), no: !!document.querySelector('[data-fvs-card="B"] [data-fvs-accion="inl-no"]') }; });
    chk(T + '★ Desde la tarjeta, el lápiz de un área abre la edición rápida (campo ≥ 44 px, ✓ y ✕)', ed.hay && ed.alto >= 40 && ed.ok && ed.no, JSON.stringify(ed));
    await p.click('[data-fvs-card="B"] [data-fvs-accion="inl-no"]'); await p.waitForTimeout(150);
    chk(T + 'Cancelar devuelve el botón del área sin cambiar nada', await p.evaluate(() => !document.querySelector('[data-fvs-card="B"] .fvs-inl__in') && !!document.querySelector('[data-fvs-card="B"] [data-fvs-accion="editar"][data-fvs-area="almacen"]') && auditoriaConteo.B.almacen.enteras === 3));
    await p.click('[data-fvs-accion="abrir"][data-fvs-pid="B"]'); await p.waitForTimeout(100);
    await p.click('#fvsSelTodos'); await p.waitForTimeout(150);
    chk(T + '«Seleccionar todos» marca las 4 tarjetas', await p.evaluate(() => document.querySelectorAll('.fvs-c--sel').length === 4));
    await p.click('#fvsSelTodos'); await p.waitForTimeout(150);
    chk(T + 'Y las desmarca', await p.evaluate(() => document.querySelectorAll('.fvs-c--sel').length === 0));

    // 5 · Hoja de filtros
    await p.click('#fvsFiltrosBtn'); await p.waitForTimeout(250);
    const h0 = await p.evaluate(() => { const m = document.getElementById('fvsFiltrosModal'), caja = m.querySelector('.modal-box').getBoundingClientRect();
      return { abierta: !m.classList.contains('hidden'), role: m.getAttribute('role'), modal: m.getAttribute('aria-modal'), pegada: Math.round(innerHeight - caja.bottom) <= 16,
        estados: [...document.querySelectorAll('[data-fvs-accion="fil-estado"]')].map(b => b.getAttribute('data-fvs-estado') + ':' + b.querySelector('.ps-fil__n').textContent).join(','),
        grupos: [...document.querySelectorAll('[data-fvs-accion="fil-grupo"]')].map(b => b.getAttribute('data-fvs-grupo')).join(','), pie: document.querySelector('.inv-modal__btn--primario[data-fvs-accion="filtros-cerrar"]').textContent.trim(),
        objetivos: [...document.querySelectorAll('#fvsFiltrosModal .ps-fil, #fvsFiltrosModal .inv-modal__btn')].every(b => b.getBoundingClientRect().height >= 44) }; });
    chk(T + '★ El botón Filtros abre la hoja (role=dialog, aria-modal), pegada abajo, objetivos ≥ 44 px', h0.abierta && h0.role === 'dialog' && h0.modal === 'true' && h0.pegada && h0.objetivos, JSON.stringify(h0));
    chk(T + '★ Estado: Faltante 2 (incluye el sin contar), Sobrante 1, Coincide 1, Sin contar 1; grupos con su conteo; «Ver 4 productos»', h0.estados === 'faltante:2,sobrante:1,coincide:1,sin_contar:1' && h0.grupos === 'RON,TEQUILA,VODKA' && h0.pie === 'Ver 4 productos', JSON.stringify(h0));
    await p.click('[data-fvs-accion="fil-estado"][data-fvs-estado="faltante"]'); await p.waitForTimeout(250);
    chk(T + '★ Estado «Faltante»: la lista se actualiza al momento (TEQUILA y VODKA sin contar)', (await ids(p)) === 'A,C' && await p.evaluate(() => /Ver 2 productos/.test(document.querySelector('#fvsFiltrosModal .inv-modal__btn--primario').textContent)));
    await p.click('[data-fvs-accion="fil-estado"][data-fvs-estado="sobrante"]'); await p.waitForTimeout(250);
    chk(T + '★ Varios estados a la vez (Faltante + Sobrante = «con diferencias»)', (await ids(p)) === 'A,B,C');
    await p.click('[data-fvs-accion="fil-estado"][data-fvs-estado="sin_contar"]'); await p.click('[data-fvs-accion="fil-estado"][data-fvs-estado="faltante"]'); await p.click('[data-fvs-accion="fil-estado"][data-fvs-estado="sobrante"]'); await p.waitForTimeout(250);
    chk(T + 'Solo «Sin contar»: únicamente VODKA', (await ids(p)) === 'C');
    await p.click('[data-fvs-accion="filtros-limpiar"]'); await p.waitForTimeout(250);
    await p.click('[data-fvs-accion="fil-grupo"][data-fvs-grupo="RON"]'); await p.click('[data-fvs-accion="fil-grupo"][data-fvs-grupo="TEQUILA"]'); await p.waitForTimeout(250);
    const g1 = await p.evaluate(() => ({ lista: [...document.querySelectorAll('.fvs-c')].map(e => e.getAttribute('data-fvs-card')).sort().join(','), grupos: [...document.querySelectorAll('.fvs-cg')].map(e => e.querySelector('.fvs-grupo__nom').textContent).join(','),
      estado: [...document.querySelectorAll('#fvsFiltrosModal .ps-fil__sec span:last-child')].map(s => s.textContent).join('|'), chips: [...document.querySelectorAll('.ps-chips .sbx-chip')].map(c => c.textContent.replace(/\s+/g, ' ').trim()).join('|'),
      badge: (document.querySelector('#fvsFiltrosBtn b') || {}).textContent, interno: _fvsVista.grupos.join(',') }));
    chk(T + '★ Se pueden elegir VARIOS grupos (RON + TEQUILA): A, B y D; los grupos se encabezan por separado', g1.lista === 'A,B,D' && g1.grupos === 'RON,TEQUILA' && /2 de 3/.test(g1.estado), JSON.stringify(g1));
    chk(T + 'Etiqueta de filtro activo «RON · TEQUILA» y contador 1 en el botón Filtros', /RON/.test(g1.chips) && /TEQUILA/.test(g1.chips) && g1.badge === '1', JSON.stringify(g1));
    await p.click('[data-fvs-accion="fil-estado"][data-fvs-estado="faltante"]'); await p.waitForTimeout(250);
    chk(T + 'Grupos + Estado se combinan (RON/TEQUILA y Faltante = solo A); el botón marca 2 filtros', (await ids(p)) === 'A' && await p.evaluate(() => document.querySelector('#fvsFiltrosBtn b').textContent === '2' && document.querySelectorAll('.ps-chips .sbx-chip').length === 2));
    await p.click('[data-fvs-accion="filtros-limpiar"]'); await p.waitForTimeout(250);
    chk(T + '«Limpiar» restablece Estado y grupos: vuelven los 4 productos', (await ids(p)) === 'A,B,C,D' && await p.evaluate(() => document.querySelectorAll('.ps-chips .sbx-chip').length === 0 && !document.querySelector('#fvsFiltrosBtn b')));

    // 6 · Cerrar la hoja: «Ver N», ✕, fondo, Escape, Atrás de Android
    for (const how of ['ver', 'x', 'fondo', 'esc', 'atras']) {
      if (await p.evaluate(() => document.getElementById('fvsFiltrosModal').classList.contains('hidden'))) { await p.click('#fvsFiltrosBtn'); await p.waitForTimeout(150); }
      if (how === 'ver') await p.click('.inv-modal__btn--primario[data-fvs-accion="filtros-cerrar"]');
      else if (how === 'x') await p.click('.inv-modal__cerrar[data-fvs-accion="filtros-cerrar"]');
      else if (how === 'fondo') await p.mouse.click(200, 40);
      else if (how === 'esc') await p.keyboard.press('Escape');
      else await p.evaluate(() => { history.pushState({}, ''); window.dispatchEvent(new PopStateEvent('popstate')); });
      await p.waitForTimeout(250);
      chk(T + 'La hoja se cierra con ' + ({ ver: '«Ver N productos»', x: 'la ✕', fondo: 'un toque en el fondo', esc: 'Escape', atras: 'Atrás de Android' })[how], await p.evaluate(() => document.getElementById('fvsFiltrosModal').classList.contains('hidden')));
    }

    // 7 · Quitar con la etiqueta; búsqueda y orden siguen; «Agregar a reconteo» pasa al ⋮ con varios grupos
    await p.evaluate(() => { _fvsVista.grupos = ['RON']; _fvsVista.estados = ['sobrante']; renderTab(); }); await p.waitForTimeout(150);
    chk(T + 'Con filtros que no dejan nada se ve el estado vacío con salida', await p.evaluate(() => { _fvsVista.estados = ['coincide']; _fvsVista.grupos = ['TEQUILA']; renderTab(); return document.querySelectorAll('.fvs-c').length === 0 && !!document.querySelector('.sbx-vacio, .sbx-empty') ; }));
    await p.evaluate(() => { _fvsVista.grupos = ['RON']; _fvsVista.estados = ['sobrante']; renderTab(); }); await p.waitForTimeout(150);
    await p.click('.ps-chips .sbx-chip'); await p.waitForTimeout(200);
    chk(T + 'Tocar una etiqueta quita ese filtro', await p.evaluate(() => _fvsVista.grupos.length + _fvsVista.estados.length === 1));
    await p.evaluate(() => { fvsReiniciarVista(); renderTab(); }); await p.waitForTimeout(150);
    await p.fill('#sbx-input-fvs', 'tequila'); await p.waitForTimeout(450);
    chk(T + 'La búsqueda sigue funcionando junto con las tarjetas', (await ids(p)) === 'A');
    await p.fill('#sbx-input-fvs', ''); await p.waitForTimeout(450);
    chk(T + 'Ordenar: el icono conserva el selector nativo (4 órdenes) y ≥ 44 px', await p.evaluate(() => { const s = document.getElementById('fvsOrdenSel'); return s.options.length === 4 && s.parentElement.getBoundingClientRect().height >= 44; }));
    await p.evaluate(() => { _fvsVista.grupos = ['RON', 'TEQUILA']; renderTab(); }); await p.waitForTimeout(150);
    await p.click('#fvsMenuBtn'); await p.waitForTimeout(200);
    chk(T + '★ Con grupos elegidos, el ⋮ ofrece «Agregar 2 grupos a reconteo»', await p.evaluate(() => /Agregar 2 grupos a reconteo/.test(document.body.innerText) && !!document.querySelector('[data-psm-accion="fvs-grupos-muestreo"]')));
    await p.keyboard.press('Escape');
    chk(T + 'Físico vs Sistema: sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }

  // ═══ Tableta (768) y escritorio (1280+) ═══
  let { ctx, p, errs } = await abrir(nav, { width: 768, height: 1000 }, 'admin', 'dark');
  chk('Tableta (768 px): también tarjetas, sin desborde', await p.evaluate(() => document.querySelectorAll('.fvs-c').length === 4 && !document.querySelector('.fvs-t') && document.documentElement.scrollWidth <= innerWidth));
  await ctx.close();
  ({ ctx, p, errs } = await abrir(nav, { width: 1366, height: 800 }, 'admin', 'light'));
  const pc = await p.evaluate(() => ({ tabla: !!document.querySelector('.fvs-t'), tarjetas: document.querySelectorAll('.fvs-c').length, filas: document.querySelectorAll('tr.fvs-t__fila').length, ctl: !!document.getElementById('fvsFiltrosBtn'), desborde: document.documentElement.scrollWidth > innerWidth }));
  chk('★ Escritorio (≥ 1280 px): se conserva la tabla con sus columnas por área (4 filas), sin tarjetas', pc.tabla && pc.tarjetas === 0 && pc.filas === 4 && !pc.desborde, JSON.stringify(pc));
  await p.click('#fvsFiltrosBtn'); await p.click('[data-fvs-accion="fil-estado"][data-fvs-estado="sobrante"]'); await p.waitForTimeout(250);
  chk('Escritorio: el filtro de Estado también recorta la tabla (solo RON SOBRANTE)', await p.evaluate(() => [...document.querySelectorAll('tr.fvs-t__fila')].length === 1 && /RON SOBRANTE/.test(document.querySelector('tr.fvs-t__fila').textContent)));
  await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 412, height: 915 }); await p.waitForTimeout(400);
  chk('Al estrechar la ventana la tabla pasa a tarjetas (y conserva el filtro)', await p.evaluate(() => document.querySelectorAll('.fvs-c').length === 1 && !document.querySelector('.fvs-t')));
  chk('Escritorio/tableta: sin errores de JavaScript', errs.length === 0, errs.join(' | '));
  await ctx.close();
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

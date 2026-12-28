// v5.91 — Pedidos: casilla «Mostrar artículos sin sugerido», hoja de Filtros con VARIOS grupos y tarjeta compacta.
// Chromium real, datos ficticios en memoria (nada toca Firebase). 412 px (teléfono), claro y oscuro.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d === undefined ? '' : String(d).slice(0, 300) });
const PUERTO = process.env.PUERTO || '8080';

const MONTAR = (tema) => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  const b = document.getElementById('bannerEntorno'); if (b) b.style.display = 'none';
  document.documentElement.classList.toggle('dark', tema === 'dark'); document.documentElement.classList.toggle('light', tema !== 'dark');
  currentUserUid = 'u'; currentUserRole = 'admin'; _db = null;
  _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
  const P = (id, name, group, min, stock, extra) => Object.assign({ id, name, group, unit: 'Botellas', precio: 100, stockMinimo: min, conversion: 1, proveedor: 'PROV ' + group, stockByArea: { almacen: stock, barra1: 0, barra2: 0 } }, extra);
  products = [
    P('T1', 'TEQUILA ALFA BLANCO', 'TEQUILA', 8, 2), P('T2', 'TEQUILA ALFA REPOSADO', 'TEQUILA', 6, 3), P('T3', 'DON JULIO 70', 'TEQUILA', 6, 9),
    P('R1', 'RON BETA 8 AÑOS', 'RON', 6, 1), P('R2', 'RON BETA BLANCO', 'RON', 6, 12),
    P('W1', 'WHISKY GAMMA 12', 'WHISKY', 4, 0), P('V1', 'VODKA DELTA', 'VODKA', 4, 7),
    P('X1', 'MEZCAL SIN MINIMO', 'MEZCAL', 0, 5)   // sin stock mínimo: NUNCA entra a Pedidos
  ];
  cart = []; orders = [];
  _ps.seleccion = null; _ps.cantidades = {}; _ps.busqueda = ''; _ps.sinSug = true; _ps.grupos = []; _ps.plegado = false; _ps.fuente = 'sistema';
  activeTab = 'pedidos'; renderTab();
};
const ids = (sel) => `[...document.querySelectorAll('${sel}')].map(e => e.getAttribute('data-ps-card')).join(',')`;

(async () => {
  const nav = await chromium.launch({});
  for (const tema of ['dark', 'light']) {
    const T = tema + ' · 412 px · ';
    const ctx = await nav.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.evaluate(MONTAR, tema); await p.waitForTimeout(350);

    // 1 · Por defecto: con y sin sugerido, en dos secciones
    const e0 = await p.evaluate(() => ({
      con: [...document.querySelectorAll('.ps-card:not(.ps-card--sin)')].map(e => e.getAttribute('data-ps-card')).join(','),
      sin: [...document.querySelectorAll('.ps-card--sin')].map(e => e.getAttribute('data-ps-card')).join(','),
      tit: (document.querySelector('.pg-cab__tit') || {}).textContent, desc: !!document.querySelector('.pg-cab__desc'),
      marcados: [...document.querySelectorAll('.ps-card:not(.ps-card--sin) .ps-check')].every(c => c.getAttribute('aria-checked') === 'true'),
      sinMarcados: [...document.querySelectorAll('.ps-card--sin .ps-check')].every(c => c.getAttribute('aria-checked') === 'false'),
      cantSin: [...document.querySelectorAll('.ps-card--sin .ps-input')].map(i => i.value).join(','),
      secciones: [...document.querySelectorAll('.ps-micro')].map(m => m.textContent.replace(/\s+/g, ' ').trim()).join(' | '),
      mezcal: !!document.querySelector('[data-ps-card="X1"]'), desborde: document.documentElement.scrollWidth > innerWidth }));
    chk(T + '★ Por defecto salen los que tienen sugerido (T1,T2,R1,W1) y, aparte, los que no (T3,R2,V1); sin mínimo (X1) nunca', e0.con === 'T1,T2,R1,W1' || e0.con.split(',').sort().join(',') === 'R1,T1,T2,W1', JSON.stringify(e0));
    chk(T + 'Sin sugerido: salen del grupo «Sin sugerido», sin marcar y con Pedir 0; X1 (sin mínimo) no aparece', e0.sin.split(',').sort().join(',') === 'R2,T3,V1' && e0.sinMarcados && e0.cantSin === '0,0,0' && !e0.mezcal, JSON.stringify(e0));
    chk(T + 'Lo que hay que pedir viene marcado; encabezado sin descripción; dos secciones (Por pedir · 4 / Sin sugerido · 3)', e0.marcados && !e0.desc && e0.tit === 'Pedidos' && /Por pedir · 4/.test(e0.secciones) && /Sin sugerido · 3/.test(e0.secciones) && !e0.desborde, JSON.stringify(e0));

    // 2 · Tarjeta compacta de dos líneas
    const tj = await p.evaluate(() => { const c = document.querySelector('[data-ps-card="T1"]'), r = c.getBoundingClientRect(), inp = c.querySelector('.ps-input').getBoundingClientRect(), chkb = c.querySelector('.ps-check').getBoundingClientRect();
      return { h: Math.round(r.height), inp: [Math.round(inp.width), Math.round(inp.height)], chk: Math.round(chkb.height), txt: c.innerText.replace(/\s+/g, ' ').trim(), sinProv: !c.querySelector('.ps-card__prov, .ps-card__cod, .ps-card__pie'), dentro: r.right <= innerWidth && r.left >= 0 }; });
    chk(T + '★ Tarjeta compacta: ≤ 72 px, casilla y campo Pedir ≥ 44 px de objetivo, dentro de la pantalla', tj.h <= 72 && tj.inp[1] >= 44 && tj.chk >= 44 && tj.dentro, JSON.stringify(tj));
    chk(T + '★ Orden de la información: nombre → «2 de 8 botellas» + estado + Sug. → Pedir (sin código ni proveedor)', /^TEQUILA ALFA BLANCO 2 de 8 botellas Crítico Sug\. 6/i.test(tj.txt) && tj.sinProv, tj.txt);

    // 3 · Hoja de filtros: se abre, varios grupos, contadores y «Ver N»
    await p.click('[data-ps-accion="filtros"]'); await p.waitForTimeout(250);
    const h0 = await p.evaluate(() => { const m = document.getElementById('psFiltrosModal'), caja = m.querySelector('.modal-box').getBoundingClientRect();
      return { abierta: !m.classList.contains('hidden'), role: m.getAttribute('role'), modal: m.getAttribute('aria-modal'), grupos: [...document.querySelectorAll('[data-ps-accion="fil-grupo"]')].map(b => b.getAttribute('data-ps-grupo') + ':' + b.querySelector('.ps-fil__n').textContent).join(','),
        sinOn: document.querySelector('[data-ps-accion="fil-sin"]').getAttribute('aria-checked'), pie: document.querySelector('[data-ps-accion="filtros-cerrar"].inv-modal__btn').textContent.trim(), abajo: Math.round(caja.bottom), mitad: caja.top > innerHeight / 3,
        objetivos: [...document.querySelectorAll('#psFiltrosModal .ps-fil, #psFiltrosModal .inv-modal__btn')].every(b => b.getBoundingClientRect().height >= 44) }; });
    chk(T + '★ El botón Filtros abre la hoja (role=dialog, aria-modal), pegada abajo, con la casilla encendida y objetivos ≥ 44 px', h0.abierta && h0.role === 'dialog' && h0.modal === 'true' && h0.sinOn === 'true' && h0.abajo >= 915 - 16 && h0.objetivos, JSON.stringify(h0));
    chk(T + '★ Grupos con su conteo de productos (el grupo sin mínimos, MEZCAL, no se ofrece) y «Ver 7 productos»', h0.grupos === 'RON:2,TEQUILA:3,VODKA:1,WHISKY:1' && h0.pie === 'Ver 7 productos', JSON.stringify(h0));
    await p.click('[data-ps-accion="fil-grupo"][data-ps-grupo="TEQUILA"]'); await p.click('[data-ps-accion="fil-grupo"][data-ps-grupo="RON"]'); await p.waitForTimeout(250);
    const g1 = await p.evaluate(() => ({ lista: [...document.querySelectorAll('.ps-card')].map(e => e.getAttribute('data-ps-card')).sort().join(','), pie: document.querySelector('[data-ps-accion="filtros-cerrar"].inv-modal__btn').textContent.trim(),
      chips: [...document.querySelectorAll('.ps-chips .sbx-chip')].map(c => c.textContent.replace(/\s+/g, ' ').trim()).join('|'), badge: (document.querySelector('[data-ps-accion="filtros"] b') || {}).textContent, estado: document.querySelector('.ps-fil__sec').textContent.replace(/\s+/g, ' ').trim(), grupos: _ps.grupos.join(',') }));
    chk(T + '★ Se pueden elegir VARIOS grupos (TEQUILA + RON): la lista se actualiza al momento', g1.lista === 'R1,R2,T1,T2,T3' && g1.pie === 'Ver 5 productos' && /2 de 4/.test(g1.estado), JSON.stringify(g1));
    chk(T + 'Etiqueta de filtro activo «RON · TEQUILA» (o en el orden elegido) y contador 1 en el botón Filtros', /TEQUILA/.test(g1.chips) && /RON/.test(g1.chips) && g1.badge === '1', JSON.stringify(g1));

    // 4 · Casilla «Mostrar artículos sin sugerido»
    await p.click('[data-ps-accion="fil-sin"]'); await p.waitForTimeout(250);
    const s1 = await p.evaluate(() => ({ lista: [...document.querySelectorAll('.ps-card')].map(e => e.getAttribute('data-ps-card')).sort().join(','), sinSec: document.querySelectorAll('.ps-card--sin').length, on: document.querySelector('[data-ps-accion="fil-sin"]').getAttribute('aria-checked'),
      chips: [...document.querySelectorAll('.ps-chips .sbx-chip')].length, badge: (document.querySelector('[data-ps-accion="filtros"] b') || {}).textContent, grupos: [...document.querySelectorAll('[data-ps-accion="fil-grupo"] .ps-fil__n')].map(n => n.textContent).join(',') }));
    chk(T + '★ Apagar la casilla deja SOLO lo que tiene sugerido (T1,T2,R1), sin sección «Sin sugerido»; los conteos por grupo se ajustan', s1.lista === 'R1,T1,T2' && s1.sinSec === 0 && s1.on === 'false' && s1.grupos === '1,2,0,1', JSON.stringify(s1));
    chk(T + 'Con la casilla apagada hay 2 etiquetas activas (grupos + «Solo por pedir») y el botón marca 2 filtros', s1.chips === 2 && s1.badge === '2', JSON.stringify(s1));
    await p.click('[data-ps-accion="filtros-limpiar"]'); await p.waitForTimeout(250);
    const l1 = await p.evaluate(() => ({ n: document.querySelectorAll('.ps-card').length, chips: document.querySelectorAll('.ps-chips .sbx-chip').length, st: [_ps.sinSug, _ps.grupos.length] }));
    chk(T + '«Limpiar» deja todos los grupos y la casilla encendida: vuelven los 7 productos', l1.n === 7 && l1.chips === 0 && l1.st[0] === true && l1.st[1] === 0, JSON.stringify(l1));

    // 5 · Cerrar: «Ver N», ✕ del encabezado, fondo, Escape y Atrás de Android
    for (const how of ['ver', 'x', 'fondo', 'esc', 'atras']) {
      if (await p.evaluate(() => document.getElementById('psFiltrosModal').classList.contains('hidden'))) { await p.click('[data-ps-accion="filtros"]'); await p.waitForTimeout(150); }
      if (how === 'ver') await p.click('.inv-modal__btn--primario[data-ps-accion="filtros-cerrar"]');
      else if (how === 'x') await p.click('.inv-modal__cerrar[data-ps-accion="filtros-cerrar"]');
      else if (how === 'fondo') await p.mouse.click(200, 40);
      else if (how === 'esc') await p.keyboard.press('Escape');
      else await p.evaluate(() => { history.pushState({}, ''); window.dispatchEvent(new PopStateEvent('popstate')); });
      await p.waitForTimeout(250);
      chk(T + 'La hoja se cierra con ' + ({ ver: '«Ver N productos»', x: 'la ✕', fondo: 'un toque en el fondo', esc: 'Escape', atras: 'Atrás de Android' })[how], await p.evaluate(() => document.getElementById('psFiltrosModal').classList.contains('hidden')));
    }

    // 6 · Quitar un filtro con su etiqueta; plegar «Sin sugerido»; cantidad en uno sin sugerido lo marca solo
    await p.evaluate(() => { _ps.grupos = ['RON']; renderTab(); }); await p.waitForTimeout(150);
    await p.click('.ps-chips .sbx-chip'); await p.waitForTimeout(200);
    chk(T + 'Tocar la etiqueta del grupo la quita y vuelven todos', await p.evaluate(() => _ps.grupos.length === 0 && document.querySelectorAll('.ps-card').length === 7));
    await p.click('[data-ps-accion="plegar"]'); await p.waitForTimeout(150);
    chk(T + '«Sin sugerido» se pliega: quedan solo las tarjetas por pedir y el aviso lo dice', await p.evaluate(() => document.querySelectorAll('.ps-card--sin').length === 0 && document.querySelectorAll('.ps-card').length === 4 && document.querySelector('[data-ps-accion="plegar"]').getAttribute('aria-expanded') === 'false'));
    await p.click('[data-ps-accion="plegar"]'); await p.waitForTimeout(150);
    await p.fill('.ps-input[data-ps-pid="T3"]', '2'); await p.press('.ps-input[data-ps-pid="T3"]', 'Tab'); await p.waitForTimeout(200);
    chk(T + '★ Escribir 2 en un producto sin sugerido (DON JULIO 70) lo marca solo y entra al pedido', await p.evaluate(() => { const c = document.querySelector('.ps-check[data-ps-pid="T3"]'); return c && c.getAttribute('aria-checked') === 'true' && _ps.seleccion.T3 === true && _psCantidad({ id: 'T3', sugerido: 0 }) === 2; }));
    await p.click('.ps-micro__sel'); await p.waitForTimeout(150);
    chk(T + '«Quitar todos» actúa sobre lo que tiene sugerido; el de sin sugerido que se marcó a mano se conserva', await p.evaluate(() => ['T1', 'T2', 'R1', 'W1'].every(i => !_ps.seleccion[i]) && _ps.seleccion.T3 === true));

    // 7 · Lo que ya existía sigue igual: buscador por proveedor, orden y exportación con alcance fijo
    await p.evaluate(() => { _ps.seleccion = null; _psInicializarSeleccion(); renderTab(); });
    await p.fill('#sbx-input-pedsug', 'PROV VODKA'); await p.waitForTimeout(450);
    chk(T + 'El proveedor sigue buscable (la tarjeta ya no lo muestra): «PROV VODKA» → VODKA DELTA', await p.evaluate(() => [...document.querySelectorAll('.ps-card')].map(e => e.getAttribute('data-ps-card')).join(',')) === 'V1');
    await p.fill('#sbx-input-pedsug', ''); await p.waitForTimeout(450);
    chk(T + 'Ordenar por: el icono conserva el selector nativo (8 órdenes) y ≥ 44 px', await p.evaluate(() => { const s = document.getElementById('psOrdenSel'); return s.options.length === 8 && s.parentElement.getBoundingClientRect().height >= 44 && s.parentElement.getBoundingClientRect().width >= 44; }));
    chk(T + 'La exportación a Excel mantiene su alcance (solo lo que hay que pedir, sin importar los filtros)', await p.evaluate(() => { _ps.sinSug = true; _ps.grupos = ['RON']; const f = pedidoSugeridoFilas(products, { soloBajo: true }); return f.map(x => x.id).sort().join(',') === 'R1,T1,T2,W1'; }));
    chk(T + 'Pedido: sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

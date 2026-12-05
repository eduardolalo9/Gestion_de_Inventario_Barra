// v5.70 en la app real (Chromium): Productos — TODAS las acciones del catálogo
// (Agregar, Importar, Publicar, Exportar existencias y Eliminar todos) dentro de
// un solo ⋮ en el encabezado. Pedido de Eduardo (5-dic-2026).
//
// Vigila las dos mitades del trato:
//   · el aspecto: ya no hay barra de botones; el ⋮ mide 44 px, su menú cabe en
//     412 px (Honor Magic 7 Lite), 360 px y PC, contraste AA en los dos temas;
//   · que no se perdió NADA: cada opción llama a la misma función de siempre
//     (openProductModal, importarElegirArchivo('catalogo'), publicarCatalogoFirestore,
//     exportarExistenciasExcel, deleteAllProducts con su doble confirmación), los
//     permisos se conservan (administración; Exportar con inventory.export) y
//     los cambios sin publicar se siguen viendo (punto verde en el ⋮).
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
      products = [
        { id: 'ACE', name: 'ACEITUNA SIN HUESO', group: 'ABARROTES', unit: 'KGS', stockMinimo: 3, conversion: 1, precio: 180, stockByArea: { almacen: 1.7, barra1: 0, barra2: 0 } },
        { id: 'DJ7', name: 'DON JULIO 70', group: 'TEQUILA', unit: 'PZA', stockMinimo: 4, conversion: 700, precio: 1480, stockByArea: { almacen: 8, barra1: 0, barra2: 0 } }
      ];
      allUsersAuditoria = {}; _inventarioActivo = null; cart = []; orders = [];
      selectedGroup = 'Todos'; searchTerm = '';
      switchTab('productos');
    });
    await p.waitForTimeout(300);
    return { p, ctx };
  }

  // ── A · En el Honor Magic 7 Lite (≈ 412 px), tema oscuro ───────────────
  let { p, ctx } = await abrir(412, 915, 'dark');
  const a = await p.evaluate(() => {
    const btn = document.getElementById('paMenuBtn'), lista = document.getElementById('paMenuLista');
    const r = btn && btn.getBoundingClientRect();
    return {
      enCab: !!(btn && btn.closest('header.pg-cab')), alto: r && Math.round(r.height), ancho: r && Math.round(r.width),
      barraVieja: document.querySelectorAll('.pa-barra, .pa-btn, .ex-fila, .ex-btn').length,
      sueltos: [...document.querySelectorAll('#tabContent button')].filter(b => /Agregar|Publicar|Importar|Exportar existencias/.test(b.textContent) && !b.closest('.rec-menu__lista')).length,
      cerrada: !!lista && lista.hidden === true, exp: btn && btn.getAttribute('aria-expanded'),
      nombre: btn && btn.getAttribute('aria-label'), haspopup: btn && btn.getAttribute('aria-haspopup'), ctrl: btn && btn.getAttribute('aria-controls'),
      antesDeBuscador: !!(btn && (btn.compareDocumentPosition(document.querySelector('#tabContent input')) & Node.DOCUMENT_POSITION_FOLLOWING)),
      desborde: document.documentElement.scrollWidth > window.innerWidth
    };
  });
  chk('★ Ya no hay barra de botones: Agregar, Importar, Publicar y Exportar no quedan sueltos en la pantalla', a.barraVieja === 0 && a.sueltos === 0, JSON.stringify(a));
  chk('★ Un solo ⋮ en el encabezado de Productos, de 44 × 44 px, arriba del buscador', a.enCab && a.alto >= 44 && a.ancho >= 44 && a.antesDeBuscador, JSON.stringify(a));
  chk('El ⋮ tiene nombre accesible, aria-haspopup="menu" y arranca cerrado', /Acciones del catálogo/.test(a.nombre) && a.haspopup === 'menu' && a.exp === 'false' && a.cerrada && a.ctrl === 'paMenuLista', JSON.stringify(a));
  chk('Sin desplazamiento horizontal a 412 px', a.desborde === false);

  await p.click('#paMenuBtn'); await p.waitForTimeout(150);
  const b = await p.evaluate(() => {
    const l = document.getElementById('paMenuLista'), r = l.getBoundingClientRect();
    const items = [...l.querySelectorAll('[role="menuitem"]')];
    return {
      abierta: !l.hidden, exp: document.getElementById('paMenuBtn').getAttribute('aria-expanded'),
      items: items.map(i => i.textContent.trim()), acc: items.map(i => i.getAttribute('data-pa-accion')),
      altos: items.map(i => Math.round(i.getBoundingClientRect().height)),
      dentro: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight,
      enfocado: document.activeElement && document.activeElement.getAttribute('data-pa-accion'),
      exportId: !!document.querySelector('#paMenuLista #exExistenciasBtn')
    };
  });
  chk('★ El ⋮ abre: Agregar · Importar · Publicar · Exportar existencias · Eliminar todos (en ese orden)',
      b.abierta && b.exp === 'true' && b.acc.join() === 'agregar,importar,publicar,exportar,eliminar' && b.exportId, JSON.stringify(b));
  chk('El foco entra a la primera opción («Agregar producto»)', b.enfocado === 'agregar', b.enfocado);
  chk('★ El menú queda DENTRO de la pantalla a 412 px y sus opciones miden ≥ 44 px', b.dentro && b.altos.every(h => h >= 44), JSON.stringify(b));

  await p.keyboard.press('ArrowDown');
  chk('Flecha abajo pasa a «Importar»', await p.evaluate(() => document.activeElement.getAttribute('data-pa-accion') === 'importar'));
  await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp');
  chk('Flecha arriba desde la primera da la vuelta a «Eliminar»', await p.evaluate(() => document.activeElement.getAttribute('data-pa-accion') === 'eliminar'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  chk('★ Escape cierra el menú y devuelve el foco al ⋮', await p.evaluate(() => document.getElementById('paMenuLista').hidden === true && document.activeElement.id === 'paMenuBtn'));
  await p.click('#paMenuBtn'); await p.waitForTimeout(100);
  await p.mouse.click(200, 700); await p.waitForTimeout(100);
  chk('Un toque fuera del menú lo cierra', await p.evaluate(() => document.getElementById('paMenuLista').hidden === true));

  // ── B · Cada opción llama a la función de siempre ──────────────────────
  await p.evaluate(() => {
    window.__llamadas = [];
    window.openProductModal = () => window.__llamadas.push('agregar');
    window.importarElegirArchivo = (k) => window.__llamadas.push('importar:' + k);
    window.publicarCatalogoFirestore = () => { window.__llamadas.push('publicar'); return Promise.resolve(true); };
    window.exportarExistenciasExcel = () => { window.__llamadas.push('exportar'); return Promise.resolve({ ok: true }); };
    window.deleteAllProducts = () => window.__llamadas.push('eliminar');
  });
  for (const acc of ['agregar', 'importar', 'publicar', 'exportar', 'eliminar']) {
    await p.click('#paMenuBtn'); await p.click('[data-pa-accion="' + acc + '"]'); await p.waitForTimeout(80);
  }
  const ll = await p.evaluate(() => ({ l: window.__llamadas.join(), cerrada: document.getElementById('paMenuLista').hidden }));
  chk('★ Cada opción llama a su función de siempre: openProductModal · importarElegirArchivo(\'catalogo\') · publicarCatalogoFirestore · exportarExistenciasExcel · deleteAllProducts',
      ll.l === 'agregar,importar:catalogo,publicar,exportar,eliminar' && ll.cerrada, JSON.stringify(ll));

  // ── C · Cambios sin publicar: punto en el ⋮ y texto de la opción ───────
  await p.evaluate(() => { window.catalogoTieneCambiosSinPublicar = () => true; renderTab(); }); await p.waitForTimeout(150);
  const pend = await p.evaluate(() => ({ punto: !!document.querySelector('#paMenuBtn .pa-menu__punto'), nombre: document.getElementById('paMenuBtn').getAttribute('aria-label'),
    texto: document.querySelector('[data-pa-accion="publicar"]').textContent.trim() }));
  chk('★ Con cambios sin publicar: punto verde en el ⋮, «hay cambios sin publicar» en su nombre accesible y «Publicar cambios pendientes»',
      pend.punto && /hay cambios sin publicar/.test(pend.nombre) && pend.texto === 'Publicar cambios pendientes', JSON.stringify(pend));
  await p.evaluate(() => { window.catalogoTieneCambiosSinPublicar = () => false; renderTab(); }); await p.waitForTimeout(150);
  chk('Sin cambios: sin punto y la opción dice «Publicar catálogo»', await p.evaluate(() => !document.querySelector('.pa-menu__punto') && document.querySelector('[data-pa-accion="publicar"]').textContent.trim() === 'Publicar catálogo'));

  // ── D · Re-pintar cierra el menú; sin productos, «Eliminar» deshabilitado ──
  await p.click('#paMenuBtn');
  await p.evaluate(() => { switchTab('inicio'); switchTab('productos'); }); await p.waitForTimeout(250);
  chk('Al volver a la pantalla el menú arranca cerrado', await p.evaluate(() => document.getElementById('paMenuLista').hidden === true && document.getElementById('paMenuBtn').getAttribute('aria-expanded') === 'false'));
  await p.evaluate(() => { products = []; renderTab(); }); await p.waitForTimeout(200);
  await p.click('#paMenuBtn'); await p.waitForTimeout(100);
  const vacio = await p.evaluate(() => { window.__llamadas = []; const e = document.querySelector('[data-pa-accion="eliminar"]'); e.click(); return { dis: e.disabled, llamadas: window.__llamadas.length, op: getComputedStyle(e).opacity }; });
  chk('★ Sin productos, «Eliminar todos» está deshabilitado (se ve atenuado) y no hace nada', vacio.dis === true && vacio.llamadas === 0 && Number(vacio.op) < 1, JSON.stringify(vacio));

  // ── E · Permisos ───────────────────────────────────────────────────────
  await p.evaluate(() => { products = [{ id: 'ACE', name: 'ACEITUNA', group: 'G', unit: 'KGS', stockByArea: {} }]; window.isAdmin = () => false; renderTab(); }); await p.waitForTimeout(200);
  const noAdm = await p.evaluate(() => ({ acc: [...document.querySelectorAll('#paMenuLista [data-pa-accion]')].map(i => i.getAttribute('data-pa-accion')) }));
  chk('★ Sin ser administrador pero con inventory.export: el ⋮ solo ofrece «Exportar existencias»', noAdm.acc.join() === 'exportar', JSON.stringify(noAdm));
  await p.evaluate(() => { _authzState.roleId = 'BARTENDER'; _authzState.permissions = new Set(['inventory.read', 'catalog.read', 'inventory.count']); renderTab(); }); await p.waitForTimeout(200);
  chk('★ Sin administración ni inventory.export: no hay ⋮ (no hay nada que ofrecer)', await p.evaluate(() => !document.getElementById('paMenuBtn')));
  await ctx.close();

  // ── F · Contraste AA del menú en los dos temas ─────────────────────────
  for (const tema of ['dark', 'light']) {
    ({ p, ctx } = await abrir(412, 915, tema));
    await p.evaluate(() => { window.catalogoTieneCambiosSinPublicar = () => true; renderTab(); });
    await p.click('#paMenuBtn'); await p.waitForTimeout(350);
    const c = await p.evaluate(() => {
      const lum = (rgb) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(rgb[0]) + .7152 * f(rgb[1]) + .0722 * f(rgb[2]); };
      const num = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const efectivo = (el) => { let base = [255, 255, 255]; const cad = []; for (let e = el; e; e = e.parentElement) cad.push(e);
        for (let i = cad.length - 1; i >= 0; i--) { const c = num(getComputedStyle(cad[i]).backgroundColor); if (c.length < 3) continue; const al = c.length === 4 ? c[3] : 1; if (al > 0) base = [0, 1, 2].map(k => c[k] * al + base[k] * (1 - al)); } return base; };
      const cr = (el) => { const a = lum(num(getComputedStyle(el).color).slice(0, 3)), b = lum(efectivo(el)); return +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(2); };
      document.activeElement.blur();
      return ['agregar', 'importar', 'publicar', 'exportar', 'eliminar'].map(s => [s, cr(document.querySelector('[data-pa-accion="' + s + '"] span'))]);
    });
    chk('★ Tema ' + tema + ': las 5 opciones con contraste ≥ 4.5:1', c.every(x => x[1] >= 4.5), JSON.stringify(c));
    await ctx.close();
  }

  // ── G · Más angosto (360 px) y PC (1440 px): el menú cabe ──────────────
  for (const [w, h] of [[360, 780], [1440, 900]]) {
    ({ p, ctx } = await abrir(w, h, 'dark'));
    await p.click('#paMenuBtn'); await p.waitForTimeout(150);
    const m = await p.evaluate(() => { const r = document.getElementById('paMenuLista').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), b: Math.round(r.bottom), ancho: window.innerWidth, alto: window.innerHeight, desborde: document.documentElement.scrollWidth > window.innerWidth }; });
    chk('El menú queda dentro de la pantalla a ' + w + ' px y sin desplazamiento horizontal', m.l >= 0 && m.r <= m.ancho && m.b <= m.alto && !m.desborde, JSON.stringify(m));
    await ctx.close();
  }

  chk('Sin errores de JavaScript en toda la prueba', errs.length === 0, errs.join(' | '));
  await nav.close();
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + (c.d || ''))));
  const f = C.filter(c => !c.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
  process.exit(f ? 1 : 0);
})();

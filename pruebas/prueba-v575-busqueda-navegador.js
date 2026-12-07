// v5.75 en la app real (Chromium): (1) la barra de búsqueda del conteo por almacén queda FIJA al deslizar y
// (2) la ✕ de TODOS los cuadros de búsqueda borra con UN solo toque. Pedido de Eduardo, 7-dic-2026.
//
// Por qué el doble toque: en el teléfono, tocar un botón con el teclado abierto le quita el foco al campo; el teclado se
// cierra y la pantalla se acomoda entre «presionar» y «soltar», así que el «click» nunca llega y hay que tocar otra vez.
// Aquí se reproduce con toques reales (Input.dispatchTouchEvent, con pausa entre tocar y soltar) y un acomodo de la
// pantalla justo cuando el campo pierde el foco. Con el código anterior esta prueba FALLA (se comprobó); con el nuevo pasa.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const GRUPOS = ['TEQUILA', 'RON', 'WHISKY', 'VODKA', 'GINEBRA', 'MEZCAL', 'CERVEZA', 'VINO', 'LICOR', 'ABARROTES'];
// Los 12 cuadros de búsqueda de la app (todos salen de BusquedaUI.barra). prueba-v575-busqueda.js (local) vigila que no falte ninguno.
const CLAVES = ['catalogo', 'conteo', 'pedidos', 'historia', 'fvs', 'fvsmu', 'pedsug', 'equipo', 'ventas', 'compras', 'recetario', 'reconteo'];

async function abrir(nav, ancho, alto, tactil, tema) {
  const ctx = await nav.newContext({ viewport: { width: ancho, height: alto }, hasTouch: tactil, isMobile: tactil });
  await ctx.addInitScript(t => { try { localStorage.setItem('inventarioApp_theme', t); localStorage.setItem('inventarioApp_temaMarca', 'ultra-pro'); } catch (_) {} }, tema);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => {
    const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister()));
    const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k)));
  });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(900);
  await p.evaluate((G) => {
    document.getElementById('authLoadingScreen').classList.add('auth-hidden');
    document.getElementById('loginScreen').classList.add('auth-hidden');
    document.getElementById('appWrapper').classList.add('auth-visible');
    currentUserUid = 'u'; currentUserRole = 'admin'; _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
    products = [];
    for (let i = 0; i < 120; i++) products.push({ id: 'P' + i, name: G[i % 10] + ' MARCA ' + String(i).padStart(3, '0'), group: G[i % 10], unit: 'PZA', conversion: 1, precio: 100, stockByArea: { almacen: 1 } });
    myAuditoriaConteo = {}; auditoriaConteo = {}; allUsersAuditoria = {}; selectedGroup = 'Todos';
    compras = [{ compraId: 'C1', folio: '1', origen: 'manual', proveedorNombre: 'DISTRIBUIDORA ALTOS', fecha: '2026-12-05', fechaIngreso: '2026-12-05',
      lineas: [{ productoId: 'P1', cantidadDocumento: 6, unidadDocumento: 'PZA', cantidadInventario: 6, costoUnitario: 100, importe: 600, enCatalogo: true }], importe: 600 }];
    window.__ir = (area) => { isAuditoriaMode = true; auditoriaView = 'counting'; auditoriaAreaActiva = area; activeTab = 'inventario'; renderTab(); };
  }, GRUPOS);
  await p.waitForTimeout(200);
  return { p, ctx, errs };
}

// Toque real con pausa; «acomodar» simula el cierre del teclado: al perder el foco el campo, la pantalla se mueve.
async function instalarAcomodo(p, selCampo) {
  await p.evaluate((sel) => {
    window.__focusout = 0; window.__acomodos = 0;
    const el = document.querySelector(sel);
    el.addEventListener('focusout', () => {
      window.__focusout++;
      if (!document.getElementById('__acomodo')) { const d = document.createElement('div'); d.id = '__acomodo'; d.style.height = '260px'; document.body.insertBefore(d, document.body.firstChild); window.__acomodos++; }
    });
  }, selCampo);
}
async function quitarAcomodo(p) { await p.evaluate(() => { const d = document.getElementById('__acomodo'); if (d) d.remove(); }); }
async function centro(p, sel) { return p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); }
async function toque(cdp, pt, o) {
  o = o || {};
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
  await new Promise(r => setTimeout(r, o.pausa === undefined ? 140 : o.pausa));
  if (o.deslizar) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pt.x, y: pt.y + o.deslizar }] });
    await new Promise(r => setTimeout(r, 60));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise(r => setTimeout(r, 350));
}
const estadoCampo = (p, sel) => p.evaluate((s) => { const i = document.querySelector(s); return { val: i.value, foco: document.activeElement === i, focusout: window.__focusout || 0 }; }, sel);

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());

  // ═══ A · Honor Magic 7 Lite (412 px, táctil): conteo por almacén ═══
  let { p, ctx, errs } = await abrir(nav, 412, 915, true, 'dark');
  let cdp = await ctx.newCDPSession(p);
  await p.evaluate(() => __ir('almacen')); await p.waitForTimeout(400);
  const SEL = '#sbx-input-conteo';
  const ini = await p.evaluate(() => { const s = document.querySelector('.sbx[data-sbx="conteo"]'); return { pos: getComputedStyle(s).position, top0: Math.round(s.getBoundingClientRect().top), n: document.querySelectorAll('.inv-card').length }; });
  chk('La barra del conteo es «sticky» y la lista trae los 120 productos', ini.pos === 'sticky' && ini.n >= 100, JSON.stringify(ini));
  await p.evaluate(() => window.scrollTo(0, 1800)); await p.waitForTimeout(250);
  const fija = await p.evaluate(() => {
    const s = document.querySelector('.sbx[data-sbx="conteo"]'), r = s.getBoundingClientRect(), top = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sbx-top'), 10) || 0;
    const medio = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), bg = getComputedStyle(s).backgroundColor;
    return { y: Math.round(scrollY), top: Math.round(r.top), esperado: top, visible: r.bottom > 0 && r.top >= 0, tapa: !!medio && !!medio.closest('.sbx'), bg };
  });
  chk('★ Al deslizar 1,800 px la barra de búsqueda sigue a la vista, pegada justo debajo del encabezado', fija.y > 1500 && fija.visible && Math.abs(fija.top - fija.esperado) <= 2, JSON.stringify(fija));
  chk('★ Es opaca y queda por encima de las tarjetas (no se ven pasar por debajo del texto)', fija.tapa && !/rgba\(0, 0, 0, 0\)|transparent/.test(fija.bg), JSON.stringify(fija));
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(150);

  // Escribir en la barra (teclado) y tocar la ✕ UNA vez, con el acomodo de pantalla al perder el foco
  await p.tap(SEL); await p.keyboard.type('tequila'); await p.waitForTimeout(500);
  const escrito = await p.evaluate(() => { const b = document.querySelector('.sbx[data-sbx="conteo"] .sbx__limpiar').getBoundingClientRect(); return { n: document.querySelectorAll('.inv-card').length, w: Math.round(b.width), h: Math.round(b.height), cls: document.querySelector('.sbx[data-sbx="conteo"]').className }; });
  chk('Con texto, la lista se filtra (TEQUILA) y la ✕ mide ≥ 44 × 44 px', escrito.n === 12 && escrito.w >= 44 && escrito.h >= 44 && /sbx--texto/.test(escrito.cls), JSON.stringify(escrito));
  await instalarAcomodo(p, SEL);
  await toque(cdp, await centro(p, '.sbx[data-sbx="conteo"] .sbx__limpiar'));
  const uno = await estadoCampo(p, SEL);
  const nTrasUno = await p.evaluate(() => document.querySelectorAll('.inv-card').length);
  chk('★ UN solo toque en la ✕ borra el texto (con el acomodo de pantalla del teclado simulado)', uno.val === '', JSON.stringify(uno));
  chk('★ …y la lista vuelve completa (120 productos)', nTrasUno >= 100, nTrasUno);
  chk('★ …sin que el campo pierda el foco (el teclado no se cierra ni la pantalla se mueve)', uno.foco && uno.focusout === 0, JSON.stringify(uno));
  await quitarAcomodo(p);

  // Un deslizamiento que empieza sobre la ✕ NO la acciona (era un scroll)
  await p.fill(SEL, ''); await p.keyboard.type('ron'); await p.waitForTimeout(400);
  await toque(cdp, await centro(p, '.sbx[data-sbx="conteo"] .sbx__limpiar'), { deslizar: 60 });
  chk('Un deslizamiento que empieza en la ✕ no borra (era un scroll, no un toque)', (await estadoCampo(p, SEL)).val === 'ron');
  await toque(cdp, await centro(p, '.sbx[data-sbx="conteo"] .sbx__limpiar'));
  chk('…y un toque después sí lo borra', (await estadoCampo(p, SEL)).val === '');
  // Sin texto la ✕ no existe para el dedo: tocar donde estaba no rompe nada
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.mouse.click(1, 1);
  chk('Sin errores de JavaScript (conteo, 412 px)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // ═══ B · PC (1440 px, ratón): conteo ═══
  ({ p, ctx, errs } = await abrir(nav, 1440, 900, false, 'light'));
  await p.evaluate(() => __ir('almacen')); await p.waitForTimeout(400);
  await p.evaluate(() => window.scrollTo(0, 1800)); await p.waitForTimeout(250);
  const pc = await p.evaluate(() => { const s = document.querySelector('.sbx[data-sbx="conteo"]'), r = s.getBoundingClientRect(); return { pos: getComputedStyle(s).position, top: Math.round(r.top), visible: r.top >= 0 && r.bottom > 0 }; });
  chk('★ En PC la barra del conteo también queda fija al deslizar', pc.pos === 'sticky' && pc.visible && pc.top < 120, JSON.stringify(pc));
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(150);
  await p.click(SEL); await p.keyboard.type('ron'); await p.waitForTimeout(450);
  await instalarAcomodo(p, SEL);
  await p.click('.sbx[data-sbx="conteo"] .sbx__limpiar'); await p.waitForTimeout(300);
  const pcc = await estadoCampo(p, SEL);
  chk('★ En PC un solo clic en la ✕ borra y el campo conserva el foco', pcc.val === '' && pcc.foco && pcc.focusout === 0, JSON.stringify(pcc));
  await p.keyboard.type('vino'); await p.waitForTimeout(300);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  chk('Esc sigue borrando (teclado)', (await estadoCampo(p, SEL)).val === '');
  await p.keyboard.type('vino'); await p.waitForTimeout(300);
  await p.focus('.sbx[data-sbx="conteo"] .sbx__limpiar'); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
  chk('Enter sobre la ✕ enfocada con el teclado también borra (accesibilidad)', (await estadoCampo(p, SEL)).val === '');
  chk('Sin errores de JavaScript (PC)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // ═══ C · Los 12 cuadros de búsqueda: UN toque en la ✕ borra en cada uno (teléfono) ═══
  ({ p, ctx, errs } = await abrir(nav, 412, 915, true, 'light'));
  cdp = await ctx.newCDPSession(p);
  // La pantalla inicial puede traer su propia barra (mismo id que la de prueba): se vacía para que haya UNA sola.
  await p.evaluate(() => { document.getElementById('tabContent').innerHTML = ''; });
  for (const k of CLAVES) {
    await p.evaluate((key) => {
      const v = document.getElementById('__prueba'); if (v) v.remove();
      const d = document.createElement('div'); d.id = '__prueba'; d.style.cssText = 'position:fixed;top:120px;left:0;right:0;z-index:5000;background:var(--bg);padding:8px 12px';
      d.innerHTML = BusquedaUI.barra(key, { placeholder: 'Buscar…', etiqueta: 'Buscar en ' + key });
      document.body.appendChild(d);
    }, k);
    const sel = '#__prueba .sbx__input';
    await p.tap(sel); await p.keyboard.type('abc'); await p.waitForTimeout(450);
    const antes = await p.evaluate(() => ({ cls: document.querySelector('#__prueba .sbx').className, h: Math.round(document.querySelector('#__prueba .sbx__limpiar').getBoundingClientRect().height) }));
    await instalarAcomodo(p, sel);
    await toque(cdp, await centro(p, '#__prueba .sbx__limpiar'));
    const e = await estadoCampo(p, sel);
    const est = await p.evaluate((key) => ({ borrador: BusquedaUI._estado(key).borrador, consulta: BusquedaUI.consulta(key) }), k);
    chk('«' + k + '»: un toque en la ✕ borra el campo y la búsqueda, y el campo conserva el foco', /sbx--texto/.test(antes.cls) && antes.h >= 44 && e.val === '' && e.foco && e.focusout === 0 && est.borrador === '' && !est.consulta, JSON.stringify([antes, e, est]));
    await quitarAcomodo(p);
  }
  await p.evaluate(() => { const v = document.getElementById('__prueba'); if (v) v.remove(); });

  // ═══ D · Pantallas reales: Compras y Productos ═══
  for (const [pestana, clave] of [['compras', 'compras'], ['productos', 'catalogo']]) {
    await p.evaluate((t) => { isAuditoriaMode = false; switchTab(t); }, pestana); await p.waitForTimeout(500);
    const sel = '.sbx[data-sbx="' + clave + '"] .sbx__input';
    const hay = await p.evaluate((s) => !!document.querySelector(s), sel);
    if (!hay) { chk('Pantalla «' + pestana + '»: hay cuadro de búsqueda', false, 'no se encontró ' + sel); continue; }
    await p.tap(sel); await p.keyboard.type('zzz'); await p.waitForTimeout(500);
    await instalarAcomodo(p, sel);
    await toque(cdp, await centro(p, '.sbx[data-sbx="' + clave + '"] .sbx__limpiar'));
    const e = await estadoCampo(p, sel);
    chk('Pantalla real «' + pestana + '»: un toque en la ✕ borra y conserva el foco', e.val === '' && e.foco && e.focusout === 0, JSON.stringify(e));
    await quitarAcomodo(p);
  }
  chk('Sin errores de JavaScript (barrido de cuadros de búsqueda)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  await nav.close();
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
  const f = C.filter(c => !c.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
  process.exit(f ? 1 : 0);
})();

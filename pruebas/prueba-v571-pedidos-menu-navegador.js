// v5.71 en la app real (Chromium): rediseño de Pedidos (opción A autorizada por Eduardo, 6-dic-2026).
//
// Vigila las dos mitades del trato:
//   · el aspecto: ⋮ en el encabezado (44 px), acceso compacto a «Pedidos generados», base de la existencia
//     como selector de dos mitades, UNA franja de filtros (Bajo stock · Grupos · Ordenar) y la lista más arriba;
//     sin desborde a 412 px (Honor Magic 7 Lite), 360 px ni en PC; los dos temas;
//   · que no se perdió NADA: «Exportar Excel» conserva el id #psExportBtn y llama a exportarPedidoSugeridoExcel
//     (solo con inventory.export); «Pedidos generados» abre el historial; la base sistema/conteo sigue cambiando;
//     en Historial → Pedidos, «Eliminar todos los pedidos» es una opción de peligro del ⋮ (solo administrador)
//     que llama a deleteAllOrders; la tarjeta muestra UNA fecha y la cantidad total sin signo de pesos
//     (order.total es la suma de cantidades, no un importe).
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
      const P = (id, n, g, u, st, min, pr, prov) => ({ id, name: n, group: g, unit: u, stockMinimo: min, conversion: 1, precio: pr, proveedor: prov, stockByArea: { almacen: st, barra1: 0, barra2: 0 } });
      products = [P('DJ7', 'TEQUILA DON JULIO 70 700 ML', 'TEQUILA', 'PZA', 1, 6, 1480, 'DISTRIBUIDORA ALTOS'),
                  P('LIM', 'LIMÓN KG', 'FRUTAS', 'KGS', 2, 10, 38, 'CENTRAL DE ABASTOS'),
                  P('VIC', 'CERVEZA VICTORIA 355 ML', 'CERVEZA', 'PZA', 20, 96, 19.5, 'GRUPO MODELO')];
      orders = [{ id: 'PED-007-ab12', supplier: 'DISTRIBUIDORA ALTOS', date: '13/11/2026, 10:42:11', total: 7.5,
                  products: [{ name: 'DON JULIO 70', unit: 'PZA', quantity: 5 }, { name: 'LIMÓN', unit: 'KGS', quantity: 2.5 }] }];
      allUsersAuditoria = {}; _inventarioActivo = null; cart = [];
      switchTab('pedidos');
    });
    await p.waitForTimeout(300);
    return { p, ctx };
  }

  // ── A · Honor Magic 7 Lite (412 px), oscuro ────────────────────────────
  let { p, ctx } = await abrir(412, 915, 'dark');
  const a = await p.evaluate(() => {
    const btn = document.getElementById('psMenuBtn'), lista = document.getElementById('psMenuLista');
    const r = btn && btn.getBoundingClientRect();
    const fuente = [...document.querySelectorAll('.ps-fuente [data-ps-accion="fuente"]')].map(b => { const q = b.getBoundingClientRect(); return { t: b.textContent.trim(), h: Math.round(q.height), p: b.getAttribute('aria-pressed'), n: b.getAttribute('aria-label') }; });
    const filtros = [...document.querySelector('.ps-bus').children].filter(e => !e.classList.contains('sbx-sr') && e.getBoundingClientRect().height > 0).map(e => Math.round(e.getBoundingClientRect().top));
    const acceso = document.getElementById('psHistorialBtn').getBoundingClientRect();
    const tarjeta = document.querySelector('[data-ps-card]');
    return {
      enCab: !!(btn && btn.closest('header.pg-cab')), alto: r && Math.round(r.height), ancho: r && Math.round(r.width),
      cerrada: !!lista && lista.hidden === true, exp: btn && btn.getAttribute('aria-expanded'), haspopup: btn && btn.getAttribute('aria-haspopup'),
      exportDentro: !!document.querySelector('#psMenuLista #psExportBtn'), exportSuelto: document.querySelectorAll('#psExportBtn').length,
      fuente, filtros, accesoAlto: Math.round(acceso.height),
      etqOrdenar: document.querySelectorAll('.ps-ordenar__etq').length, ordenAria: document.getElementById('psOrdenSel').getAttribute('aria-label'),
      tarjetaTop: tarjeta ? Math.round(tarjeta.getBoundingClientRect().top + window.scrollY) : null,
      desborde: document.documentElement.scrollWidth > window.innerWidth
    };
  });
  chk('★ El ⋮ está en el encabezado de Pedidos y mide ≥ 44 px (aria-haspopup=menu, cerrado al pintar)', a.enCab && a.alto >= 44 && a.ancho >= 44 && a.cerrada && a.exp === 'false' && a.haspopup === 'menu', JSON.stringify(a));
  chk('★ «Exportar Excel» es opción del ⋮ y conserva el id #psExportBtn (ya no hay botón suelto)', a.exportDentro && a.exportSuelto === 1);
  chk('Acceso «Pedidos generados» compacto (44–48 px)', a.accesoAlto >= 44 && a.accesoAlto <= 48, a.accesoAlto);
  chk('★ Base de la existencia: dos mitades «Sistema | Conteo» de ≥ 44 px, con aria-pressed y nombre completo', a.fuente.length === 2 && a.fuente[0].t === 'Sistema' && a.fuente[1].t === 'Conteo' && a.fuente.every(f => f.h >= 44) && a.fuente[0].p === 'true' && a.fuente[1].p === 'false' && /Existencia del sistema/.test(a.fuente[0].n) && /Conteo de todas las áreas/.test(a.fuente[1].n), JSON.stringify(a.fuente));
  chk('★ UNA sola franja (v5.90): búsqueda, Ordenar y Filtros en la misma línea', a.filtros.length === 3 && a.filtros.every(t => Math.abs(t - a.filtros[0]) <= 2), JSON.stringify(a.filtros));
  chk('Ordenar compacto: sin el texto «Ordenar por» visible, pero el selector conserva su nombre accesible', a.etqOrdenar === 0 && a.ordenAria === 'Ordenar por');
  chk('★ La lista empieza más arriba (primera tarjeta antes de 420 px; antes ≈ 515 px)', a.tarjetaTop !== null && a.tarjetaTop < 420, a.tarjetaTop);
  chk('Sin desborde horizontal a 412 px', !a.desborde);

  // Menú: abrir, opciones, teclado y funciones de siempre
  await p.evaluate(() => {
    window.__llamadas = [];
    window.exportarPedidoSugeridoExcel = () => { window.__llamadas.push('exportar'); return Promise.resolve({ ok: true }); };
    window.deleteAllOrders = () => window.__llamadas.push('eliminar-todos');
  });
  await p.click('#psMenuBtn'); await p.waitForTimeout(100);
  const m = await p.evaluate(() => {
    const l = document.getElementById('psMenuLista'), q = l.getBoundingClientRect();
    return { abierta: !l.hidden, exp: document.getElementById('psMenuBtn').getAttribute('aria-expanded'),
      items: [...l.querySelectorAll('[role="menuitem"]')].map(i => ({ t: i.textContent.trim(), h: Math.round(i.getBoundingClientRect().height) })),
      foco: document.activeElement && document.activeElement.getAttribute('data-psm-accion'),
      dentro: q.left >= 0 && q.right <= window.innerWidth };
  });
  chk('★ El ⋮ ofrece «Pedidos generados (1)» y «Exportar Excel», ≥ 44 px, dentro de la pantalla; el foco va a la primera', m.abierta && m.exp === 'true' && m.items.length === 2 && m.items[0].t === 'Pedidos generados (1)' && m.items[1].t === 'Exportar Excel' && m.items.every(i => i.h >= 44) && m.foco === 'historial' && m.dentro, JSON.stringify(m));
  await p.keyboard.press('ArrowDown');
  const foco2 = await p.evaluate(() => document.activeElement.id);
  await p.keyboard.press('Escape'); await p.waitForTimeout(50);
  const esc = await p.evaluate(() => ({ cerrada: document.getElementById('psMenuLista').hidden, foco: document.activeElement.id }));
  chk('Teclado: ↓ pasa a «Exportar Excel»; Esc cierra y regresa el foco al ⋮', foco2 === 'psExportBtn' && esc.cerrada && esc.foco === 'psMenuBtn', JSON.stringify({ foco2, esc }));
  await p.click('#psMenuBtn'); await p.click('#psExportBtn'); await p.waitForTimeout(100);
  chk('★ «Exportar Excel» llama a exportarPedidoSugeridoExcel (la misma función) y cierra el menú', await p.evaluate(() => window.__llamadas.join() === 'exportar' && document.getElementById('psMenuLista').hidden));
  await p.click('#psMenuBtn'); await p.click('body', { position: { x: 200, y: 600 } }); await p.waitForTimeout(50);
  chk('Tocar fuera del menú lo cierra', await p.evaluate(() => document.getElementById('psMenuLista').hidden));

  // Base sistema ↔ conteo sigue funcionando
  await p.click('[data-ps-fuente="conteo"]'); await p.waitForTimeout(200);
  const fz = await p.evaluate(() => ({ p: document.querySelector('[data-ps-fuente="conteo"]').getAttribute('aria-pressed'), nota: document.getElementById('psFuenteNota').textContent }));
  chk('★ Tocar «Conteo» cambia la base (aria-pressed y nota del conteo físico)', fz.p === 'true' && /conteo físico/i.test(fz.nota), JSON.stringify(fz));
  await p.click('[data-ps-fuente="sistema"]'); await p.waitForTimeout(200);

  // Permisos: sin inventory.export no aparece Exportar (el ⋮ conserva «Pedidos generados»)
  await p.evaluate(() => { _authzState.roleId = 'BARTENDER'; _authzState.permissions = new Set(['inventory.read', 'catalog.read', 'inventory.count']); window.isAdmin = () => false; renderTab(); }); await p.waitForTimeout(200);
  chk('★ Sin inventory.export: el ⋮ no ofrece «Exportar Excel»', await p.evaluate(() => !document.getElementById('psExportBtn') && !!document.querySelector('#psMenuLista [data-psm-accion="historial"]')));

  // «Pedidos generados» desde el ⋮ → Historial → Pedidos; sin administración no hay ⋮ en el historial
  await p.click('#psMenuBtn'); await p.click('[data-psm-accion="historial"]'); await p.waitForTimeout(300);
  const h0 = await p.evaluate(() => ({ tab: activeTab, pedidos: !!document.querySelector('.ped-c'), menu: !!document.getElementById('hpMenuBtn') }));
  chk('★ «Pedidos generados (n)» abre Historial → Pedidos (abrirHistorialPedidos)', h0.tab === 'historia' && h0.pedidos, JSON.stringify(h0));
  chk('★ Sin administración: el historial no ofrece «Eliminar todos los pedidos»', !h0.menu && await p.evaluate(() => ![...document.querySelectorAll('#tabContent button')].some(b => /Eliminar todos/.test(b.textContent))));

  // Administración
  await p.evaluate(() => { _authzState.roleId = 'ADMIN'; _authzState.permissions = new Set(['*']); delete window.isAdmin; }).catch(() => {});
  await p.evaluate(() => { if (typeof window.isAdmin !== 'function' || !window.isAdmin()) window.isAdmin = () => true; renderTab(); }); await p.waitForTimeout(200);
  const h1 = await p.evaluate(() => {
    const b = document.getElementById('hpMenuBtn'); const c = document.querySelector('.ped-c__cab');
    return { enCab: !!(b && b.closest('header.pg-cab')), alto: b && Math.round(b.getBoundingClientRect().height),
      sueltos: [...document.querySelectorAll('#tabContent button')].filter(x => /Eliminar todos/.test(x.textContent) && !x.closest('.rec-menu__lista')).length,
      cab: c.innerText.replace(/\s+/g, ' ').trim() };
  });
  chk('★ Administrador: «Eliminar todos los pedidos» ya no es botón suelto; vive en el ⋮ del encabezado (≥ 44 px)', h1.enCab && h1.alto >= 44 && h1.sueltos === 0, JSON.stringify(h1));
  chk('★ Tarjeta: UNA fecha con hora (sin segundos) y la cantidad total sin signo de pesos', /13\/11\/2026 10:42 · 2 productos/.test(h1.cab) && /7\.5 cant\. total/i.test(h1.cab) && !/\$/.test(h1.cab) && !/10:42:11/.test(h1.cab), h1.cab);
  await p.click('#hpMenuBtn'); await p.waitForTimeout(80);
  const it = await p.evaluate(() => { const i = document.querySelector('#hpMenuLista [data-psm-accion="eliminar-todos"]'); return { t: i.textContent.trim(), peligro: i.classList.contains('rec-menu__item--peligro'), h: Math.round(i.getBoundingClientRect().height) }; });
  await p.evaluate(() => { window.__llamadas = []; });
  await p.click('[data-psm-accion="eliminar-todos"]'); await p.waitForTimeout(80);
  chk('★ La opción de peligro llama a deleteAllOrders (la misma función, con su confirmación)', it.t === 'Eliminar todos los pedidos' && it.peligro && it.h >= 44 && await p.evaluate(() => window.__llamadas.join() === 'eliminar-todos'), JSON.stringify(it));
  await p.click('[data-ped-accion="abrir"]'); await p.waitForTimeout(150);
  const det = await p.evaluate(() => ({ pie: (document.querySelector('.ped-card__pie') || {}).innerText, fecha: !!document.querySelector('.ped-c--abierto .ped-c__fecha') }));
  chk('Detalle: «Cantidad total» sin repetir la fecha (solo se muestra «Entrega» si existe)', /Cantidad total: 7\.5$/.test(det.pie) && !det.fecha, JSON.stringify(det));
  // WhatsApp (opción b): importe estimado con el precio vigente, en lugar de la suma de cantidades
  const wa = await p.evaluate(() => {
    let url = ''; const abrirOrig = window.open; window.open = (u) => { url = u; return null; };
    orders.push({ id: 'PED-008-cd34', supplier: 'X', date: '14/11/2026, 09:00:00', total: 7.5,
                  products: [{ id: 'DJ7', name: 'DON JULIO', unit: 'PZA', quantity: 5 }, { id: 'LIM', name: 'LIMÓN', unit: 'KGS', quantity: 2.5 }, { id: 'NOEXISTE', name: 'OTRO', unit: 'PZA', quantity: 1 }] });
    shareOrderWhatsApp('PED-008-cd34');
    const sinPrecio = (() => { let u2 = ''; window.open = (u) => { u2 = u; return null; };
      orders.push({ id: 'PED-009', supplier: 'Y', date: 'x', total: 1, products: [{ id: 'NOEXISTE', name: 'OTRO', unit: 'PZA', quantity: 1 }] });
      shareOrderWhatsApp('PED-009'); return decodeURIComponent(u2.split('text=')[1] || ''); })();
    window.open = abrirOrig; orders = orders.filter(o => !/PED-00[89]/.test(o.id));
    return { msg: decodeURIComponent(url.split('text=')[1] || ''), sinPrecio, est: pedidoImporteEstimado({ products: [{ id: 'DJ7', quantity: 5 }, { id: 'LIM', quantity: 2.5 }] }) };
  });
  chk('★ WhatsApp: «Importe estimado: $7,495.00» (5 × 1,480 + 2.5 × 38) y aviso de 1 producto sin precio; ya no dice «Total Productos»',
      /Importe estimado:\* \$7,495\.00/.test(wa.msg) && /1 producto sin precio, no incluido\)/.test(wa.msg) && !/Total Productos/.test(wa.msg) && /Cantidad: 2\.5 KGS/.test(wa.msg), wa.msg);
  chk('WhatsApp: si ningún producto tiene precio, no se inventa un importe (la línea se omite)', !/Importe/.test(wa.sinPrecio) && /PEDIDO BARRA PED-009/.test(wa.sinPrecio), wa.sinPrecio);
  chk('pedidoImporteEstimado es pura y redondea a centavos', wa.est.importe === 7495 && wa.est.conPrecio === 2 && wa.est.sinPrecio === 0, JSON.stringify(wa.est));
  await p.evaluate(() => { orders = []; renderTab(); }); await p.waitForTimeout(100);
  chk('Sin pedidos: la opción del ⋮ queda deshabilitada', await p.evaluate(() => { const i = document.querySelector('[data-psm-accion="eliminar-todos"]'); return !i || i.disabled; }));
  await ctx.close();

  // ── B · 360 px y PC, en los dos temas ───────────────────────────────────
  for (const [w, h, tema] of [[360, 780, 'light'], [360, 780, 'dark'], [1440, 900, 'light'], [1440, 900, 'dark']]) {
    ({ p, ctx } = await abrir(w, h, tema));
    await p.click('#psMenuBtn'); await p.waitForTimeout(80);
    const r = await p.evaluate(() => {
      const q = document.getElementById('psMenuLista').getBoundingClientRect();
      const filtros = [...document.querySelector('.ps-bus').children].filter(e => !e.classList.contains('sbx-sr') && e.getBoundingClientRect().height > 0).map(e => Math.round(e.getBoundingClientRect().top));
      return { dentro: q.left >= 0 && q.right <= window.innerWidth, desborde: document.documentElement.scrollWidth > window.innerWidth, una: filtros.every(t => Math.abs(t - filtros[0]) <= 2) };
    });
    chk(`${w} px · ${tema}: menú dentro de la pantalla, filtros en una línea, sin desborde`, r.dentro && !r.desborde && r.una, JSON.stringify(r));
    await ctx.close();
  }

  chk('Sin errores de JavaScript en toda la prueba', errs.length === 0, errs.join(' | '));
  await nav.close();
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + (c.d || ''))));
  const f = C.filter(c => !c.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
  process.exit(f ? 1 : 0);
})();

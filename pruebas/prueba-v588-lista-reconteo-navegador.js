// v5.88 — Lista de reconteo: ADMINISTRACIÓN ve el total de todo el equipo por almacén, en vivo; el equipo
// ve solo su propio conteo (conteo ciego). Filtros (grupo, por verificar, verificados), cambios de producto
// y botón «Agregar grupo». Chromium real. Firestore se simula: modo nube y escritor son stubs.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

const MONTAJE = (rol) => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'u1'; currentUserRole = rol === 'admin' ? 'admin' : 'user';
  _authzState.loaded = true; _authzState.overrides = {};
  _authzState.permissions = new Set(rol === 'admin' ? ['*'] : ['inventory.count']);
  products = [
    { id: 'A', name: 'TEQUILA ALFA', group: 'TEQUILA', unit: 'Botellas', precio: 100, stockMinimo: 1, stockByArea: { almacen: 10 } },
    { id: 'B', name: 'RON BETA', group: 'RON', unit: 'Botellas', precio: 50, stockMinimo: 1, stockByArea: { almacen: 4 } },
    { id: 'DJ7', name: 'DON JULIO 70', group: 'TEQUILA', unit: 'PZA', precio: 1480, capacidadMl: 700, pesoBotellaLlenaOz: 53.65, conteoOzHabilitado: true, stockMinimo: 1, stockByArea: { almacen: 6 } },
    { id: 'C', name: 'VODKA GAMMA', group: 'VODKA', unit: 'Botellas', precio: 20, stockMinimo: 1, stockByArea: { almacen: 5 } }
  ];
  // Firestore simulado: modo nube + escritor que registra lo que se publicaría.
  window.__up = [];
  window._fvsMuestreoEnNube = function() { return true; };
  window._fvsMuestreoRef = function() { return { update: function() { window.__up.push(Array.prototype.slice.call(arguments)); return Promise.resolve(); } }; };
  window.firebase = { firestore: {
    FieldValue: { arrayUnion: function() { return { arrayUnion: Array.prototype.slice.call(arguments) }; }, delete: function() { return { borrar: true }; } },
    FieldPath: function() { this.segmentos = Array.prototype.slice.call(arguments); } } };
  auditoriaConteo = {
    A: { almacen: { enteras: 6, abiertas: [], _usuarios: 2 } },
    B: { barra1: { enteras: 2, abiertas: [], _usuarios: 1 } },
    DJ7: { almacen: { enteras: 1, abiertas: [40], _usuarios: 1 } }
  };
  myAuditoriaConteo = { A: { almacen: { enteras: 2, abiertas: [] } }, B: { barra1: { enteras: 2, abiertas: [] } } };
  _auditoriaSessionId = 'INV1001'; _inventarioActivoId = 'INV1001';
  _inventarioActivo = { estado: 'SINCRONIZADO', numero: 1001, fechaCreacion: Date.now(), muestreo: {
    ids: ['A', 'B', 'DJ7'], revisados: { A: 1 }, corregidos: {}
  } };
  allUsersAuditoria = {}; activeTab = 'inventario'; auditoriaView = 'muestreo_conteo';
  renderTab();
};

async function abrir(nav, vp, rol) {
  const ctx = await nav.newContext({ viewport: vp, hasTouch: vp.width < 600 });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  p.on('dialog', d => d.dismiss());
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
  await p.waitForTimeout(600);
  await p.evaluate(MONTAJE, rol); await p.waitForTimeout(250);
  return { ctx, p, errs };
}
const tarjetas = (p) => p.evaluate(() => Array.from(document.querySelectorAll('#tabContent .fvs-mu__item .fvs-mu__nom')).map(e => e.textContent.trim()));
const textoLista = (p) => p.evaluate(() => (document.querySelector('#tabContent') || document.body).innerText);

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());

  // ═══ 1 · Equipo (no administra) ══════════════════════════════════════════
  let { ctx, p, errs } = await abrir(nav, { width: 412, height: 915 }, 'equipo');
  let txt = await textoLista(p);
  let nombres = await tarjetas(p);
  chk('Equipo: la Lista de reconteo muestra los 3 productos de la lista', nombres.length === 3 && nombres.includes('TEQUILA ALFA') && nombres.includes('DON JULIO 70') && nombres.includes('RON BETA'), JSON.stringify(nombres));
  chk('★ Equipo: NO ve el total de todos (ni «contados» ni valor en pesos ni «personas»)', !/contado|persona|en vivo/i.test(txt) && !/\$[\d,.]+/.test(txt), txt.slice(0, 300));
  chk('★ Equipo: ve solo su conteo (A·almacen = 2, no el 6 del equipo) y marca lo no contado', /tu conteo/.test(txt) && /sin contar/.test(txt) && !/\b6\b/.test(txt.replace(/\d+ de \d+/, '')), txt.slice(0, 400));
  chk('★ Equipo: no ve el Sistema ni diferencias (conteo sin comparar)', !/Sistema|Diferencia|faltante|sobrante/i.test(txt), txt.match(/Sistema|Diferencia|faltante|sobrante/gi) + '');
  // filtros
  await p.click('[data-mc-rev="pendientes"]'); await p.waitForTimeout(150);
  nombres = await tarjetas(p);
  chk('Filtro «Por verificar»: solo los no verificados (A está verificado y sale)', nombres.length === 2 && !nombres.includes('TEQUILA ALFA'), JSON.stringify(nombres));
  await p.click('[data-mc-rev="revisados"]'); await p.waitForTimeout(150);
  nombres = await tarjetas(p);
  chk('Filtro «Verificados»: solo TEQUILA ALFA', nombres.length === 1 && nombres[0] === 'TEQUILA ALFA', JSON.stringify(nombres));
  await p.click('[data-mc-rev="todos"]'); await p.waitForTimeout(150);
  await p.selectOption('select[data-mc-grupo]', 'TEQUILA'); await p.waitForTimeout(150);
  nombres = await tarjetas(p);
  chk('Filtro por grupo TEQUILA: TEQUILA ALFA y DON JULIO 70, sin RON', nombres.length === 2 && !nombres.includes('RON BETA'), JSON.stringify(nombres));
  await p.selectOption('select[data-mc-grupo]', ''); await p.waitForTimeout(150);
  await p.evaluate(() => { products.find(x => x.id === 'A').name = 'TEQUILA ALFA RESERVA'; renderTab(); });
  await p.waitForTimeout(150);
  nombres = await tarjetas(p);
  chk('★ Al modificar un producto se actualiza al instante (nombre nuevo en la lista)', nombres.includes('TEQUILA ALFA RESERVA') && !nombres.includes('TEQUILA ALFA'), JSON.stringify(nombres));
  // tocar un almacén sigue llevando a contar de nuevo
  const tocable = await p.evaluate(() => !!document.querySelector('[data-mc-accion="contar"][data-mc-pid="B"]'));
  chk('Tocar un almacén sigue abriendo el conteo propio', tocable, '');
  await p.screenshot({ path: process.env.EVID + '/lista-equipo-412.png' }).catch(() => {});
  chk('Sin errores de página (equipo)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // ═══ 2 · Administración ═════════════════════════════════════════════════
  ({ ctx, p, errs } = await abrir(nav, { width: 1440, height: 900 }, 'admin'));
  txt = await textoLista(p);
  chk('★ Admin: ve el total de TODOS por almacén (productos contados + valor en pesos) y «en vivo»', /2 contados/.test(txt) && /\$[\d,.]+/.test(txt) && /en vivo/.test(txt), txt.slice(0, 300));
  chk('★ Admin: cada celda trae el total de todos y cuántas personas contaron (A·almacen = 6 por 2 personas)', /2 personas/.test(txt) && /1 persona/.test(txt) && /tú: 2/.test(txt), txt.match(/\d persona[s]?/g) + '');
  const antes = await p.evaluate(() => document.querySelector('[data-mc-pid="A"][data-mc-area="almacen"]').innerText);
  // llega un conteo de otro usuario: el consolidado cambia y la lista se redibuja (lo hace subscribeAllUsersAuditoria)
  await p.evaluate(() => { auditoriaConteo.A.almacen = { enteras: 9, abiertas: [], _usuarios: 3 }; auditoriaConteo.C = { almacen: { enteras: 4, abiertas: [], _usuarios: 1 } }; renderTab(); });
  await p.waitForTimeout(150);
  const despues = await p.evaluate(() => document.querySelector('[data-mc-pid="A"][data-mc-area="almacen"]').innerText);
  chk('★ Admin: al cambiar el conteo de cualquier usuario, la cantidad total se actualiza (6 → 9, 3 personas)', /6/.test(antes) && /9/.test(despues) && /3 personas/.test(despues), antes.replace(/\n/g, ' ') + ' → ' + despues.replace(/\n/g, ' '));
  await p.selectOption('select[data-mc-grupo]', 'TEQUILA'); await p.waitForTimeout(150);
  chk('Admin: filtro de grupo y «Por verificar» también funcionan (TEQUILA: 2 productos, 1 por verificar)',
      (await tarjetas(p)).length === 2 && await p.evaluate(() => { document.querySelector('[data-mc-rev="pendientes"]').click(); return true; }) && (await (async () => { await p.waitForTimeout(150); return (await tarjetas(p)).length === 1; })()), '');
  await p.click('[data-mc-rev="todos"]'); await p.selectOption('select[data-mc-grupo]', ''); await p.waitForTimeout(100);
  const cpub = await p.evaluate(() => window.__up.length);
  chk('★ Admin: ver el total no escribe nada en Firestore (solo lectura en vivo)', cpub === 0, String(cpub));
  await p.screenshot({ path: process.env.EVID + '/lista-admin-total-1440.png' }).catch(() => {});
  // grupo entero a la lista desde Comparativo
  await p.evaluate(() => { _fvsVista.grupos = ['VODKA']; auditoriaView = 'fisico_vs_sistema'; _fvsVista.tab = 'comparativo'; renderTab(); });
  await p.waitForTimeout(200);
  const hayBoton = await p.evaluate(() => !!document.querySelector('[data-psm-accion="fvs-grupos-muestreo"]'));   // v5.93: pasó al ⋮
  chk('★ Admin: con un grupo elegido aparece «Agregar grupo a reconteo» en el ⋮', hayBoton, '');
  await p.click('#fvsMenuBtn'); await p.click('[data-psm-accion="fvs-grupos-muestreo"]'); await p.waitForTimeout(200);
  const ids = await p.evaluate(() => _inventarioActivo.muestreo.ids.slice());
  chk('★ Agregar grupo lleva a la lista todos los productos del grupo (VODKA → C)', ids.indexOf('C') !== -1 && ids.length === 4, JSON.stringify(ids));
  await p.screenshot({ path: process.env.EVID + '/lista-admin-1440.png' }).catch(() => {});
  chk('Sin errores de página (admin)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

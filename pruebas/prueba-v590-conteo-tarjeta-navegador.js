// v5.90 — Chromium real: tarjeta plegable de Conteo, menú ⋮ (descargar / compartir / restaurar), «Nuevo inventario» y filtros.
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const CAPTURAS = process.env.CAPTURAS_DIR || '';

const FAKE = () => {
  const vacio = { exists: false, docs: [], empty: true, size: 0, forEach() {}, data() { return {}; }, docChanges() { return []; } };
  const mk = () => new Proxy(function () {}, { get(_, k) { if (k === 'then') return undefined; if (k === 'get') return async () => vacio; if (k === 'onSnapshot') return () => () => {}; return () => mk(); } });
  window.__store = { inv: {}, updates: [] };
  window.__rechazar = false;
  const docInv = (id) => ({
    get: async () => ({ exists: !!window.__store.inv[id], data: () => window.__store.inv[id] }),
    update: async (d) => {
      if (window.__rechazar) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; }
      window.__store.updates.push({ id, d: JSON.parse(JSON.stringify(d)) });
      Object.assign(window.__store.inv[id], d);
    },
    collection: () => mk()
  });
  _db = {
    collection: () => ({ doc: () => ({ collection: (c) => (c === 'inventories' ? { doc: docInv } : mk()), get: async () => vacio, set: async () => {}, update: async () => {} }) }),
    batch: () => ({ set() {}, update() {}, delete() {}, commit: async () => {} }), runTransaction: async () => {}
  };
};

const MONTAR = () => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden'); document.getElementById('loginScreen').classList.add('auth-hidden'); document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'u'; currentUserRole = 'admin'; _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
  _lastUserData = { role: 'admin', displayName: 'Eduardo Admin', email: 'admin@bar.mx' };
  const P = (id, name, group, extra) => Object.assign({ id, name, group, unit: 'BOT', precio: 100, stockMinimo: 1, conversion: 1, stockByArea: { almacen: 0, barra1: 0, barra2: 0 } }, extra);
  products = [P('T1', 'TEQUILA 1800 AÑEJO 700 ML', 'TEQUILA', { capacidadMl: 750, pesoBotellaLlenaOz: 55, conteoOzHabilitado: true }), P('R1', 'RON BACARDI BLANCO', 'RON'), P('W1', 'WHISKY BUCHANANS', 'WHISKY')];
  auditoriaConteo = {}; orders = []; inventories = []; compras = []; movimientos = []; costosUltimos = {}; cart = [];
  const hoy = new Date(); const dom = new Date(hoy); dom.setDate(hoy.getDate() - ((hoy.getDay() + 7) % 7 || 7));   // último domingo ya pasado
  window.__fechaDom = fechaISOLocal(dom);
  const base = (id, numero, extra) => Object.assign({ inventoryId: id, numero, estado: 'CERRADO', fechaCreacion: Date.now() - 86400000 * 5, fechaCierre: Date.now() - 86400000 * 2,
    creadoPorNombre: 'Eduardo', cerradoPorNombre: 'Eduardo', totalProductos: 3, fechaRecuento: window.__fechaDom, semanaId: semanaId(window.__fechaDom),
    warehousesSnapshot: ['almacen', 'barra1', 'barra2'], participantesUids: ['u'] }, extra || {});
  window.__store.inv['inv-1007'] = base('inv-1007', 1007, { estado: 'CONTABILIZADO', contabilizadoEn: Date.now() - 86400000, semanaDestino: '2026-11-16' });
  window.__store.inv['inv-1008'] = base('inv-1008', 1008);
  window.__store.inv['inv-1009'] = base('inv-1009', 1009, { anulado: true, anuladoEn: Date.now() - 3600000, anuladoPor: 'u', anuladoPorNombre: 'Eduardo Admin', motivoAnulacion: 'Se creó por error' });
  // Snapshot congelado de 1007: T1 contado por el admin (2 + 1 enteras y una botella abierta a 42.32 oz ≈ 0.5), R1 contado 4 en Almacén, W1 sin conteo
  const REG = [
    { tipo: 'meta', warehousesSnapshot: ['almacen', 'barra1', 'barra2'] },
    { tipo: 'producto', id: 'T1', name: 'TEQUILA 1800 AÑEJO 700 ML', group: 'TEQUILA', unit: 'BOT', capacidadMl: 750, pesoBotellaLlenaOz: 55, conteoOzHabilitado: true },
    { tipo: 'producto', id: 'R1', name: 'RON BACARDI BLANCO', group: 'RON', unit: 'BOT' },
    { tipo: 'producto', id: 'W1', name: 'WHISKY BUCHANANS', group: 'WHISKY', unit: 'BOT' },
    { tipo: 'usuario', uid: 'a1', email: 'admin@bar.mx', isAdmin: true, updatedAt: 5,
      conteo: { T1: { almacen: { enteras: 2, abiertas: [42.32] }, barra1: { enteras: 1, abiertas: [] } }, R1: { almacen: { enteras: 4, abiertas: [] } } },
      status: { almacen: 'completada', barra1: 'completada', barra2: 'completada' } }
  ];
  window.__REG = REG;
  window.__lecturas = 0;
  _readChunkedSubcollection = async () => { window.__lecturas++; return REG; };
  _inventarioActivoId = 'inv-1007'; _inventarioActivo = window.__store.inv['inv-1007']; _inventarioActivoCarga = 'ok';
  isAuditoriaMode = true; auditoriaView = 'seleccion'; auditoriaAreaActiva = null; activeTab = 'inventario'; renderTab();
};
(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
  await p.waitForTimeout(600);
  await p.evaluate(FAKE); await p.evaluate(MONTAR);
  await p.evaluate(() => { window._cargarHistorialInventarios = null; _cargarHistorialInventarios = async () => { _historialInventarios = Object.values(window.__store.inv).sort((a, b) => b.numero - a.numero); return _historialInventarios; }; renderTab(); });
  await p.waitForTimeout(300);
  const foto = async (n) => { if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, n + '.png') }); };
  const ver = (id) => p.evaluate((i) => { _inventarioActivoId = i; _inventarioActivo = window.__store.inv[i]; auditoriaView = 'selection'; renderTab(); }, id);
  const card = p.locator('.if-card:has([data-if-detalle])');
  const visible = (sel) => p.locator(sel).first().isVisible().catch(() => false);
  const ancho = () => p.evaluate(() => document.documentElement.scrollWidth);

  chk('Un inventario cerrado abre PLEGADO: título y estado; sin datos', await visible('.if-titulo') && await visible('.pm-estado--cab') && !await visible('.if-datos'));
  chk('En un inventario que ya no se cuenta no se pinta «N / M contados» ni el avance', await p.locator('.if-card:has([data-if-detalle]) :is(.if-resumen, .if-avance)').count() === 0);
  chk('«Nuevo inventario» es un botón fuera de la tarjeta, ≥ 44 px', await p.locator('.if-card .if-nuevo').count() === 0 && (await p.locator('.if-nuevo').boundingBox()).height >= 44 && /^\s*Nuevo inventario\s*$/.test(await p.locator('.if-nuevo').innerText()));
  await foto('1-plegada');
  await p.locator('[data-if-detalle]').click();
  chk('Al tocar el título se despliega la información', await visible('.if-datos') && await p.locator('[data-if-detalle]').getAttribute('aria-expanded') === 'true');
  await p.evaluate(() => renderTab());
  chk('Sigue desplegada tras repintar (cambios en vivo)', await visible('.if-datos'));
  await foto('2-desplegada');
  await p.locator('[data-if-menu]').click();
  const items = (await p.locator('[data-if-accion]').allInnerTexts()).map(t => t.trim()).join('|');
  chk('⋮ de un contabilizado: Descargar y Compartir (sin Anular)', items === 'Descargar|Compartir', items);
  await foto('3-menu');
  await p.locator('[data-if-accion="descargar"]').click(); await p.waitForTimeout(400);
  let h = await p.locator('#cxOverlay .cx-hoja').innerText();
  chk('«Descargar» abre la hoja solo con las dos descargas', /Descargar PDF/.test(h) && /Descargar Excel/.test(h) && !/Compartir PDF|Compartir Excel/.test(h));
  await p.locator('.cx-cerrar').click(); await p.locator('[data-if-menu]').click(); await p.locator('[data-if-accion="compartir"]').click(); await p.waitForTimeout(400);
  h = await p.locator('#cxOverlay .cx-hoja').innerText();
  chk('«Compartir» abre la hoja solo con las dos de compartir', /Compartir PDF/.test(h) && /Compartir Excel/.test(h) && !/Descargar PDF|Descargar Excel/.test(h));
  await p.locator('.cx-cerrar').click();

  await ver('inv-1009'); await p.locator('[data-if-menu]').click();
  chk('⋮ de un anulado incluye «Restaurar inventario»', /Restaurar inventario/.test((await p.locator('[data-if-accion]').allInnerTexts()).join('|')));
  await p.keyboard.press('Escape');
  await ver('inv-1008'); await p.waitForTimeout(200);
  chk('Cambiar de inventario vuelve a plegar', !await visible('.if-datos'));
  chk('Cerrado sin contabilizar: el aviso de siguiente paso se ve aun plegada', await visible('.if-card .pm-paso'));
  await foto('4-cerrado');

  chk('v5.91: «Cambiar nombre» es solo el lápiz, sin texto recortado', await p.evaluate(() => { const b = document.querySelector('.if-barra .audit-rename-btn'); return !!b && b.innerText.trim() === '' && b.scrollWidth <= b.clientWidth && b.getAttribute('aria-label') === 'Cambiar nombre'; }));
  chk('Los filtros empiezan plegados detrás del botón «Filtros»', await p.locator('.if-filtros').count() === 0);
  await p.locator('[data-if-filtros-ver]').click();
  await p.selectOption('[data-if-filtro="estado"]', 'contabilizado'); await p.waitForTimeout(300);
  let r = await p.locator('[data-if-resultado]').allInnerTexts();
  chk('Filtro Contabilizado: solo el #1007', r.length === 1 && /#1007/.test(r[0]), r.join('~'));
  await foto('5-filtro');
  await p.locator('[data-if-resultado="inv-1007"]').click(); await p.waitForTimeout(300);
  chk('Tocar un resultado abre su detalle, con regreso a Conteo', await p.locator('[aria-label="Volver a Conteo"]').count() === 1);
  await p.locator('[aria-label="Volver a Conteo"]').click(); await p.waitForTimeout(300);
  chk('«Volver» regresa a Conteo con el filtro puesto', await p.locator('[data-if-resultado]').count() === 1);
  await p.selectOption('[data-if-filtro="estado"]', 'anulado'); await p.waitForTimeout(200);
  chk('Filtro Anulado: solo el #1009', /#1009/.test((await p.locator('[data-if-resultado]').allInnerTexts()).join()) && await p.locator('[data-if-resultado]').count() === 1);
  await p.fill('[data-if-filtro="desde"]', '2030-01-01'); await p.waitForTimeout(200);
  chk('Rango sin coincidencias lo dice', /Ningún inventario coincide/.test(await p.locator('.if-resultados').innerText()));
  await p.locator('[data-if-filtro-limpiar]').click(); await p.waitForTimeout(200);
  chk('«Quitar filtros» regresa a la tarjeta', await visible('.if-titulo') && await p.locator('[data-if-resultado]').count() === 0);

  await p.evaluate(() => { window.__store.inv['inv-1010'] = Object.assign({}, window.__store.inv['inv-1008'], { inventoryId: 'inv-1010', numero: 1010, estado: 'SINCRONIZADO', fechaCierre: null }); });
  await ver('inv-1010'); await p.waitForTimeout(200);
  chk('Abierto: empieza PLEGADO, con el avance de áreas y sin botón «Nuevo inventario»', await p.locator('.if-nuevo').count() === 0 && !await visible('.if-datos') && await visible('.if-avance-areas'));
  await foto('6-abierto-desplegada');
  await p.locator('[data-if-detalle]').click();
  chk('Abierto desplegado a mano: datos y artículos contados', await visible('.if-datos') && await visible('.if-avance'));
  await foto('7-abierto-plegada');

  await p.evaluate(() => { currentUserRole = 'bartender'; _authzState.permissions = new Set(['inventory.read']); }); await ver('inv-1008');
  chk('Sin permisos: ni «Nuevo inventario», ni ⋮, ni filtros', await p.locator('.if-nuevo, [data-if-menu], .if-filtros, [data-if-filtros-ver]').count() === 0);
  chk('Sin desborde horizontal a 390 px', await ancho() <= 390);
  await p.setViewportSize({ width: 320, height: 700 }); await p.evaluate(() => { currentUserRole = 'admin'; _authzState.permissions = new Set(['*']); renderTab(); });
  chk('Sin desborde horizontal a 320 px', await ancho() <= 320, String(await ancho()));
  await foto('8-320');
  chk('Sin errores de JavaScript', errs.length === 0, errs.join(' | '));
  await nav.close();
  C.forEach(c => console.log((c.ok ? '  ✅ ' : '  ❌ ') + c.n + (c.ok ? '' : '  ← ' + c.d)));
  console.log('\n  ' + C.length + ' comprobaciones · ' + C.filter(c => c.ok).length + ' pasaron');
  process.exit(C.every(c => c.ok) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

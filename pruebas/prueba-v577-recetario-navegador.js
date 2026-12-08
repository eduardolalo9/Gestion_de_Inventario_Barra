// v5.77 — Recetario: filtros de estado, ficha con % de costo, costo en vivo en el editor y vista previa de importación.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

const ARRANQUE = () => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
  products = [
    { id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA', precio: 1480, conversion: 700 },
    { id: '1300002', name: 'TRIPLE SEC 750 ML', group: 'LICORES', unit: 'PZA', precio: 210, conversion: 750 },
    { id: '1020064', name: 'LIMÓN KG', group: 'FRUTAS', unit: 'KGS', precio: 38 },
    { id: '1300009', name: 'JARABE SIN PRECIO 1 L', group: 'JARABES', unit: 'LTS' },
    { id: '1190003', name: 'RON BACARDÍ BLANCO 980 ML', group: 'RON', unit: 'PZA', precio: 260, conversion: 980 }
  ];
  const mk = (i, n, pv, ing, extra) => Object.assign({ id: 'r' + i, nombre: n, pv: pv, categoria: 'Cocteles', activa: true, ingredientes: ing, metodo: '', cristaleria: '', hielo: '', decoracion: '', _v: 1 }, extra || {});
  recetas = [
    mk(1, 'MARGARITA CLÁSICA', 'PVB1000001', [{ productoId: '1180001', cantidad: 60, uom: 'ml' }, { productoId: '1300002', cantidad: 30, uom: 'ml' }, { productoId: '1020064', cantidad: 0.05, uom: 'KGS' }]),
    mk(2, '1800 AÑEJO BOTELLA', 'PVB1000002', [{ productoId: '1180001', cantidad: 1, uom: 'PZA' }]),
    mk(3, 'RON BLANCO COPA', '', [{ productoId: '1190003', cantidad: 0.06, uom: 'PZA' }]),
    mk(4, 'JARABE CASERO', 'PVB1000004', [{ productoId: '1300009', cantidad: 1, uom: 'LTS' }, { productoId: '9999999', cantidad: 1, uom: 'PZA', descripcionExcel: 'GOMA' }]),
    mk(5, 'MOJITO VIEJO', 'PVB1000005', [{ productoId: '1190003', cantidad: 45, uom: 'ml' }], { activa: false }),
    mk(6, 'SIN PV Y SIN COSTO', '', [{ productoId: '1300009', cantidad: 1, uom: 'LTS' }])
  ];
  activeTab = 'recetario'; recetarioView = 'lista'; renderTab();
};

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  const ctx = await nav.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => {
    const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister()));
    const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k)));
  });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1000);
  await p.evaluate(ARRANQUE); await p.waitForTimeout(250);
  chk('La página carga sin errores de JavaScript', errs.length === 0, errs.join(' | '));

  const nombres = () => p.evaluate(() => [...document.querySelectorAll('.rec-card__nom')].map(e => e.textContent.trim()));
  const chipsTxt = () => p.evaluate(() => [...document.querySelectorAll('[data-sbx-chips="recetario"] .sbx-chip')].map(b => b.textContent.replace(/\s+/g, ' ').trim()));
  const clickChip = async (id) => { await p.click('[data-sbx-filtro="' + id + '"]'); await p.waitForTimeout(150); };

  // ── Lista: chips de estado y conteos ──
  let chips = await chipsTxt();
  chk('★ Con permiso de edición hay 5 filtros: Receta · Insumo · Sin PV · Costo incompleto · Inactivas', chips.length === 5 && /Sin PV/.test(chips[2]) && /Costo incompleto/.test(chips[3]) && /Inactivas/.test(chips[4]), JSON.stringify(chips));
  chk('Los conteos son correctos: Sin PV 2 (activas sin código) · Incompleto 2 · Inactivas 1', /2$/.test(chips[2]) && /2$/.test(chips[3]) && /1$/.test(chips[4]), JSON.stringify(chips));
  chk('Los 5 filtros caben en pantalla a 412 px (bajan de línea, ninguno queda fuera)', await p.evaluate(() => [...document.querySelectorAll('[data-sbx-chips="recetario"] .sbx-chip')].every(b => { const r = b.getBoundingClientRect(); return r.right <= innerWidth && r.height >= 44; })), '');
  chk('El costo se muestra con separador de miles ($1,480.00)', await p.evaluate(() => /\$1,480\.00/.test(document.getElementById('tabContent').innerText)), '');

  await clickChip('estSinPV');
  chk('★ «Sin PV» muestra solo recetas activas sin código (2)', JSON.stringify((await nombres()).sort()) === JSON.stringify(['RON BLANCO COPA', 'SIN PV Y SIN COSTO']), JSON.stringify(await nombres()));
  chk('El resumen dice «2 de 6 recetas»', await p.evaluate(() => /2\s+de 6 recetas/.test(document.querySelector('.sbx-resumen').textContent)), '');
  await clickChip('estIncompleto');
  const inc = (await nombres()).sort();
  chk('★ «Costo incompleto»: JARABE CASERO (insumo inexistente) y SIN PV Y SIN COSTO (sin precio); RON BLANCO COPA sí tiene costo (0.06 × 260); filtros de estado excluyentes', JSON.stringify(inc) === JSON.stringify(['JARABE CASERO', 'SIN PV Y SIN COSTO']), JSON.stringify(inc));
  chk('Solo un chip de estado queda activo a la vez', await p.evaluate(() => document.querySelectorAll('[data-sbx-chips="recetario"] [data-sbx-grupo="estado"].sbx-chip--on').length === 1), '');
  await clickChip('estInactiva');
  chk('★ «Inactivas» muestra solo MOJITO VIEJO', JSON.stringify(await nombres()) === JSON.stringify(['MOJITO VIEJO']), JSON.stringify(await nombres()));
  await clickChip('estInactiva');
  chk('Apagar el filtro vuelve a mostrar todas (6)', (await nombres()).length === 6, '');
  await clickChip('estSinPV');
  await p.fill('[data-sbx="recetario"] input', 'copa'); await p.waitForTimeout(300);
  chk('El filtro de estado se combina con la búsqueda (Sin PV + «copa» → RON BLANCO COPA)', JSON.stringify(await nombres()) === JSON.stringify(['RON BLANCO COPA']), JSON.stringify(await nombres()));
  await p.fill('[data-sbx="recetario"] input', ''); await clickChip('estSinPV');
  await clickChip('estInactiva'); await p.fill('[data-sbx="recetario"] input', 'zzzz'); await p.waitForTimeout(300);
  chk('Sin coincidencias muestra el aviso de vacío', await p.evaluate(() => !document.querySelector('.rec-card') && /resultado|coincid|encontr/i.test(document.getElementById('sbx-res-recetario').textContent)), '');
  await p.fill('[data-sbx="recetario"] input', ''); await clickChip('estInactiva');

  // ── Ficha ──
  await p.evaluate(() => _recetarioAbrirFicha('r1')); await p.waitForTimeout(150);
  const ficha = await p.evaluate(() => document.getElementById('tabContent').innerText);
  chk('★ La ficha muestra el costo por porción como cifra principal ($137.16)', /Costo por porción/i.test(ficha) && /\$137\.16/.test(ficha), ficha.slice(0, 200));
  chk('★ Cada insumo muestra su % del costo y se señala el de mayor costo (92%)', /92%/.test(ficha) && /Insumo de mayor costo/i.test(ficha) && /TEQUILA DON JULIO/.test(ficha), ficha.slice(0, 400));
  chk('Un insumo que pesa menos de 0.5% se muestra «<1%», no «0%»', await p.evaluate(() => { recetas[0].ingredientes.push({ productoId: '1020064', cantidad: 0.0001, uom: 'KGS' }); renderTab(); const t = document.getElementById('tabContent').innerText; recetas[0].ingredientes.pop(); renderTab(); return /<1%/.test(t); }), '');
  chk('«Volver al recetario» mide ≥ 44 px de alto', await p.evaluate(() => [...document.querySelectorAll('#tabContent button')].find(b => /Volver al recetario/.test(b.textContent)).getBoundingClientRect().height >= 44), '');
  chk('La ficha no se desborda a lo ancho (412 px) y la tabla es de 3 columnas (el nombre no se aprieta)', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelectorAll('.rc-ingr thead th').length === 3), '');
  await p.evaluate(() => _recetarioAbrirFicha('r4')); await p.waitForTimeout(150);
  const f4 = await p.evaluate(() => ({ t: document.getElementById('tabContent').innerText, aviso: !!document.querySelector('#tabContent .pf-aviso') }));
  chk('★ Receta con insumos sin costo: «Incompleto», aviso aparte con los faltantes y sin % (nunca un total parcial)', /Incompleto/.test(f4.t) && f4.aviso && /GOMA/.test(f4.t) && /JARABE SIN PRECIO/.test(f4.t) && !/%/.test(f4.t.replace(/% costo/i, '')), f4.t.slice(0, 300));

  // ── Solo lectura: sin costos ni filtros de estado ──
  await p.evaluate(() => { _authzState.permissions = new Set(['recipe.read']); recetarioView = 'lista'; renderTab(); });
  await p.waitForTimeout(150);
  chk('★ Sin permiso de edición NO hay filtros de estado ni costos', (await chipsTxt()).length === 2 && await p.evaluate(() => !/\$\d/.test(document.getElementById('tabContent').innerText)), JSON.stringify(await chipsTxt()));
  await p.evaluate(() => _recetarioAbrirFicha('r1')); await p.waitForTimeout(100);
  chk('Sin permiso de edición la ficha no muestra costos ni %', await p.evaluate(() => { const t = document.getElementById('tabContent').innerText; return !/\$\d|%|Costo por porción/i.test(t); }), '');
  await p.evaluate(() => { _authzState.permissions = new Set(['*']); recetarioView = 'lista'; renderTab(); });

  // ── Editor: costo en vivo ──
  await p.evaluate(() => openRecetaModal()); await p.waitForTimeout(150);
  chk('Con el formulario vacío no se muestra «Costo estimado»', await p.evaluate(() => document.getElementById('recetaCostoVivo').hidden), '');
  await p.fill('[data-rin-id="0"]', '1180001'); await p.dispatchEvent('[data-rin-id="0"]', 'change');
  chk('Con insumo pero sin cantidad el total dice «Incompleto»', await p.evaluate(() => !document.getElementById('recetaCostoVivo').hidden && /Incompleto/.test(document.getElementById('recetaCostoVivo').textContent)), '');
  await p.click('#recetaIngredientesLista input[type=number]'); await p.keyboard.type('60', { delay: 40 });
  await p.fill('[data-rin-uom]', 'ml');
  let vivo = await p.evaluate(() => ({ linea: document.querySelector('[data-rin-costo]').textContent, total: document.querySelector('[data-rin-total]').textContent, estado: _recetaEditIngredientes[0] }));
  chk('★ Mientras se teclea (sin salir del campo) la línea y el total se calculan: 60 ml × 1480/700 = $126.86', vivo.linea === '$126.86' && vivo.total === '$126.86', JSON.stringify(vivo));
  chk('Lo tecleado ya está en el estado de la línea (cantidad y unidad) sin esperar al blur', vivo.estado.cantidad === 60 && vivo.estado.uom === 'ml', JSON.stringify(vivo.estado));
  await p.evaluate(() => _recetaAgregarIngrediente()); await p.waitForTimeout(100);
  await p.fill('[data-rin-id="1"]', '1300009'); await p.dispatchEvent('[data-rin-id="1"]', 'change');
  await p.locator('#recetaIngredientesLista input[type=number]').nth(1).fill('2');
  vivo = await p.evaluate(() => ({ l2: document.querySelectorAll('[data-rin-costo]')[1].textContent, total: document.querySelector('[data-rin-total]').textContent }));
  chk('★ Un insumo sin precio marca esa línea «sin costo» y el total «Incompleto» (nunca un total parcial)', vivo.l2 === 'sin costo' && vivo.total === 'Incompleto', JSON.stringify(vivo));
  chk('El ✕ de quitar y «+ Agregar ingrediente» miden ≥ 44 px', await p.evaluate(() => [...document.querySelectorAll('#recetaIngredientesLista button')].every(b => { const r = b.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; }) &&
      [...document.querySelectorAll('#recetaModal button')].find(b => /Agregar ingrediente/.test(b.textContent)).getBoundingClientRect().height >= 44), '');
  await p.click('#recetaIngredientesLista button >> nth=1'); await p.waitForTimeout(100);
  chk('Quitar la línea sin costo deja el total en $126.86', await p.evaluate(() => document.querySelector('[data-rin-total]').textContent === '$126.86'), '');
  chk('El formulario no se desborda a lo ancho (412 px)', await p.evaluate(() => { const m = document.querySelector('#recetaModal .modal-box'); return m.scrollWidth <= m.clientWidth + 1; }), '');
  await p.evaluate(() => closeRecetaModal());

  // ── Importación: vista previa ──
  const vp = await p.evaluate(() => {
    const parsed = { recetas: [{ nombre: 'MARGARITA', pv: 'PVB1', categoria: 'Cocteles', activa: true, esNueva: true, totalIngredientes: 2, incidencias: [{}], ingredientes: [] }], filasSinPV: 0, recetasOtroAlmacen: 3, lineasFueraDeAlcance: 4, ejemplosOtroAlmacen: ['X'] };
    const d = document.createElement('div'); d.id = '__vp'; d.innerHTML = renderVistaPreviaRecetario(parsed); document.getElementById('tabContent').appendChild(d);
    const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const ver = [...d.querySelectorAll('button')].find(b => /ver detalle/.test(b.textContent));
    const out = { emoji: EMOJI.test(d.textContent), verAlto: ver ? ver.getBoundingClientRect().height : 0, iconos: d.querySelectorAll('i.fa-solid').length, sw: document.documentElement.scrollWidth <= innerWidth };
    const btns = [...d.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().height));
    out.btns = btns; d.remove(); return out;
  });
  chk('★ La vista previa de importación ya no usa emoji decorativo (usa iconos)', !vp.emoji && vp.iconos >= 3, JSON.stringify(vp));
  chk('«ver detalle» y los botones de la vista previa miden ≥ 44 px, sin desborde', vp.verAlto >= 44 && vp.btns.every(h => h >= 44) && vp.sw, JSON.stringify(vp));

  // ── Rendimiento con un recetario real (≈1,400 recetas × 5 insumos, 424 productos) ──
  const t = await p.evaluate(() => {
    products = []; for (let i = 0; i < 424; i++) products.push({ id: 'P' + i, name: 'INSUMO ' + i, group: 'G', unit: 'PZA', precio: 10 + i, conversion: 700 });
    recetas = []; for (let i = 0; i < 1400; i++) recetas.push({ id: 'g' + i, nombre: 'RECETA ' + i, pv: i % 7 ? 'PV' + i : '', categoria: 'C', activa: i % 11 !== 0, ingredientes: [0, 1, 2, 3, 4].map(k => ({ productoId: 'P' + ((i * 5 + k) % 430), cantidad: 1, uom: 'PZA' })), metodo: '', cristaleria: '', hielo: '', decoracion: '', _v: 1 });
    const a = performance.now(); activeTab = 'recetario'; recetarioView = 'lista'; renderTab(); const lista = performance.now() - a;
    const b = performance.now(); BusquedaUI.filtros('recetario').estIncompleto = true; _renderRecetarioResultados(); const filtro = performance.now() - b;
    return { lista: Math.round(lista), filtro: Math.round(filtro) };
  });
  chk('★ Rendimiento con 1,400 recetas: pintar la lista con conteos < 1.5 s y aplicar el filtro «Costo incompleto» < 1 s', t.lista < 1500 && t.filtro < 1000, JSON.stringify(t));

  // ── PC: la receta abierta se resalta en la lista ──
  const ctx2 = await nav.newContext({ viewport: { width: 1440, height: 900 } });
  const q = await ctx2.newPage();
  await q.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await q.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
  await q.reload({ waitUntil: 'load' }); await q.waitForTimeout(800);
  await q.evaluate(ARRANQUE); await q.evaluate(() => _recetarioAbrirFicha('r2')); await q.waitForTimeout(200);
  const sel = await q.evaluate(() => ({ n: document.querySelectorAll('.rec-card--sel').length, nom: (document.querySelector('.rec-card--sel .rec-card__nom') || {}).textContent, panel: !!document.querySelector('.rc-panel__ficha') }));
  chk('★ En PC la receta abierta en el panel se resalta en la lista (una sola)', sel.panel && sel.n === 1 && /1800/.test(sel.nom), JSON.stringify(sel));

  const w = Math.max(...C.map(x => x.n.length));
  console.log('\n  ── v5.77 Recetario (navegador real) ──\n');
  C.forEach(x => console.log('  ' + (x.ok ? '✅' : '❌') + '  ' + x.n.padEnd(w) + (x.ok ? '' : '   ← ' + x.d)));
  const fallos = C.filter(x => !x.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos) + ' pasaron · ' + fallos + ' fallaron\n');
  await nav.close();
  process.exit(fallos ? 1 : 0);
})().catch(e => { C.forEach(x => console.log((x.ok ? '  OK ' : '  XX ') + x.n + (x.ok ? '' : '  <- ' + x.d))); console.error(e); process.exit(1); });

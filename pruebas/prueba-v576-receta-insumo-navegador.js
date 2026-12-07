// v5.76 — Recetario · editor: «Nombre del insumo» con sugerencias SOLO del catálogo + «ID de insumo» automático y editable.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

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
  await p.evaluate(() => {
    document.getElementById('authLoadingScreen').classList.add('auth-hidden');
    document.getElementById('loginScreen').classList.add('auth-hidden');
    document.getElementById('appWrapper').classList.add('auth-visible');
    currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
    const base = [
      { id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA', precio: 1480, conversion: 700 },
      { id: '1180002', name: 'TEQUILA HERRADURA REPOSADO 700 ML', group: 'TEQUILA', unit: 'PZA', precio: 620, conversion: 700 },
      { id: '1180003', name: 'TEQUILA 1800 AÑEJO 700 ML', group: 'TEQUILA', unit: 'PZA', precio: 900, conversion: 700 },
      { id: '1190003', name: 'RON BACARDÍ BLANCO 980 ML', group: 'RON', unit: 'PZA', precio: 260, conversion: 980 },
      { id: '1020064', name: 'LIMÓN KG', group: 'FRUTAS', unit: 'KGS', precio: 38 }
    ];
    for (let i = 0; i < 12; i++) base.push({ id: '15000' + (10 + i), name: 'MEZCAL DEMO ' + (i + 1), group: 'MEZCAL', unit: 'PZA', precio: 100 });
    products = base; recetas = [];
    activeTab = 'recetario'; renderTab(); openRecetaModal();
  });
  await p.waitForTimeout(250);
  const nombre = (i) => p.locator('[data-rin-nombre="' + i + '"]');
  const opciones = () => p.evaluate(() => [...document.querySelectorAll('[data-rin-op]')].map(o => o.getAttribute('data-rin-op')));
  chk('La página carga sin errores de JavaScript', errs.length === 0, errs.join(' | '));

  // ── Estructura de la línea ──
  chk('★ La línea trae «Nombre del insumo» e «ID de insumo» como campos separados',
      await p.evaluate(() => !!document.querySelector('[data-rin-nombre="0"]') && !!document.querySelector('[data-rin-id="0"]') &&
        /Nombre del insumo/.test(document.getElementById('recetaIngredientesLista').textContent) && /ID de insumo/.test(document.getElementById('recetaIngredientesLista').textContent)), '');
  chk('Ya no hay lista nativa (datalist) en el campo del insumo', await p.evaluate(() => !document.querySelector('#recetaIngredientesLista input[list]')), '');

  // ── Sugerencias solo del catálogo ──
  await nombre(0).click(); await p.keyboard.type('tequ', { delay: 40 });
  let ops = await opciones();
  chk('★ Al escribir sugiere solo productos del catálogo (3 tequilas)', ops.length === 3 && ops.every(id => id.startsWith('1180')), JSON.stringify(ops));
  chk('Las sugerencias muestran nombre + ID · grupo · unidad', await p.evaluate(() => /1180003 · TEQUILA · PZA/.test(document.querySelector('[data-rin-lista]').textContent)), '');
  chk('Cada sugerencia mide ≥ 44 px de alto (toque cómodo)', await p.evaluate(() => [...document.querySelectorAll('[data-rin-op]')].every(o => o.getBoundingClientRect().height >= 44)), '');
  await p.keyboard.press('Control+A'); await p.keyboard.type('anejo', { delay: 30 });
  ops = await opciones();
  chk('Busca sin tildes ni mayúsculas («anejo» → AÑEJO)', ops.length === 1 && ops[0] === '1180003', JSON.stringify(ops));
  await p.keyboard.press('Control+A'); await p.keyboard.type('mezcal', { delay: 20 });
  chk('Muestra como máximo 8 sugerencias', (await opciones()).length === 8, '');
  await p.keyboard.press('Control+A'); await p.keyboard.type('xyzqwerty', { delay: 20 });
  chk('Sin coincidencias lo dice y no ofrece nada que elegir', (await opciones()).length === 0 && await p.evaluate(() => /Sin coincidencias en el catálogo/.test(document.querySelector('[data-rin-lista]').textContent)), '');

  // ── Esc cierra solo la lista, no el modal ──
  await p.keyboard.press('Escape');
  chk('★ Esc con la lista abierta cierra la lista y NO el formulario',
      await p.evaluate(() => document.querySelector('[data-rin-lista]').hidden && !document.getElementById('recetaModal').classList.contains('hidden')), '');

  // ── Teclado: ↓ y Enter ──
  await p.keyboard.press('Control+A'); await p.keyboard.type('tequ', { delay: 30 });
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
  let est = await p.evaluate(() => ({ ing: _recetaEditIngredientes[0], id: document.querySelector('[data-rin-id="0"]').value, nom: document.querySelector('[data-rin-nombre="0"]').value, foco: document.activeElement.type }));
  chk('★ Con teclado (↓ + Enter) elige el insumo y el ID se llena solo', est.ing.productoId === '1180001' && est.id === '1180001' && /DON JULIO/.test(est.nom), JSON.stringify(est));
  chk('Tras elegir, el foco pasa a «Cantidad» y la unidad se prellena con la del producto', est.foco === 'number' && est.ing.uom === 'PZA', JSON.stringify(est));

  // ── Toque real en el teléfono ──
  await p.evaluate(() => _recetaAgregarIngrediente()); await p.waitForTimeout(100);
  await nombre(1).scrollIntoViewIfNeeded(); await nombre(1).click(); await p.keyboard.type('ron', { delay: 40 });
  const bb = await p.locator('[data-rin-op="1190003"]').boundingBox();
  await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(200);
  est = await p.evaluate(() => ({ ing: _recetaEditIngredientes[1], id: document.querySelector('[data-rin-id="1"]').value, nom: document.querySelector('[data-rin-nombre="1"]').value, cerrada: document.querySelector('[data-rin-lista]') ? [...document.querySelectorAll('[data-rin-lista]')].every(l => l.hidden) : true }));
  chk('★ Con UN toque en la sugerencia se elige el insumo, se llena el ID y se cierra la lista',
      est.ing.productoId === '1190003' && est.id === '1190003' && /BACARD/.test(est.nom) && est.cerrada, JSON.stringify(est));

  // ── ID modificable ──
  const idi = p.locator('[data-rin-id="1"]');
  await idi.fill('1020064'); await idi.dispatchEvent('change');
  est = await p.evaluate(() => ({ ing: _recetaEditIngredientes[1], nom: document.querySelector('[data-rin-nombre="1"]').value }));
  chk('★ Se puede modificar el ID a mano: si existe en el catálogo, el nombre se actualiza solo', est.ing.productoId === '1020064' && /LIM/.test(est.nom), JSON.stringify(est));
  await idi.fill('NOEXISTE9'); await idi.dispatchEvent('change');
  est = await p.evaluate(() => ({ ing: _recetaEditIngredientes[1], nom: document.querySelector('[data-rin-nombre="1"]').value, aviso: /No existe en el catálogo/.test(document.querySelector('[data-rin-fila="1"]').textContent) }));
  chk('Un ID que no está en el catálogo se avisa y se limpia el nombre', est.ing.productoId === 'NOEXISTE9' && est.nom === '' && est.aviso, JSON.stringify(est));
  await idi.fill(''); await idi.dispatchEvent('change');
  chk('ID vacío: la línea queda sin insumo', await p.evaluate(() => _recetaEditIngredientes[1].productoId === '' && document.querySelector('[data-rin-nombre="1"]').value === ''), '');

  // ── Texto libre sin elegir NO se guarda ──
  await p.fill('#recetaNombre', 'PRUEBA'); await p.fill('#recetaPv', 'PVB9');
  await nombre(1).click(); await p.keyboard.type('tequila inventado', { delay: 10 });
  await p.evaluate(() => { const c = document.querySelectorAll('#recetaIngredientesLista input[type=number]'); c[1].value = '5'; c[1].dispatchEvent(new Event('change')); c[0].value = '60'; c[0].dispatchEvent(new Event('change')); });
  await p.evaluate(() => saveRecetaModal());
  chk('★ Texto escrito sin elegir del catálogo no se guarda (pide el insumo de la línea 2)',
      await p.evaluate(() => !document.getElementById('recetaModal').classList.contains('hidden') && recetas.length === 0), '');
  // Escribir otra cosa tras elegir descarta la elección anterior
  await nombre(1).fill(''); await nombre(1).click(); await p.keyboard.type('limon', { delay: 30 }); await p.keyboard.press('Enter');
  est = await p.evaluate(() => _recetaEditIngredientes[1]);
  // La unidad solo se prellena si estaba vacía (comportamiento de siempre del formulario): aquí ya traía PZA y se respeta.
  chk('Elegir «LIMÓN KG» deja productoId 1020064 y respeta la unidad ya escrita en la línea', est.productoId === '1020064' && est.uom === 'PZA' && est.cantidad === 5, JSON.stringify(est));
  await nombre(0).click(); await p.keyboard.press('End'); await p.keyboard.type('X', { delay: 10 });
  chk('Si se cambia el texto de un insumo ya elegido, esa elección se descarta (no queda un ID que no corresponde al nombre)',
      await p.evaluate(() => _recetaEditIngredientes[0].productoId === '' && document.querySelector('[data-rin-id="0"]').value === ''), '');
  await p.keyboard.press('Control+A'); await p.keyboard.type('don julio', { delay: 30 }); await p.keyboard.press('Enter');
  await p.evaluate(() => saveRecetaModal()); await p.waitForTimeout(150);
  est = await p.evaluate(() => recetas[0] && recetas[0].ingredientes);
  chk('★ El dato guardado sigue siendo { productoId, cantidad, uom } (sin campos nuevos)',
      est && est.length === 2 && est.every(i => Object.keys(i).sort().join() === 'cantidad,productoId,uom') && est[0].productoId === '1180001' && est[1].productoId === '1020064', JSON.stringify(est));

  // ── Editar receta existente: nombre e ID llegan llenos ──
  await p.evaluate(() => openRecetaModal(recetas[0].id)); await p.waitForTimeout(150);
  est = await p.evaluate(() => [0, 1].map(i => [document.querySelector('[data-rin-nombre="' + i + '"]').value, document.querySelector('[data-rin-id="' + i + '"]').value]));
  chk('Al editar una receta, cada línea muestra su nombre y su ID', /DON JULIO/.test(est[0][0]) && est[0][1] === '1180001' && /LIM/.test(est[1][0]) && est[1][1] === '1020064', JSON.stringify(est));
  chk('El formulario no se desborda a lo ancho (412 px)', await p.evaluate(() => { const m = document.querySelector('#recetaModal .modal-box'); return m.scrollWidth <= m.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth; }), '');

  const w = Math.max(...C.map(x => x.n.length));
  console.log('\n  ── v5.76 Recetario: insumo por nombre + ID automático (navegador real) ──\n');
  C.forEach(x => console.log('  ' + (x.ok ? '✅' : '❌') + '  ' + x.n.padEnd(w) + (x.ok ? '' : '   ← ' + x.d)));
  const fallos = C.filter(x => !x.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos) + ' pasaron · ' + fallos + ' fallaron\n');
  await nav.close();
  process.exit(fallos ? 1 : 0);
})().catch(e => { C.forEach(x => console.log((x.ok ? '  OK ' : '  XX ') + x.n + (x.ok ? '' : '  <- ' + x.d))); console.error(e); process.exit(1); });

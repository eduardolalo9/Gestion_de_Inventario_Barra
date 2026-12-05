// v5.66 — Recetas duplicadas en el Recetario, en Chromium contra la app real (sin Firebase: red bloqueada).
// Datos FICTICIOS con la forma del recetario real (30-nov-2026: 2,306 = 1,344 PV únicos + 962 copias idénticas con otro id):
//   · al recargar (IndexedDB) cada receta aparece una vez y el contador coincide;
//   · los costos, ingredientes y cantidades de cada PV no cambian;
//   · abrir el Recetario varias veces, buscar por nombre / código / insumo y el ⋮ no duplican tarjetas;
//   · importar recetas existentes no las vuelve a insertar; sin el recetario de la nube no se importa;
//   · publicar sube la lista sin copias; recibir la nube duplicada no las regresa;
//   · recetas manuales con el mismo nombre (sin PV) NO se tocan;
//   · 360, 412, 1366 y 1920 px, claro y oscuro: mismas tarjetas, sin desbordes; sin conexión abre igual.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const URL = 'http://127.0.0.1:' + PUERTO + '/index.html';

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  const ctx = await nav.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.addInitScript(() => { window.__avisos = []; const t = setInterval(() => { if (typeof showNotification === 'function' && !showNotification.__espia) { const o = showNotification; window.showNotification = function(m, op) { window.__avisos.push(String(m)); return o(m, op); }; window.showNotification.__espia = true; clearInterval(t); } }, 5); });
  const cargar = async () => { await p.goto(URL, { waitUntil: 'load' }); await p.waitForFunction(() => typeof _idb !== 'undefined' && _idb !== null && typeof saveToLocalStorage === 'function', null, { timeout: 15000 }); await p.waitForTimeout(700); };
  const entrar = () => p.evaluate(() => {
    document.getElementById('authLoadingScreen').classList.add('auth-hidden');
    document.getElementById('loginScreen').classList.add('auth-hidden');
    document.getElementById('appWrapper').classList.add('auth-visible');
    currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
    activeTab = 'recetario'; recetarioView = 'lista'; if (typeof updateHeaderActions === 'function') updateHeaderActions(); renderTab();
  });
  // Lo que se ve: tarjetas, ids, nombres y el contador «N de N».
  const vista = () => p.evaluate(() => {
    const cards = [...document.querySelectorAll('#tabContent .rec-card')];
    const ids = cards.map(c => (c.getAttribute('onclick') || '').replace(/^.*\('(.*)'\).*$/, '$1'));
    const res = (document.querySelector('#tabContent .sbx-resumen') || {}).textContent || '';
    const n = (res.match(/[\d,]+/g) || []).map(x => parseInt(x.replace(/,/g, ''), 10));
    return { n: cards.length, unicos: new Set(ids).size, ids, res, contador: n, nombres: cards.map(c => (c.querySelector('.rec-card__nom') || {}).textContent || '') };
  });

  await cargar();

  // ═══ 1 · Sembrar el estado que se ve hoy: cada receta con una copia idéntica (y unas pocas con dos) ═══
  const sem = await p.evaluate(async () => {
    products = Array.from({ length: 12 }, (_, k) => ({ id: 'INS' + k, name: 'INSUMO FICTICIO ' + k + (k === 3 ? ' MEZCAL' : ''), group: 'G', unit: 'Botellas', precio: k === 11 ? undefined : 300 + k * 10, conversion: 750 }));
    const tipos = ['BOTELLA', 'COPA', 'CRISTAL', 'CRISTAL COPA'];
    const rec = (i, lote, creado) => ({ id: 'rec_' + lote + '_' + i, pv: 'PVB20' + (1000 + i), nombre: 'FICTICIO ' + Math.floor(i / 4) + ' ' + tipos[i % 4] + (i === 7 ? ' CON NOMBRE MUY LARGO PARA PROBAR QUE NO SE CORTA NI SE ENCIMA EN EL TELÉFONO' : ''),
      categoria: 'DESTILADOS', activa: i !== 9, ingredientes: [{ productoId: 'INS' + (i % 11), cantidad: 1.5, uom: 'oz' }, { productoId: i === 5 ? 'INS11' : 'INS' + ((i + 4) % 11), cantidad: 30, uom: 'ml' }],
      metodo: '', cristaleria: '', hielo: '', decoracion: '', _v: 1, creadoPor: 'admin1', creadoEn: creado + i, actualizadoPor: 'admin1', actualizadoEn: creado + i });
    const orig = Array.from({ length: 40 }, (_, i) => rec(i, 'sep', 1790000000000));
    const copias = Array.from({ length: 30 }, (_, i) => rec(i, 'nov', 1795000000000));
    const triples = Array.from({ length: 3 }, (_, i) => rec(i, 'oct', 1793000000000));
    const manual = (id) => ({ id, nombre: 'MANUAL REPETIDA', categoria: '', activa: true, ingredientes: [{ productoId: 'INS1', cantidad: 2, uom: 'oz' }], metodo: '', cristaleria: '', hielo: '', decoracion: '', _v: 1, creadoPor: 'admin1', creadoEn: 1, actualizadoPor: 'admin1', actualizadoEn: 1 });
    // mezcladas como quedaron en la nube (las copias justo al lado)
    const lista = [];
    orig.forEach((r, i) => { lista.push(r); if (copias[i]) lista.push(copias[i]); if (triples[i]) lista.push(triples[i]); });
    lista.push(manual('man_a'), manual('man_b'));
    recetas = lista;
    const costos = {}; orig.forEach(r => { const c = costoReceta(r); costos[r.pv] = [c.incompleto, Math.round(c.costo * 1e6)]; });
    try { localStorage.removeItem('inventarioApp_recetasUnificadas'); } catch (e) {}
    saveToLocalStorage();
    await new Promise(r => setTimeout(r, 400));
    const enIdb = await _idbGet('recetas');
    return { total: lista.length, enIdb: enIdb && enIdb.length, costos, ingredientes: JSON.stringify(orig.map(r => [r.pv, r.ingredientes]).sort()) };
  });
  chk('Sembrado: 75 recetas guardadas en el dispositivo (40 PV, 33 copias idénticas, 2 manuales con el mismo nombre)', sem.total === 75 && sem.enIdb === 75, JSON.stringify({ t: sem.total, i: sem.enIdb }));

  // ═══ 2 · Recargar la app ═══
  await cargar(); await entrar(); await p.waitForTimeout(200);
  const tras = await p.evaluate(() => ({ n: recetas.length, pvs: new Set(recetas.filter(r => r.pv).map(r => r.pv)).size, manual: recetas.filter(r => r.nombre === 'MANUAL REPETIDA').length,
    ids: recetas.filter(r => r.pv).every(r => /^rec_sep_/.test(r.id)), aviso: !!document.querySelector('[data-rec-aviso-duplicados]'), unif: localStorage.getItem('inventarioApp_recetasUnificadas') }));
  chk('★ 1 · Al recargar, cada receta aparece una vez: 42 (40 PV + 2 manuales), se conserva el id más antiguo', tras.n === 42 && tras.pvs === 40 && tras.ids, JSON.stringify(tras));
  chk('★ Las dos recetas manuales con el mismo nombre (sin PV) NO se unifican', tras.manual === 2);
  const v1 = await vista();
  chk('★ 2 · El contador coincide con las tarjetas únicas (42 de 42) y no hay tarjeta repetida', v1.n === 42 && v1.unicos === 42 && v1.contador.length && v1.contador.every(x => x === 42), JSON.stringify({ n: v1.n, u: v1.unicos, res: v1.res }));
  chk('El administrador ve el aviso «publica el recetario para corregirlo en la nube» con las 33 copias unificadas', tras.aviso && tras.unif === '33', JSON.stringify(tras));
  const c2 = await p.evaluate(() => { const o = {}; recetas.filter(r => r.pv).forEach(r => { const c = costoReceta(r); o[r.pv] = [c.incompleto, Math.round(c.costo * 1e6)]; }); return { o, ing: JSON.stringify(recetas.filter(r => r.pv).map(r => [r.pv, r.ingredientes]).sort()) }; });
  chk('★ 8 · Ingredientes y cantidades de cada PV idénticos a los de antes', c2.ing === sem.ingredientes);
  chk('★ 9 · El costo de cada receta no cambió (incluida la de costo incompleto)', JSON.stringify(c2.o) === JSON.stringify(sem.costos) && Object.values(c2.o).some(c => c[0] === true), '');
  const retir = await p.evaluate(async () => { const a = await _idbGet('recetasRetiradas'); return a ? a.length : -1; });
  chk('Las 33 copias retiradas quedan completas en IndexedDB (recetasRetiradas)', retir === 33, String(retir));
  await cargar(); await entrar();
  chk('★ 3 · Una segunda recarga no cambia nada (42, sin copias nuevas)', (await p.evaluate(() => recetas.length)) === 42 && (await p.evaluate(async () => (await _idbGet('recetasRetiradas')).length)) === 33);

  // ═══ 4 · Abrir varias veces el Recetario ═══
  await p.evaluate(() => { activeTab = 'inicio'; renderTab(); activeTab = 'recetario'; renderTab(); renderTab(); renderTab(); });
  const v4 = await vista();
  chk('★ 4 · Abrir y repintar el Recetario cuatro veces no multiplica tarjetas', v4.n === 42 && v4.unicos === 42, JSON.stringify({ n: v4.n }));

  // ═══ Búsqueda: nombre, código, insumo ═══
  const buscar = async (q, insumo) => { await p.evaluate(([q, insumo]) => { const f = BusquedaUI.filtros('recetario'); if (insumo) { delete f.porReceta; f.porInsumo = true; } else { delete f.porInsumo; f.porReceta = true; } BusquedaUI.establecer('recetario', q); renderTab(); }, [q, insumo]); await p.waitForTimeout(250); return vista(); };
  const bN = await buscar('COPA');
  chk('Buscar por nombre («COPA»): cada resultado una vez', bN.n > 0 && bN.n === bN.unicos && bN.nombres.every(t => /COPA/.test(t)), JSON.stringify(bN.nombres.slice(0, 4)));
  const bC = await buscar('PVB201005');
  chk('Buscar por código PV: exactamente una tarjeta', bC.n === 1, JSON.stringify(bC.nombres));
  const bI = await buscar('MEZCAL', true);
  chk('Selector «Insumo»: encuentra las recetas que usan el insumo, sin repetir', bI.n > 0 && bI.n === bI.unicos && bI.n === (await p.evaluate(() => recetas.filter(r => r.ingredientes.some(i => i.productoId === 'INS3')).length)), JSON.stringify({ n: bI.n, res: bI.res }));
  await buscar('', false);

  // ═══ Menú ⋮ ═══
  await p.click('#tabContent [data-rec-menu]');   // v5.70: el ⋮ de la tarjeta, no el del encabezado
  const menu = await p.evaluate(() => { const l = document.querySelector('#tabContent .rec-menu__lista:not([hidden])'); return l ? [...l.querySelectorAll('[role=menuitem]')].map(b => b.textContent.trim()) : null; });
  chk('El ⋮ de la tarjeta abre Editar · Desactivar/Activar · Eliminar', menu && menu.length === 3 && /Editar/.test(menu[0]) && /Eliminar/.test(menu[2]), JSON.stringify(menu));
  await p.keyboard.press('Escape');

  // ═══ 7 · Importar recetas existentes ═══
  const imp = await p.evaluate(() => {
    _db = null;
    const fila = (pv, nom, cod, cant) => ({ PV: pv, Receta: nom, 'Categoría': 'DESTILADOS', Activa: 'Sí', 'Código insumo': cod, Cantidad: cant, UoM: 'oz', 'Almacén': '12' });
    const parsed = _parsearExcelRecetario([fila('PVB201000', 'FICTICIO 0 BOTELLA', 'INS0', 1.5), fila('PVB201001', 'FICTICIO 0 COPA', 'INS1', 2), fila('PVB201002', 'FICTICIO 0 CRISTAL', 'INS2', 1.5), fila('PVB209999', 'FICTICIO NUEVO', 'INS4', 1)]);
    const nuevas = parsed.recetas.filter(r => r.esNueva).map(r => r.pv);
    _recetarioImportPendiente = parsed; confirmarImportacionRecetario();
    const r1 = recetas.find(r => r.pv === 'PVB201001');
    return { nuevas, n: recetas.length, pvs: new Set(recetas.filter(r => r.pv).map(r => r.pv)).size, cant: r1 && r1.ingredientes[0].cantidad };
  });
  chk('★ 7 · Importar 3 recetas existentes y 1 nueva: solo la nueva se inserta (43), ninguna se repite', JSON.stringify(imp.nuevas) === '["PVB209999"]' && imp.n === 43 && imp.pvs === 41, JSON.stringify(imp));
  chk('…y la existente se actualiza en su lugar (cantidad del Excel)', imp.cant === 2, String(imp.cant));
  await p.evaluate(() => { recetarioImportView = 'lista'; _recetarioImportResultado = null; renderTab(); });
  const guard = await p.evaluate(() => {
    _db = { collection: () => ({ doc: () => ({}) }) }; _recetarioNubeRecibida = false; window.__avisos = [];
    let abrio = false; const inp = document.getElementById('fileInputRecetario'); const o = inp.click; inp.click = () => { abrio = true; };
    recetarioImportarExcel(); inp.click = o;
    const r = { abrio, aviso: window.__avisos.join(' | ') }; return r;
  });
  chk('★ Causa cerrada: mientras no llega el recetario de la nube, «Importar» no abre el archivo y lo explica', !guard.abrio && /Espera a que se cargue el recetario de la nube/.test(guard.aviso), JSON.stringify(guard));

  // ═══ 6 y 5 · Publicar y recibir ═══
  const pub = await p.evaluate(async () => {
    let subido = null;
    _db = { collection: () => ({ doc: () => ({ set: async (d) => { subido = JSON.parse(JSON.stringify(d)); } }) }) };
    crearNotificacion = async () => {};
    recetas.push(JSON.parse(JSON.stringify(Object.assign({}, recetas.find(r => r.pv === 'PVB201010'), { id: 'rec_copia_tardia', creadoEn: 1799000000000 }))));
    await publicarRecetarioFirestore();
    const pvs = subido.recetas.filter(r => r.pv).map(r => r.pv);
    const res = { n: subido.recetas.length, unicos: new Set(pvs).size === pvs.length, ver: localStorage.getItem('inventarioApp_recetarioVersion') === String(subido.version), aviso: localStorage.getItem('inventarioApp_recetasUnificadas') };
    // la nube todavía duplicada (un dispositivo viejo publicó): llega con versión más nueva
    const doble = subido.recetas.concat(subido.recetas.filter(r => r.pv).map(r => Object.assign({}, r, { id: r.id + '_x', creadoEn: 1799999999999 })));
    _aplicarSnapshotRecetario({ exists: true, data: () => ({ recetas: doble, version: subido.version + 10 }) }, 'prueba');
    res.trasRecibir = recetas.length; res.dobleLlegó = doble.length;
    _aplicarSnapshotRecetario({ exists: true, data: () => ({ recetas: doble, version: subido.version + 20 }) }, 'prueba');
    res.trasRecibir2 = recetas.length; res.aviso2 = localStorage.getItem('inventarioApp_recetasUnificadas');
    _db = null;
    return res;
  });
  chk('★ 6 · Publicar sube 43 recetas sin PV repetido (aunque en memoria apareció una copia tardía) y recuerda su versión', pub.n === 43 && pub.unicos && pub.ver && pub.aviso === null, JSON.stringify(pub));
  chk('★ 5 · Recibir de la nube una lista duplicada (84) no las regresa: siguen 43', pub.dobleLlegó === 84 && pub.trasRecibir === 43, JSON.stringify(pub));
  chk('Recibirla otra vez tampoco, y el aviso cuenta las copias una sola vez (41, no 82)', pub.trasRecibir2 === 43 && pub.aviso2 === '41', JSON.stringify(pub));

  // ═══ 10 · Anchos y temas ═══
  const medidas = [];
  for (const [w, h] of [[360, 780], [412, 915], [1366, 768], [1920, 1080]]) {
    for (const tema of ['light', 'dark']) {
      await p.setViewportSize({ width: w, height: h });
      await p.evaluate((t) => { document.documentElement.setAttribute('data-theme', t); recetarioView = 'lista'; renderTab(); }, tema);
      await p.waitForTimeout(150);
      const v = await vista();
      const m = await p.evaluate(() => {
        const cards = [...document.querySelectorAll('#tabContent .rec-card')];
        return { desborde: document.documentElement.scrollWidth > innerWidth + 1,
          fuera: cards.filter(c => c.getBoundingClientRect().right > innerWidth + 1).length,
          encimados: cards.filter(c => { const n = c.querySelector('.rec-card__nom'); return n && n.scrollHeight > n.clientHeight + 2 && getComputedStyle(n).overflow === 'hidden' && !/ellipsis/.test(getComputedStyle(n).textOverflow) && getComputedStyle(n).webkitLineClamp === 'none'; }).length,
          minFuente: Math.min(...cards.slice(0, 10).map(c => parseFloat(getComputedStyle(c.querySelector('.rec-card__nom') || c).fontSize))) };
      });
      medidas.push({ w, tema, n: v.n, u: v.unicos, ids: v.ids.slice().sort().join(','), ...m });
      if (w === 360 || w === 1920) await p.screenshot({ path: require('path').join(require('os').tmpdir(), 'v566-recetario-' + w + '-' + tema + '.png') });
    }
  }
  const base = medidas[0].ids;
  chk('★ 10 · 360, 412, 1366 y 1920 px, claro y oscuro: las mismas 43 tarjetas, sin repetir', medidas.every(m => m.n === 43 && m.u === 43 && m.ids === base), JSON.stringify(medidas.map(m => [m.w, m.tema, m.n, m.u])));
  chk('Sin desborde horizontal, sin tarjetas fuera de pantalla ni nombres cortados; letra ≥ 12 px', medidas.every(m => !m.desborde && m.fuera === 0 && m.encimados === 0 && m.minFuente >= 12), JSON.stringify(medidas.map(m => [m.w, m.tema, m.desborde, m.fuera, m.encimados, m.minFuente])));
  await p.setViewportSize({ width: 360, height: 780 });

  // ═══ Otras ventanas ═══
  const otras = await p.evaluate(() => { const r = {}; ['inicio', 'productos', 'compras', 'ventas', 'pedido_sugerido', 'inventario'].forEach(t => { try { activeTab = t; renderTab(); r[t] = document.getElementById('tabContent').innerText.length > 0; } catch (e) { r[t] = String(e); } }); activeTab = 'recetario'; renderTab(); return r; });
  chk('Las otras ventanas siguen pintando (Inicio, Productos, Compras, Ventas, Pedido sugerido, Inventario)', Object.values(otras).every(x => x === true), JSON.stringify(otras));

  // ═══ 11 · Sin conexión ═══
  await p.evaluate(() => saveToLocalStorage()); await p.waitForTimeout(400);
  await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1000);
  await ctx.setOffline(true);
  await p.reload({ waitUntil: 'load' }).catch(() => {}); await p.waitForTimeout(1500);
  await entrar().catch(() => {});
  const off = await vista().catch(e => ({ e: String(e) }));
  chk('★ 11 · Sin conexión la app abre y el Recetario muestra las mismas 43, una vez cada una', off.n === 43 && off.unicos === 43, JSON.stringify({ n: off.n, e: off.e }));
  await ctx.setOffline(false);

  chk('Sin errores de JavaScript', errs.length === 0, errs.join(' | '));
  await nav.close();
  const fallos = C.filter(c => !c.ok);
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + String(c.d).slice(0, 600))));
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
  process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

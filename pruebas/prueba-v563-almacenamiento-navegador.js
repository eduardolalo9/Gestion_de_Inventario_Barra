// v5.63 — Almacenamiento local: el «99 %» del HONOR, reproducido con datos FICTICIOS del mismo tamaño, y su solución.
// Chromium real (mismo motor que el Chrome de Android). Sin Firebase (red bloqueada): solo el dispositivo.
//   · el límite real de localStorage (5,242,880 caracteres) frente a la fórmula vieja (2 bytes/carácter contra 5 MB);
//   · actualización desde la 5.62: recetas y compras siguen íntegras, la copia de localStorage se quita SOLO tras verificar
//     IndexedDB, y al arrancar por las tres rutas (IDB primario, LS más reciente, IDB viejo) no se pierde nada;
//   · sin IndexedDB disponible, localStorage vuelve a guardar la copia (nunca queda sin ninguna);
//   · respaldos internos grandes en IndexedDB y restaurables; el aviso solo con riesgo real; la pantalla «Almacenamiento»;
//   · cambios pendientes de sincronizar se conservan; el Service Worker deja una sola caché y abre sin conexión.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const URL = 'http://127.0.0.1:' + PUERTO + '/index.html';

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  const ctx = await nav.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const avisos = () => p.evaluate(() => window.__avisos || []);
  await p.addInitScript(() => { window.__avisos = []; const t = setInterval(() => { if (typeof showNotification === 'function' && !showNotification.__espia) { const o = showNotification; window.showNotification = function(m, op) { window.__avisos.push(String(m)); return o(m, op); }; window.showNotification.__espia = true; clearInterval(t); } }, 5); });
  const cargar = async () => { await p.goto(URL, { waitUntil: 'load' }); await p.waitForFunction(() => typeof _idb !== 'undefined' && _idb !== null && typeof saveToLocalStorage === 'function', null, { timeout: 15000 }); await p.waitForTimeout(700); };
  await cargar();

  // ═══ 1 · El límite REAL de localStorage en Chromium ═══
  const cuota = await p.evaluate(() => {
    const respaldo = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); respaldo[k] = localStorage.getItem(k); }
    localStorage.clear(); const b = 'a'.repeat(100000); let n = 0; try { for (;; n++) localStorage.setItem('k' + n, b); } catch (e) {}
    for (let t = 50000; t >= 1; t = Math.floor(t / 2)) { try { localStorage.setItem('z' + t, 'a'.repeat(t)); } catch (e) {} }
    let c = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); c += k.length + localStorage.getItem(k).length; }
    localStorage.clear(); Object.keys(respaldo).forEach(k => localStorage.setItem(k, respaldo[k]));
    return { c, cap: LS_CAPACIDAD_CARACTERES, formulaVieja: Math.round(c * 2 / (5 * 1024 * 1024) * 100) };
  });
  chk('★ Chromium admite 5,242,880 caracteres en localStorage y la app usa ESE límite (la fórmula vieja daba 200 % con el almacén lleno)', cuota.c >= 5242870 && cuota.c <= 5242880 && cuota.cap === 5242880 && cuota.formulaVieja === 200, JSON.stringify(cuota));

  // ═══ 2 · Estado de la 5.62 en el teléfono: recetas ≈ 1.07 M y compras ≈ 0.3 M caracteres, en IndexedDB Y en localStorage ═══
  const sembrado = await p.evaluate(async () => {
    const ing = (i) => Array.from({ length: 9 }, (_, j) => ({ productoId: 'PRD-' + ((i * 7 + j) % 431), cantidad: 1.5 + j, uom: j % 2 ? 'oz' : 'ml' }));
    const R = []; let i = 0;
    while (JSON.stringify(R).length < 1070000) { R.push({ id: 'RC' + i, pv: 'PV' + (1000 + i), nombre: 'COCTEL FICTICIO NÚMERO ' + i + ' DE LA CARTA', categoria: 'COCTELERÍA', activa: true, ingredientes: ing(i), metodo: '', cristaleria: '', hielo: '', decoracion: '', _v: 1, creadoPor: 'u1', creadoEn: 1764300000000 + i, actualizadoPor: 'u1', actualizadoEn: 1764300000000 + i }); i++; }
    const CO = []; let j = 0;
    while (JSON.stringify(CO).length < 300000) { CO.push({ id: 'CMP' + j, folio: 1000 + j, proveedor: 'PROVEEDOR FICTICIO ' + (j % 12), fecha: '2026-11-' + String(1 + j % 28).padStart(2, '0'), lineas: [{ productoId: 'PRD-' + (j % 431), cantidad: 6, costo: 189.5 }, { productoId: 'PRD-' + ((j + 3) % 431), cantidad: 2, costo: 77 }], total: 1291 }); j++; }
    const P = Array.from({ length: 431 }, (_, k) => ({ id: 'PRD-' + k, name: 'PRODUCTO FICTICIO ' + k, group: 'G' + (k % 9), unit: 'PZA', conversion: 1, stockByArea: { almacen: k % 7 } }));
    products = P; recetas = R; compras = CO; movimientos = []; ventas = []; ventasPeriodos = [];
    myAuditoriaConteo = { 'PRD-1': { almacen: { enteras: 4, abiertas: [] } } };
    await _idbSaveAll();
    // localStorage como lo dejaba la 5.62: las MISMAS colecciones otra vez
    localStorage.setItem('inventarioApp_products', JSON.stringify(P)); localStorage.setItem('inventarioApp_recetas', JSON.stringify(R));
    localStorage.setItem('inventarioApp_compras', JSON.stringify(CO)); localStorage.setItem('inventarioApp_movimientos', '[]');
    localStorage.setItem('inventarioApp_myAuditoriaConteo', JSON.stringify(myAuditoriaConteo));
    // dos respaldos internos viejos y relleno de otras claves, hasta el tamaño que mostraba el aviso
    localStorage.setItem('inventarioApp_backup_viejo1', JSON.stringify({ etiqueta: 'viejo1', ts: 1, products: P.slice(0, 200) }));
    localStorage.setItem('inventarioApp_changeLog', JSON.stringify(Array.from({ length: 2500 }, (_, k) => ({ k, det: 'cambio ficticio número ' + k + ' con detalle' }))));
    localStorage.setItem('inventarioApp_syncQueue', JSON.stringify([{ id: 'ev-pend-1', tipo: 'conteo', estado: 'pendiente', ts: Date.now() }]));
    localStorage.setItem('inventarioApp_inventories', JSON.stringify(Array.from({ length: 2650 }, (_, k) => ({ id: 'INV' + k, fecha: '2026-10-01', notas: 'historial ficticio de inventario número ' + k, lineas: Array.from({ length: 12 }, (_, q) => ({ p: 'PRD-' + q, n: q })) }))));
    localStorage.setItem('inventarioApp_lastModified', String(Date.now() - 5000));
    let c = 0; for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); c += key.length + localStorage.getItem(key).length; }
    return { nRecetas: R.length, nCompras: CO.length, textoRecetas: JSON.stringify(R).length, textoCompras: JSON.stringify(CO).length, caracteres: c, viejo: Math.round(c * 2 / (5 * 1024 * 1024) * 100), real: Math.round(c / 5242880 * 100),
      kbViejoRecetas: Math.round((('inventarioApp_recetas').length + JSON.stringify(R).length) * 2 / 1024) };
  });
  chk('★ Reproducido el aviso del HONOR: con la fórmula vieja las recetas «pesan» ' + sembrado.kbViejoRecetas + ' KB y el total da ' + sembrado.viejo + ' % — el uso REAL es ' + sembrado.real + ' %', sembrado.viejo >= 90 && sembrado.real <= 55 && sembrado.kbViejoRecetas > 2000, JSON.stringify(sembrado));
  const firma = await p.evaluate(() => ({ r: JSON.stringify(recetas), c: JSON.stringify(compras) }));

  // ═══ 3 · Actualización: primer guardado de la 5.63 ═══
  await p.evaluate(() => { window.__avisos = []; _lsQuotaWarned = false; saveToLocalStorage(); });
  await p.evaluate(() => _verificandoMovidas);
  const tras = await p.evaluate(async () => {
    const r = await _idbGet('recetas'), c = await _idbGet('compras');
    let ch = 0; for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); ch += key.length + localStorage.getItem(key).length; }
    return { ligero: _lsLigero, lsRecetas: localStorage.getItem('inventarioApp_recetas'), lsCompras: localStorage.getItem('inventarioApp_compras'), idbR: JSON.stringify(r), idbC: JSON.stringify(c), ch, real: Math.round(ch / 5242880 * 100),
      productosLs: !!localStorage.getItem('inventarioApp_products'), conteoLs: !!localStorage.getItem('inventarioApp_myAuditoriaConteo'), cola: localStorage.getItem('inventarioApp_syncQueue') };
  });
  chk('★ IndexedDB tiene las recetas y las compras IDÉNTICAS (texto JSON completo) a las que había', tras.idbR === firma.r && tras.idbC === firma.c);
  chk('★ Solo después de verificarlo se quitó la copia duplicada de recetas y compras en localStorage', tras.ligero === true && tras.lsRecetas === null && tras.lsCompras === null, JSON.stringify({ ligero: tras.ligero }));
  chk('Lo crítico sigue también en localStorage: catálogo, conteo propio y cola de pendientes', tras.productosLs && tras.conteoLs && /ev-pend-1/.test(tras.cola));
  chk('★ El uso real de localStorage baja (de ' + sembrado.real + ' % a ' + tras.real + ' %)', tras.real < sembrado.real - 15, sembrado.real + ' → ' + tras.real);
  chk('★ Ningún aviso de almacenamiento: no había riesgo real', !(await avisos()).some(a => /Almacenamiento|almacenamiento|respaldo local del navegador/.test(a)), JSON.stringify(await avisos()));

  // ═══ 4 · Arranque por las tres rutas: nada se pierde ═══
  const comprobar = () => p.evaluate((f) => ({ r: JSON.stringify(recetas) === f.r, c: JSON.stringify(compras) === f.c, nR: recetas.length, conteo: !!(myAuditoriaConteo['PRD-1'] && myAuditoriaConteo['PRD-1'].almacen.enteras === 4),
      cola: (typeof _syncQueue !== 'undefined' ? _syncQueue : []).some(e => e.id === 'ev-pend-1') }), firma);
  // 4a · localStorage más reciente que IndexedDB (lo normal tras un guardado: su marca se escribe después)
  await p.evaluate(() => localStorage.setItem('inventarioApp_lastModified', String(Date.now() + 60000)));
  await cargar(); const a1 = await comprobar();
  chk('★ Arranque «localStorage más reciente»: recetas y compras se toman de IndexedDB y llegan íntegras', a1.r && a1.c && a1.conteo, JSON.stringify(a1));
  chk('★ La cola de cambios pendientes de sincronizar sigue ahí tras reiniciar', a1.cola, JSON.stringify(a1));
  const a1idb = await p.evaluate(async (f) => JSON.stringify(await _idbGet('recetas')) === f.r, firma);
  chk('★ …y el guardado de arranque no pisó IndexedDB con una lista vacía', a1idb);
  // 4b · IndexedDB primario
  await p.evaluate(async () => { localStorage.setItem('inventarioApp_lastModified', '1'); });
  await cargar(); const a2 = await comprobar();
  chk('Arranque «IndexedDB primario»: recetas y compras íntegras', a2.r && a2.c && a2.conteo, JSON.stringify(a2));
  // 4c · IndexedDB de más de 60 días (la app no lo usa como fuente principal) y localStorage sin copia
  await p.evaluate(async () => { await _idbSet('_savedAt', Date.now() - 70 * 86400000); localStorage.setItem('inventarioApp_lastModified', '1'); });
  await cargar(); const a3 = await comprobar();
  chk('★ Arranque con IndexedDB viejo (> 60 días): recetas y compras se recuperan igual de IndexedDB', a3.r && a3.c, JSON.stringify(a3));
  await p.evaluate(async () => { saveToLocalStorage(); await _verificandoMovidas; });

  // ═══ 5 · Sin IndexedDB: localStorage vuelve a tener la copia (nunca queda sin ninguna) ═══
  const sinIdb = await p.evaluate(async (f) => { const g = _idb; _idb = null; saveToLocalStorage(); await _verificandoMovidas; const r = { ligero: _lsLigero, r: localStorage.getItem('inventarioApp_recetas') === f.r, c: localStorage.getItem('inventarioApp_compras') === f.c }; _idb = g; saveToLocalStorage(); await _verificandoMovidas; r.vuelve = _lsLigero && localStorage.getItem('inventarioApp_recetas') === null; return r; }, firma);
  chk('★ Si IndexedDB no está disponible, recetas y compras se vuelven a guardar en localStorage (copia completa)', !sinIdb.ligero && sinIdb.r && sinIdb.c, JSON.stringify(sinIdb));
  chk('Al volver IndexedDB, se verifica otra vez y solo entonces se quita la copia', sinIdb.vuelve, JSON.stringify(sinIdb));
  const cambio = await p.evaluate(async () => { recetas.push({ id: 'RC-NUEVA', nombre: 'RECETA NUEVA FICTICIA', ingredientes: [] }); saveToLocalStorage(); await _verificandoMovidas; const i = await _idbGet('recetas'); return { idb: i.some(x => x.id === 'RC-NUEVA'), ls: localStorage.getItem('inventarioApp_recetas') }; });
  chk('Una receta nueva llega a IndexedDB (verificada) sin volver a duplicarse en localStorage', cambio.idb && cambio.ls === null, JSON.stringify({ idb: cambio.idb }));

  // ═══ 6 · Respaldos internos ═══
  const bk = await p.evaluate(async () => { const k = _crearBackupNombrado('pre_importacion_recetario_prueba'); await new Promise(r => setTimeout(r, 400)); const l = await listarBackupsTodos(); const b = l.find(x => x.key === k); return { k, enLs: !!localStorage.getItem(k), b }; });
  chk('★ El respaldo «antes de importar» con el recetario completo YA NO se borra al crearse: queda en IndexedDB con sus recetas', bk.b && bk.b.origen === 'IndexedDB' && bk.b.recetas === JSON.parse(firma.r).length + 1 && !bk.enLs, JSON.stringify(bk));
  const rest = await p.evaluate(async (k) => { currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.roleId = 'ADMIN'; _authzState.permissions = new Set(['*']); _authzState.overrides = {}; window.showConfirm = function(m, cb) { cb(); }; const antes = recetas.length; recetas = []; restaurarBackup(k); await new Promise(r => setTimeout(r, 500)); return { antes, despues: recetas.length }; }, bk.k);
  chk('★ Ese respaldo se restaura desde IndexedDB (recetas vaciadas a propósito → vuelven)', rest.despues === rest.antes && rest.antes > 600, JSON.stringify(rest));

  // ═══ 7 · El aviso: solo con riesgo REAL ═══
  const tot = () => { let c = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); c += k.length + localStorage.getItem(k).length; } return c; };
  // 7a · al 78 % real: sin aviso
  const av78 = await p.evaluate(async (tot) => { const t = eval(tot); _liberarEspacioEmergencia(); window.__avisos = []; _lsQuotaWarned = false; localStorage.setItem('otroRelleno', 'x'.repeat(Math.floor(5242880 * 0.78) - t())); saveToLocalStorage(); await _verificandoMovidas; const a = window.__avisos.slice(); localStorage.removeItem('otroRelleno'); return a; }, '(' + tot + ')');
  chk('Al 78 % REAL no avisa (no hay riesgo todavía)', !av78.some(a => /respaldo local del navegador/.test(a)), JSON.stringify(av78));
  // 7b · al 86 % real (medido después de liberar lo seguro): sí avisa
  const av = await p.evaluate(async (tot) => { const t = eval(tot); _liberarEspacioEmergencia(); window.__avisos = []; _lsQuotaWarned = false; localStorage.setItem('otroRelleno', 'x'.repeat(Math.floor(5242880 * 0.86) - t())); saveToLocalStorage(); await _verificandoMovidas; const a = window.__avisos.slice(); localStorage.removeItem('otroRelleno'); return a; }, '(' + tot + ')');
  const avAlm = av.find(a => /respaldo local del navegador/.test(a)) || '';
  chk('★ Con localStorage al 86 % REAL sí avisa: porcentaje real, límite, qué ocupa (aunque sea de otra app del mismo sitio) y que no se borre nada', /al 8[5-7] % de su límite de 5 MB/.test(avAlm) && avAlm.indexOf('otros datos del sitio («otroRelleno»)') !== -1 && /no borres nada/.test(avAlm) && /Almacenamiento/.test(avAlm), avAlm || JSON.stringify(av));

  // ═══ 8 · estadoAlmacenamiento() y la pantalla ═══
  const est = await p.evaluate(async () => { const e = await estadoAlmacenamiento(); let c = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); c += k.length + localStorage.getItem(k).length; } return { e, c }; });
  chk('★ estadoAlmacenamiento(): localStorage en caracteres exactos, cuota y uso del navegador (navigator.storage.estimate), desglose y cachés', est.e.localStorage.caracteres === est.c && est.e.localStorage.capacidad === 5242880 && est.e.origen && est.e.origen.cuota > 0 && est.e.desglose && typeof est.e.desglose.indexedDB === 'number' && est.e.cacheApp && est.e.pendientes.cola >= 1, JSON.stringify(est.e).slice(0, 400));
  await p.evaluate(() => { document.getElementById('authLoadingScreen').classList.add('auth-hidden'); document.getElementById('loginScreen').classList.add('auth-hidden'); document.getElementById('appWrapper').classList.add('auth-visible'); abrirAlmacenamiento(); });
  await p.waitForFunction(() => !/Midiendo/.test(document.getElementById('almCuerpo').textContent), null, { timeout: 5000 });
  const ui = await p.evaluate(() => { const c = document.getElementById('almCuerpo'); const t = c.textContent; return { t, estado: (c.querySelector('[data-alm-estado]') || {}).dataset, desborde: document.documentElement.scrollWidth > innerWidth + 1, cortes: [...c.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').length, min: Math.min(...[...c.querySelectorAll('*')].filter(e => e.textContent.trim()).map(e => parseFloat(getComputedStyle(e).fontSize))) }; });
  chk('★ La pantalla «Almacenamiento» distingue base principal, respaldo secundario (de 5 MB), caché, cuota del navegador y sincronización', /Almacenamiento normal/.test(ui.t) && /Base principal \(IndexedDB\)/.test(ui.t) && /de 5 MB/.test(ui.t) && /caché/.test(ui.t) && /Usado \/ permitido/.test(ui.t) && /Cambios pendientes de subir[1-9]/.test(ui.t) && ui.estado && ui.estado.almEstado === 'normal', ui.t.slice(0, 600));
  chk('La pantalla no se sale ni corta texto a 360 px y no usa letra menor de 12 px', !ui.desborde && ui.cortes === 0 && ui.min >= 12, JSON.stringify({ desborde: ui.desborde, cortes: ui.cortes, min: ui.min }));
  await p.keyboard.press('Escape');
  chk('Escape la cierra', await p.evaluate(() => document.getElementById('almOverlay').classList.contains('hidden')));

  // ═══ 9 · Service Worker: una sola caché y abre sin conexión ═══
  await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1200);
  const cachesSw = await p.evaluate(async () => (await caches.keys()));
  chk('★ Las actualizaciones no acumulan cachés: hay una sola, la de esta versión', cachesSw.length === 1 && /^barinventory-v5\.(6[3-9]|[7-9]\d|\d{3,})/.test(cachesSw[0]), JSON.stringify(cachesSw));
  await ctx.setOffline(true);
  await p.reload({ waitUntil: 'load' }).catch(() => {}); await p.waitForTimeout(1500);
  const off = await p.evaluate(async (f) => { try { await new Promise(r => setTimeout(r, 300)); return { carga: typeof saveToLocalStorage === 'function', r: typeof recetas !== 'undefined' && recetas.length > 600 }; } catch (e) { return { e: String(e) }; } }, firma);
  chk('★ Sin conexión la app abre (Service Worker) y las recetas están disponibles desde el dispositivo', off.carga && off.r, JSON.stringify(off));
  await ctx.setOffline(false);

  chk('Sin errores de JavaScript', errs.length === 0, errs.join(' | '));
  await nav.close();
  const fallos = C.filter(c => !c.ok);
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + String(c.d).slice(0, 500))));
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
  process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

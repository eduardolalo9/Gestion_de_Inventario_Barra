// v5.62 (A1) — Captura del conteo: pie FIJO (total + «Siguiente:» + Guardar), teclado en pantalla, Enter entre campos y
// cambio de área dentro del conteo. Chromium real a 360×640 (teléfono) y 1366×768 (PC), oscuro y claro, datos ficticios.
// Lo que NO debe cambiar (qué se guarda, el orden del «siguiente», validaciones) lo siguen fijando prueba-inicio-conteo*.js.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

const MONTAR = () => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.roleId = 'ADMIN'; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
  products = [
    { id: 'DJ7', name: 'DON JULIO 70', group: 'TEQUILA', unit: 'PZA', stockMinimo: 4, conversion: 700, capacidadMl: 700, pesoBotellaLlenaOz: 53.65, conteoOzHabilitado: true, precio: 1480, stockByArea: { almacen: 1 } },
    { id: 'ACE', name: 'ACEITUNA SIN HUESO', group: 'ABARROTES', unit: 'KGS', stockMinimo: 3, conversion: 1, precio: 180, stockByArea: { almacen: 1.7 } },
    { id: 'LYC', name: 'LYCHEES EN ALMIBAR CON UN NOMBRE MUY LARGO PARA PROBAR QUE NO SE CORTA EN EL PIE', group: 'FRUTA', unit: 'LATA', stockMinimo: 2, conversion: 1, precio: 60, stockByArea: {} },
    { id: 'LIM', name: 'LIMON CON SEMILLA', group: 'FRUTA Y VERDURA', unit: 'KGS', stockMinimo: 5, conversion: 1, precio: 32, stockByArea: { almacen: 8.5 } }];
  _auditoriaSessionId = 'S1'; _inventarioActivoCarga = 'ok';
  _inventarioActivo = { numero: 1001, estado: 'SINCRONIZADO', fechaCreacion: Date.now(), creadoPorNombre: 'Prueba', creadoPorRol: 'ADMIN', fechaRecuento: '2026-11-28', semanaId: '2026-11-23', warehousesSnapshot: ['almacen', 'barra1', 'barra2'] };
  myAuditoriaConteo = { ACE: { barra2: { enteras: 1.7, abiertas: [] }, almacen: { enteras: 2, abiertas: [] } }, LIM: { barra2: { enteras: 8.5, abiertas: [] } } }; auditoriaConteo = myAuditoriaConteo;
  allUsersAuditoria = { u1: { conteo: { ACE: {}, LIM: {} } } };
  auditoriaStatus = { almacen: 'completada', barra1: 'pendiente', barra2: 'pendiente' };
  cart = []; orders = [];
  window.__real = window.__real || window.showConfirm; window.showConfirm = function (m, cb) { cb(); };
  window.showNotification = function (m) { (window.__avisos = window.__avisos || []).push(String(m)); };
  activeTab = 'inventario'; auditoriaView = 'counting'; auditoriaAreaActiva = 'barra2'; isAuditoriaMode = true; selectedArea = 'barra2'; renderTab();
};
const contraste = (sel) => {
  const el = document.querySelector(sel); if (!el) return null;
  const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const cadena = []; for (let e = el; e; e = e.parentElement) cadena.push(e);
  let base = rgb(getComputedStyle(document.documentElement).backgroundColor); if (base.length < 3 || (base.length === 4 && base[3] === 0)) base = [255, 255, 255]; base = base.slice(0, 3);
  for (let i = cadena.length - 1; i >= 0; i--) { const c = rgb(getComputedStyle(cadena[i]).backgroundColor); if (c.length < 3) continue; const a = c.length === 4 ? c[3] : 1; if (a > 0) base = [0, 1, 2].map(k => c[k] * a + base[k] * (1 - a)); }
  const fg = rgb(getComputedStyle(el).color).slice(0, 3); const A = lum(fg), B = lum(base);
  return +((Math.max(A, B) + .05) / (Math.min(A, B) + .05)).toFixed(2);
};

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const [w, h] of [[360, 640], [1366, 768]]) {
    const tag = w + 'px';
    const p = await (await nav.newContext({ viewport: { width: w, height: h }, hasTouch: w < 800 })).newPage();
    const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(800);
    await p.evaluate('(' + MONTAR.toString() + ')()'); await p.waitForTimeout(300);

    // ═══ 1 · Cambio de área dentro del conteo ═══
    const ar = await p.evaluate(() => { const bs = [...document.querySelectorAll('.cnt-areas .cnt-areas__btn')];
      return { n: bs.length, nombres: bs.map(b => b.querySelector('.cnt-areas__nom').textContent), actual: bs.findIndex(b => b.getAttribute('aria-current') === 'true'),
        cifras: bs.map(b => b.querySelector('.cnt-areas__n').textContent.trim()), alto: Math.min(...bs.map(b => b.getBoundingClientRect().height)), fs: Math.min(...bs.map(b => parseFloat(getComputedStyle(b.querySelector('.cnt-areas__n')).fontSize))),
        desborde: document.documentElement.scrollWidth > innerWidth + 1, cortes: bs.filter(b => b.scrollWidth > b.clientWidth + 1).length }; });
    chk(tag + ' · ★ El conteo muestra las 3 áreas con sus nombres reales y el área actual marcada', ar.n === 3 && ar.nombres.join('|') === 'Almacén|Barra Restaurante|Barra Bar' && ar.actual === 2, JSON.stringify(ar));
    chk(tag + ' · Cada área dice cuántos productos lleva capturados (Almacén 1/4, Barra Bar 2/4) y marca la completada', /1\/4/.test(ar.cifras[0]) && ar.cifras[2] === '2/4', JSON.stringify(ar.cifras));
    chk(tag + ' · Botones de área ≥ 44 px, texto ≥ 12 px, sin cortes ni desborde horizontal', ar.alto >= 44 && ar.fs >= 12 && ar.cortes === 0 && !ar.desborde, JSON.stringify(ar));
    const antes = await p.evaluate(() => JSON.stringify(myAuditoriaConteo));
    await p.click('.cnt-areas__btn >> nth=1'); await p.waitForTimeout(250);
    const tras = await p.evaluate(() => ({ area: auditoriaAreaActiva, actual: document.querySelector('.cnt-areas__btn[aria-current="true"] .cnt-areas__nom').textContent, datos: JSON.stringify(myAuditoriaConteo) }));
    chk(tag + ' · ★ Tocar «Barra Restaurante» entra a esa área (misma entrada que el panel) y NO cambia ningún conteo', tras.area === 'barra1' && tras.actual === 'Barra Restaurante' && tras.datos === antes, JSON.stringify(tras));
    await p.click('.cnt-areas__btn >> nth=2'); await p.waitForTimeout(250);
    chk(tag + ' · Volver a «Barra Bar» conserva lo capturado (2/4)', await p.evaluate(() => auditoriaAreaActiva === 'barra2' && document.querySelectorAll('.cnt-areas__btn')[2].querySelector('.cnt-areas__n').textContent.trim() === '2/4'));

    // ═══ v5.92 · Aviso al cambiar de almacén (con el showConfirm REAL) ═══
    const aviso = () => p.evaluate(() => { const o = document.getElementById('_confirmOverlay'); return o ? o.innerText.replace(/\s+/g, ' ') : ''; });
    await p.evaluate(() => { window.__sc = window.showConfirm; window.showConfirm = window.__real; });
    await p.click('.cnt-areas__btn >> nth=1'); await p.waitForTimeout(200);
    const t1 = await aviso();
    chk(tag + ' · ★ Cambiar de almacén pregunta antes, con destino, avance y botones claros', /¿Cambiar a Barra Restaurante\?/.test(t1) && /Llevas 2 de 4 en Barra Bar/.test(t1) && /Seguir en Barra Bar/.test(t1) && /Cambiar a Barra Restaurante/.test(t1), t1);
    await p.click('#_cfmCancel'); await p.waitForTimeout(150);
    chk(tag + ' · ★ «Seguir en…» no cambia de área', await p.evaluate(() => auditoriaAreaActiva === 'barra2') && (await aviso()) === '');
    await p.click('.cnt-areas__btn >> nth=1'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    chk(tag + ' · Escape tampoco cambia de área', await p.evaluate(() => auditoriaAreaActiva === 'barra2') && (await aviso()) === '');
    await p.click('.cnt-areas__btn >> nth=1'); await p.click('#_cfmOk'); await p.waitForTimeout(250);
    chk(tag + ' · ★ Confirmar sí cambia de área', await p.evaluate(() => auditoriaAreaActiva === 'barra1'));
    await p.click('.cnt-areas__btn >> nth=2'); await p.click('#_cfmOk'); await p.waitForTimeout(250);
    await p.evaluate(() => { window.__avisos = []; _authzState.roleId = 'BARTENDER'; _authzState.permissions = new Set(['inventory.read', 'inventory.count']); myAuditoriaStatus = { almacen: 'completada' }; conteoCambiarArea('almacen'); });
    chk(tag + ' · ★ Área bloqueada: avisa el bloqueo sin preguntar primero', (await aviso()) === '' && await p.evaluate(() => auditoriaAreaActiva === 'barra2' && !isAdmin() && /completada/.test((window.__avisos || []).join(' '))));
    await p.evaluate(() => { _authzState.roleId = 'ADMIN'; _authzState.permissions = new Set(['*']); myAuditoriaStatus = {}; window.showConfirm = window.__sc; renderTab(); });

    // ═══ 2 · Pie fijo: «Siguiente:» y el texto del botón ═══
    await p.evaluate(() => openInventarioModal('DJ7')); await p.waitForTimeout(300);
    const pie1 = await p.evaluate(() => ({ sig: document.getElementById('inv_siguiente').textContent, btn: document.getElementById('inv_guardarBtn').textContent.trim(), pos: getComputedStyle(document.getElementById('inv_pie')).position,
      fs: parseFloat(getComputedStyle(document.getElementById('inv_siguiente')).fontSize), hint: document.getElementById('inv_enteras').getAttribute('enterkeyhint') }));
    chk(tag + ' · ★ El pie dice «Siguiente: ACEITUNA SIN HUESO» y el botón «Guardar y siguiente»', pie1.sig === 'Siguiente: ACEITUNA SIN HUESO' && pie1.btn === 'Guardar y siguiente', JSON.stringify(pie1));
    chk(tag + ' · El pie es sticky y su texto mide ≥ 12 px', pie1.pos === 'sticky' && pie1.fs >= 12, JSON.stringify(pie1));
    await p.evaluate(() => { for (let i = 0; i < 5; i++) addAbiertaInModal(); });
    await p.evaluate(() => { document.querySelector('#inventarioModal .inv-modal').scrollTop = 0; }); await p.waitForTimeout(100);
    const vis = () => p.evaluate(() => { const caja = document.querySelector('#inventarioModal .inv-modal').getBoundingClientRect(); const r = id => document.getElementById(id).getBoundingClientRect();
      const dentro = (x) => x.top >= Math.max(0, caja.top) - 1 && x.bottom <= Math.min(innerHeight, caja.bottom) + 1;
      return { desborda: document.querySelector('#inventarioModal .inv-modal').scrollHeight > document.querySelector('#inventarioModal .inv-modal').clientHeight, total: dentro(r('inv_totalCard')), boton: dentro(r('inv_guardarBtn')), sig: dentro(r('inv_siguiente')) }; });
    const arriba = await vis();
    await p.evaluate(() => { const c = document.querySelector('#inventarioModal .inv-modal'); c.scrollTop = c.scrollHeight; }); await p.waitForTimeout(100);
    const abajo = await vis();
    chk(tag + ' · ★ Con 6 abiertas la hoja hace scroll, y arriba o abajo el total, «Siguiente:» y Guardar siguen a la vista', (w > 800 || arriba.desborda) && arriba.total && arriba.boton && arriba.sig && abajo.total && abajo.boton && abajo.sig, JSON.stringify({ arriba, abajo }));
    const hints = await p.evaluate(() => [...document.querySelectorAll('#inventarioModal input.inv-modal__num')].filter(x => x.offsetParent).map(x => x.getAttribute('enterkeyhint')));
    chk(tag + ' · enterkeyhint: «next» en cada campo y «done» en el último', hints.length === 7 && hints.slice(0, -1).every(x => x === 'next') && hints[6] === 'done', JSON.stringify(hints));

    // ═══ 3 · Teclado en pantalla (viewport visual simulado: el teclado ocupa 300 px) ═══
    if (w < 800) {
      await p.focus('#inv_abierta_5');
      const tec = await p.evaluate(() => { const r = _invAjustarTeclado({ height: 340, offsetTop: 0 }); const m = document.getElementById('inventarioModal'), caja = m.querySelector('.inv-modal').getBoundingClientRect();
        const b = document.getElementById('inv_guardarBtn').getBoundingClientRect(), t = document.getElementById('inv_totalCard').getBoundingClientRect(), pie = document.getElementById('inv_pie').getBoundingClientRect(), f = document.activeElement.getBoundingClientRect();
        return { r, clase: m.classList.contains('inv-modal--teclado'), cajaAbajo: caja.bottom, btnArriba: b.top, btnAbajo: b.bottom, totArriba: t.top, campoAbajo: f.bottom, campoArriba: f.top, pieArriba: pie.top, foco: document.activeElement.id }; });
      chk(tag + ' · ★ Con el teclado abierto la hoja cabe en el área visible (340 px): Guardar y el total no quedan detrás del teclado', tec.r && tec.clase && tec.cajaAbajo <= 341 && tec.btnAbajo <= 341 && tec.btnArriba >= 0 && tec.totArriba >= 0, JSON.stringify(tec));
      chk(tag + ' · ★ El campo enfocado queda visible ENCIMA del pie (no tapado por el total ni por el teclado)', tec.foco === 'inv_abierta_5' && tec.campoAbajo <= tec.pieArriba + 1 && tec.campoArriba >= 0, JSON.stringify(tec));
      const sin = await p.evaluate(() => { const r = _invAjustarTeclado({ height: 640, offsetTop: 0 }); const m = document.getElementById('inventarioModal'); return { r, clase: m.classList.contains('inv-modal--teclado'), mh: getComputedStyle(m.querySelector('.inv-modal')).maxHeight, top: m.style.top, pad: getComputedStyle(m).padding, enLinea: m.style.padding + m.querySelector('.inv-modal').style.maxHeight }; });
      chk(tag + ' · Al cerrar el teclado la hoja vuelve exactamente a su tamaño original', sin.r === false && !sin.clase && /^\d+(\.\d+)?px$/.test(sin.mh) && sin.top === '' && sin.pad === '12px',JSON.stringify(sin));
      await p.evaluate(() => _invAjustarTeclado({ height: 340, offsetTop: 0 }));
      await p.evaluate(() => closeInventarioModal());
      const cerr = await p.evaluate(() => { const m = document.getElementById('inventarioModal'); return { clase: m.classList.contains('inv-modal--teclado'), top: m.style.top, h: m.style.height }; });
      chk(tag + ' · Cerrar la hoja con el teclado abierto la devuelve a su sitio', !cerr.clase && cerr.top === '' && cerr.h === '', JSON.stringify(cerr));
      await p.evaluate(() => openInventarioModal('DJ7')); await p.waitForTimeout(250);
      await p.evaluate(() => { addAbiertaInModal(); });
    }

    // ═══ 4 · Enter pasa de campo y NUNCA guarda ═══
    const previo = await p.evaluate(() => JSON.stringify(myAuditoriaConteo.DJ7 || null));
    await p.focus('#inv_enteras'); await p.keyboard.type('3'); await p.keyboard.press('Enter');
    const e1 = await p.evaluate(() => document.activeElement && document.activeElement.id);
    const ultimo = await p.evaluate(() => { const c = [...document.querySelectorAll('#inventarioModal input.inv-modal__num')].filter(x => x.offsetParent); return c[c.length - 1].id; });
    await p.focus('#' + ultimo); await p.keyboard.press('Enter');
    const e2 = await p.evaluate(() => ({ foco: document.activeElement && document.activeElement.tagName, abierto: !document.getElementById('inventarioModal').classList.contains('hidden'), datos: JSON.stringify(myAuditoriaConteo.DJ7 || null), id: inventarioModalProductId }));
    chk(tag + ' · ★ Enter en «enteras» pasa a la primera abierta', e1 === 'inv_abierta_0', e1);
    chk(tag + ' · ★ Enter en el último campo cierra el teclado pero NO guarda ni salta de producto', e2.foco !== 'INPUT' && e2.abierto && e2.id === 'DJ7' && e2.datos === previo, JSON.stringify(e2));

    // ═══ 5 · Guardar y siguiente sigue igual; el pie se actualiza ═══
    await p.evaluate(() => { document.getElementById('inv_abiertasContainer').innerHTML = ''; renderAbiertaInput(0, 0, true); document.getElementById('inv_enteras').value = '4'; inventarioModalTotalVivo(); });
    await p.click('#inv_guardarBtn'); await p.waitForTimeout(450);
    const s2 = await p.evaluate(() => ({ g: myAuditoriaConteo.DJ7 && myAuditoriaConteo.DJ7.barra2, id: inventarioModalProductId, sig: document.getElementById('inv_siguiente').textContent }));
    chk(tag + ' · ★ «Guardar y siguiente» guarda (4 enteras) y abre ACEITUNA; el pie ahora anuncia el que sigue', s2.g && s2.g.enteras === 4 && s2.id === 'ACE' && /^Siguiente: /.test(s2.sig) && !/ACEITUNA/.test(s2.sig), JSON.stringify(s2));
    const largo = await p.evaluate(() => { closeInventarioModal(); openInventarioModal('ACE'); const s = document.getElementById('inv_siguiente'); return { txt: s.textContent, corta: s.scrollWidth > s.clientWidth + 1, desborde: document.documentElement.scrollWidth > innerWidth + 1 }; });
    chk(tag + ' · Un nombre largo en «Siguiente:» se lee completo (baja de línea, sin cortes ni desborde)', /NOMBRE MUY LARGO PARA PROBAR QUE NO SE CORTA EN EL PIE$/.test(largo.txt) && !largo.corta && !largo.desborde, JSON.stringify(largo));
    await p.evaluate(() => { closeInventarioModal(); openInventarioModal('LIM'); });
    const ult = await p.evaluate(() => ({ sig: document.getElementById('inv_siguiente').textContent, btn: document.getElementById('inv_guardarBtn').textContent.trim() }));
    chk(tag + ' · ★ En el último producto el pie lo dice y el botón es «Guardar» (ya no promete un siguiente)', ult.sig === 'Es el último de la lista: al guardar se cierra.' && ult.btn === 'Guardar', JSON.stringify(ult));
    await p.evaluate(() => { closeInventarioModal(); openInventarioModal('DJ7', { reconteo: { area: 'barra2', valor: { enteras: 1, abiertas: [] } } }); });
    const rc = await p.evaluate(() => ({ sig: document.getElementById('inv_siguiente').textContent, vis: getComputedStyle(document.getElementById('inv_siguiente')).display, btn: document.getElementById('inv_guardarBtn').textContent.trim() }));
    chk(tag + ' · En reconteo no hay «siguiente»: sin línea y botón «Guardar»', rc.sig === '' && rc.vis === 'none' && rc.btn === 'Guardar', JSON.stringify(rc));
    await p.evaluate(() => closeInventarioModal());

    // ═══ 6 · Contraste en los dos temas ═══
    for (const t of ['dark', 'light']) {
      await p.evaluate(t => document.documentElement.setAttribute('data-theme', t), t);
      await p.evaluate(() => openInventarioModal('DJ7')); await p.waitForTimeout(150);
      const c = await p.evaluate('(' + contraste.toString() + ')("#inv_siguiente")');
      const cb = await p.evaluate('(' + contraste.toString() + ')("#inv_siguiente b")');
      await p.evaluate(() => closeInventarioModal());
      const ca = await p.evaluate('(' + contraste.toString() + ')(".cnt-areas__btn--on .cnt-areas__nom")');
      const cn = await p.evaluate('(' + contraste.toString() + ')(".cnt-areas__btn:not(.cnt-areas__btn--on) .cnt-areas__nom")');
      chk(tag + ' · Tema ' + t + ': «Siguiente:» y los botones de área con contraste ≥ 4.5:1', [c, cb, ca, cn].every(x => x >= 4.5), JSON.stringify({ c, cb, ca, cn }));
    }
    // ═══ 7 · A6, A7 y C1 ═══
    const a6 = await p.evaluate(() => { const b = document.querySelector('.sbx__limpiar'); if (!b) return null; const r = b.getBoundingClientRect(), a = getComputedStyle(b, '::after'); return { w: r.width, alto: r.height + 2 * -parseFloat(a.top), ancho: r.width + 2 * -parseFloat(a.left), pos: a.position }; });
    chk(tag + ' · A6: el botón «limpiar» del buscador mide 30 px pero su área táctil llega a 44 px (::after)', a6 && a6.pos === 'absolute' && a6.alto >= 44 && a6.ancho >= 44, JSON.stringify(a6));
    await p.evaluate(() => { products = products.concat([5, 6, 7, 8, 9, 10].map(i => ({ id: 'X' + i, name: 'PRODUCTO ' + i, group: 'GRUPO LARGO NÚMERO ' + i, unit: 'PZA', conversion: 1, stockByArea: {} }))); activeTab = 'inicio'; renderTab(); });
    await p.waitForTimeout(300);
    const a7 = await p.evaluate(async () => { const w = document.querySelector('.grp-rail-wrap'), r = w && w.querySelector('.grp-rail'); if (!r) return null; const op = () => parseFloat(getComputedStyle(w, '::after').opacity); const desborda = r.scrollWidth > r.clientWidth + 1; r.scrollLeft = 0; await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))); const ini = op(); r.scrollLeft = r.scrollWidth; await new Promise(f => setTimeout(f, 120)); const fin = op(); return { desborda, ini, fin }; });
    chk(tag + ' · A7: el desvanecido de la fila de grupos se ve solo mientras queda algo a la derecha', a7 && (a7.desborda ? (a7.ini > 0.9 && a7.fin < 0.1) : a7.ini < 0.1), JSON.stringify(a7));
    const csp = (await p.evaluate(() => window.__csp)).filter(v => v !== 'script-src-attr inline');   // los onclick en línea los bloquea la CSP estricta A PROPÓSITO (v5.57): los ejecuta el despachador
    chk(tag + ' · C1: con la CSP sin los 6 dominios viejos no se bloqueó ningún recurso (estilo, fuente, script o imagen) en conteo, hoja de captura e Inicio', csp.length === 0, csp.join(' | '));
    chk(tag + ' · Sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    await p.close();
  }
  await nav.close();
  const fallos = C.filter(c => !c.ok);
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + String(c.d).slice(0, 500))));
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
  process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

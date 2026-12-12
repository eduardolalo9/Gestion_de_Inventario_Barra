// v5.82 — Notificaciones: avisos de conteo (empezó / terminó / área cerrada), Sin leer | Anteriores, leído por dispositivo, ajustes pendientes del admin.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const BASE = (rol) => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  localStorage.removeItem('inventarioApp_avisosEstado'); localStorage.removeItem('inventarioApp_avisosConteo'); localStorage.removeItem('inventarioApp_notifLeidas');
  currentUserUid = 'adm'; currentUserRole = rol === 'admin' ? 'admin' : 'user'; _authzState.loaded = true; _authzState.overrides = {};
  _authzState.permissions = new Set(rol === 'admin' ? ['*'] : rol === 'viewAll' ? ['inventory.read', 'inventory.viewAll'] : ['inventory.read']);
  _auditoriaSessionId = 'S1'; auditoriaStatus = { almacen: 'pendiente', barra1: 'pendiente', barra2: 'pendiente' };
  allUsersAuditoria = { u1: { uid: 'u1', email: 'ana@barra.mx', status: { almacen: 'pendiente', barra1: 'pendiente', barra2: 'pendiente' }, conteo: {} } };
  _notificaciones = []; _ajustes = []; _notifFiltro = 'nuevas'; _avListo = false; _avEstado = null;
  window.__toasts = []; const orig = window.showNotification; if (!window.__orig) { window.__orig = orig; window.showNotification = function(t) { window.__toasts.push(String(t)); }; }
  window.__toasts = []; avisosConteoProcesar();   // primera lectura: base silenciosa
};
(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const vp of [{ w: 412, h: 915, t: true }, { w: 1440, h: 900, t: false }]) {
    const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.waitForTimeout(800);
    const tag = vp.w + 'px · ';
    await p.evaluate(BASE, 'admin');
    const base = await p.evaluate(() => ({ n: avisosConteoLista().length, toasts: window.__toasts.length }));
    chk(tag + 'primera lectura de un inventario: foto base sin avisar', base.n === 0 && base.toasts === 0, JSON.stringify(base));

    // 1 · empezó a contar
    const e1 = await p.evaluate(() => {
      allUsersAuditoria.u1.conteo = { P1: { barra1: { enteras: 2 } } }; avisosConteoProcesar();
      return { l: avisosConteoLista().map(a => a.tipo + ':' + a.texto), toast: window.__toasts.slice() };
    });
    chk(tag + 'primer conteo de Ana en Barra 1 → «Ana empezó a contar» (aviso y toast)', e1.l.length === 1 && /conteo-inicio:Ana empezó a contar/.test(e1.l[0]) && e1.toast.length === 1, JSON.stringify(e1));
    const e1b = await p.evaluate(() => { allUsersAuditoria.u1.conteo.P2 = { barra1: { enteras: 1 } }; avisosConteoProcesar(); return avisosConteoLista().length; });
    chk(tag + 'más conteos de la misma persona y área no repiten el aviso', e1b === 1, String(e1b));
    // 2 · terminó
    const e2 = await p.evaluate(() => { allUsersAuditoria.u1.status.barra1 = 'completada'; avisosConteoProcesar(); return avisosConteoLista().map(a => a.tipo); });
    chk(tag + 'estado completada → «terminó de contar»', e2.length === 2 && e2[0] === 'conteo-fin', JSON.stringify(e2));
    // 3 · área cerrada para todos (por otra persona)
    const e3 = await p.evaluate(() => { auditoriaStatus.barra1 = 'completada'; avisosConteoProcesar(); return avisosConteoLista().map(a => a.tipo + ':' + a.texto); });
    chk(tag + 'cierre global del área → «se cerró para todos»', e3.length === 3 && /conteo-cierre:.*se cerró para todos/.test(e3[0]), JSON.stringify(e3));
    // 4 · mi propio cierre no me avisa
    const e4 = await p.evaluate(() => { avisosConteoSilenciarCierre('barra2'); auditoriaStatus.barra2 = 'completada'; avisosConteoProcesar(); return avisosConteoLista().length; });
    chk(tag + 'mi propio cierre de área no me avisa', e4 === 3, String(e4));
    // 5 · mi propio conteo no me avisa
    const e5 = await p.evaluate(() => { allUsersAuditoria.adm = { uid: 'adm', email: 'yo@barra.mx', status: { almacen: 'completada' }, conteo: { P1: { almacen: { enteras: 1 } } } }; avisosConteoProcesar(); return avisosConteoLista().length; });
    chk(tag + 'mi propio conteo no me avisa', e5 === 3, String(e5));
    // 6 · persistencia y puesta al día al reabrir la app
    const e6 = await p.evaluate(() => {
      _avListo = false; _avEstado = null;                     // «cerrar y abrir la app»
      allUsersAuditoria.u1.status.almacen = 'completada'; avisosConteoProcesar();
      return avisosConteoLista().map(a => a.texto);
    });
    chk(tag + 'al reabrir la app avisa lo ocurrido mientras no estaba', e6.length === 4 && /terminó de contar/.test(e6[0]), JSON.stringify(e6));
    // 7 · muchos eventos juntos → un solo resumen
    const e7 = await p.evaluate(() => {
      _avListo = false; _avEstado = null;
      ['u2', 'u3', 'u4'].forEach(u => { allUsersAuditoria[u] = { uid: u, email: u + '@x.mx', status: { barra1: 'completada', barra2: 'completada' }, conteo: {} }; });
      avisosConteoProcesar(); return avisosConteoLista().map(a => a.texto)[0];
    });
    chk(tag + 'más de 4 novedades de golpe se resumen en un solo aviso', /\d+ novedades de conteo/.test(e7 || ''), String(e7));
    // 8 · nuevo inventario: base silenciosa
    const e8 = await p.evaluate(() => { _auditoriaSessionId = 'S2'; const antes = avisosConteoLista().length; avisosConteoProcesar(); return avisosConteoLista().length - antes; });
    chk(tag + 'cambio de inventario (sesión) toma una nueva base sin avisar', e8 === 0, String(e8));
    // 9 · quien no puede ver conteos no recibe nada
    const e9 = await p.evaluate(() => { currentUserRole = 'user'; _authzState.permissions = new Set(['inventory.read']); const antes = avisosConteoLista().length; allUsersAuditoria.u1.conteo = { PX: { barra2: {} } }; avisosConteoProcesar(); return avisosConteoLista().length - antes; });
    chk(tag + 'sin inventory.viewAll ni admin no se generan avisos', e9 === 0, String(e9));

    // ── Pantalla ──
    await p.evaluate(BASE, 'admin');
    await p.evaluate(() => {
      _ajustes = [{ id: 'a1', estado: 'pendiente', productoNombre: 'TEQUILA', motivo: 'x', creadoEn: Date.now(), solicitanteUid: 'u2' }];
      allUsersAuditoria.u1.conteo = { P1: { barra1: { enteras: 2 } } }; avisosConteoProcesar();
      allUsersAuditoria.u1.status.barra1 = 'completada'; avisosConteoProcesar();
      activeTab = 'notificaciones'; renderTab(); actualizarBadgeNotif();
    });
    await p.waitForTimeout(200);
    const ui = await p.evaluate(() => {
      const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
      return { tabs: qa('.fvs-tabs .fvs-tab').map(b => b.textContent.replace(/\s+/g, ' ').trim()), filas: qa('#tabContent .no-fila').length,
               altos: qa('#tabContent .no-fila').map(b => Math.round(b.getBoundingClientRect().height)), badge: (q('#sbNotifBadge') || {}).textContent,
               pend: !!q('.no-ajustes'), sis: !!q('.no-sis'), sw: document.documentElement.scrollWidth, vw: innerWidth, sinBoton: !/Leído/.test(q('#tabContent').innerText) };
    });
    chk(tag + 'pestañas «Sin leer (2) | Anteriores (0)», 3 filas (2 avisos + ajustes) de 44 px o más', /Sin leer\s*2/.test(ui.tabs[0]) && /Anteriores\s*0/.test(ui.tabs[1]) && ui.filas === 3 && ui.altos.every(h => h >= 44), JSON.stringify(ui));
    chk(tag + 'admin: campanita = 2 avisos + 1 ajuste pendiente = 3; fila de ajustes y tarjeta de avisos del sistema', ui.badge === '3' && ui.pend && ui.sis, JSON.stringify([ui.badge, ui.pend, ui.sis]));
    chk(tag + 'ya no hay botón «Leído» por fila y no hay desborde horizontal', ui.sinBoton && ui.sw <= ui.vw, ui.sw + '/' + ui.vw);
    const nav1 = await p.evaluate(() => { const f = [...document.querySelectorAll('#tabContent .no-fila:not(.no-ajustes)')][0]; f.click(); return { tab: activeTab, leidas: Object.keys(JSON.parse(localStorage.getItem('inventarioApp_notifLeidas') || '{}')).length }; });
    chk(tag + 'tocar un aviso de conteo lo marca leído y abre Inventario', nav1.tab === 'inventario' && nav1.leidas === 1, JSON.stringify(nav1));
    const ant = await p.evaluate(() => { activeTab = 'notificaciones'; renderTab(); notifFiltro('anteriores'); return { filas: document.querySelectorAll('#tabContent .no-fila').length, gris: !!document.querySelector('.no-fila:not(.unread)'), badge: document.getElementById('sbNotifBadge').textContent }; });
    chk(tag + 'el aviso leído pasa a «Anteriores» (historial) y la campanita baja a 2', ant.filas === 1 && ant.gris && ant.badge === '2', JSON.stringify(ant));
    const ajus = await p.evaluate(() => { notifFiltro('nuevas'); document.querySelector('.no-ajustes').click(); return { tab: activeTab, abierta: !!(document.getElementById('cfg-solicitudes') || {}).open }; });
    chk(tag + 'la fila de ajustes pendientes abre Configuración → Solicitudes', ajus.tab === 'ajustes' && ajus.abierta, JSON.stringify(ajus));
    const todas = await p.evaluate(() => { activeTab = 'notificaciones'; renderTab(); marcarTodasLeidas(); return { filas: document.querySelectorAll('#tabContent .no-fila').length, badge: document.getElementById('sbNotifBadge').style.display }; });
    chk(tag + '«Marcar todas leídas» deja la bandeja al día (solo queda la fila de ajustes del admin)', todas.filas === 1, JSON.stringify(todas));
    // usuario con viewAll: ve la tarjeta; usuario común no
    const uv = await p.evaluate(() => { _authzState.permissions = new Set(['inventory.read', 'inventory.viewAll']); currentUserRole = 'user'; renderTab(); const a = !!document.querySelector('.no-sis'); _authzState.permissions = new Set(['inventory.read']); renderTab(); return [a, !!document.querySelector('.no-sis')]; });
    chk(tag + 'tarjeta de avisos del sistema solo con inventory.viewAll o admin', uv[0] === true && uv[1] === false, JSON.stringify(uv));
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

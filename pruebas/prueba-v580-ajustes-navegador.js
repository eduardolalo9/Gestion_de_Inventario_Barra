// v5.80 — Ajustes: solicitudes primero con contador, filtro Pendientes | Resueltas, estado como insignia, áreas plegables, formularios con etiquetas.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const ARRANQUE = (admin) => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'u1'; currentUserRole = admin ? 'admin' : 'bartender'; _authzState.loaded = true; _authzState.overrides = {};
  _authzState.permissions = new Set(admin ? ['*'] : ['inventory.read']);
  products = [{ id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA' }];
  const t = Date.now();
  _ajustes = [
    { id: 'a1', productoId: '1180001', productoNombre: 'TEQUILA DON JULIO 70 700 ML', motivo: 'Conteo real 4 vs sistema 6', cantidadSugerida: 4, estado: 'pendiente', creadoEn: t - 3600e3, solicitanteUid: 'u1' },
    { id: 'a2', productoId: '1180001', productoNombre: 'TEQUILA DON JULIO 70 700 ML', motivo: 'Falta una botella', estado: 'aprobado', creadoEn: t - 86400e3, solicitanteUid: 'u1' },
    { id: 'a3', productoId: '1180001', productoNombre: 'TEQUILA DON JULIO 70 700 ML', motivo: 'Duplicado', estado: 'rechazado', creadoEn: t - 2 * 86400e3, solicitanteUid: 'u1' }
  ];
  _ajustesFiltro = 'pendiente'; _ajustesAreasAbierto = null; activeTab = 'ajustes'; renderTab();
};
(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const vp of [{ w: 412, h: 915, t: true, tel: true }, { w: 1440, h: 900, t: false, tel: false }]) {
    const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.waitForTimeout(800); await p.evaluate(ARRANQUE, true); await p.waitForTimeout(400);
    const tag = vp.w + 'px · ';
    const r = await p.evaluate(() => {
      const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
      const sol = q('.ajuste-card'), areas = q('#ajustesAreasWrap');
      return {
        orden: !!(sol && areas && (sol.compareDocumentPosition(areas) & Node.DOCUMENT_POSITION_FOLLOWING)),
        cont: (q('.sa-cont') || {}).textContent, tabs: qa('.fvs-tabs .fvs-tab').map(b => b.textContent.replace(/\s+/g, ' ').trim()),
        tarjetas: qa('.ajuste-card').length, badge: (q('.ajuste-card .bi-badge') || {}).textContent,
        botones: qa('.ajuste-btn').map(b => Math.round(b.getBoundingClientRect().height)),
        abierta: !!(areas && areas.open), sumAlto: areas ? Math.round(areas.querySelector('summary').getBoundingClientRect().height) : 0,
        tituloOculto: areas ? getComputedStyle(areas.querySelector('.aj-nuevo > h3')).display === 'none' : null,
        sw: document.documentElement.scrollWidth, vw: innerWidth
      };
    });
    chk(tag + 'las solicitudes van antes que las áreas', r.orden);
    chk(tag + 'contador de pendientes junto al título (1)', r.cont === '1', String(r.cont));
    chk(tag + 'control Pendientes (1) | Resueltas (2)', r.tabs.length === 2 && /Pendientes\s*1/.test(r.tabs[0]) && /Resueltas\s*2/.test(r.tabs[1]), JSON.stringify(r.tabs));
    chk(tag + 'por defecto solo se ve la pendiente, con insignia «Pendiente»', r.tarjetas === 1 && /Pendiente/i.test(r.badge || ''), JSON.stringify([r.tarjetas, r.badge]));
    chk(tag + 'Aprobar/Rechazar de 44 px o más', r.botones.length === 2 && r.botones.every(h => h >= 44), JSON.stringify(r.botones));
    chk(tag + 'áreas plegables: ' + (vp.tel ? 'cerradas en teléfono' : 'abiertas en PC'), r.abierta === !vp.tel, String(r.abierta));
    chk(tag + 'cabecera de áreas de 44 px o más y sin título duplicado', r.sumAlto >= 44 && r.tituloOculto === true, JSON.stringify([r.sumAlto, r.tituloOculto]));
    chk(tag + 'sin desborde horizontal', r.sw <= r.vw, r.sw + '/' + r.vw);
    // Resueltas
    const rs = await p.evaluate(() => { document.querySelectorAll('.fvs-tabs .fvs-tab')[1].click(); return { n: document.querySelectorAll('.ajuste-card').length, bt: document.querySelectorAll('.ajuste-btn').length, est: [...document.querySelectorAll('.ajuste-card .bi-badge')].map(b => b.textContent.trim()) }; });
    chk(tag + 'Resueltas muestra aprobada y rechazada, sin botones de resolver', rs.n === 2 && rs.bt === 0 && rs.est.some(e => /Aprobado/i.test(e)) && rs.est.some(e => /Rechazado/i.test(e)), JSON.stringify(rs));
    // edición: la sección se abre sola y los botones van en una fila
    const ed = await p.evaluate(() => {
      uiEditarArea(areasDefinidas()[0].id);
      const w = document.getElementById('ajustesAreasWrap'); const g = [...document.querySelectorAll('.aj-area:not(.aj-area--alta) .adm-btn')];
      const gx = g.map(b => b.getBoundingClientRect());
      return { abierta: w.open, etiquetas: document.querySelectorAll('.aj-area .ui-etiqueta').length, fila: gx.length === 2 && Math.abs(gx[0].top - gx[1].top) < 4,
               ids: !!document.querySelector('[id^="areaIco_"]') && !!document.querySelector('[id^="areaNom_"]') && !!document.querySelector('[id^="areaCor_"]') };
    });
    chk(tag + 'al editar un área la sección queda abierta, con etiquetas visibles', ed.abierta && ed.etiquetas >= 2 && ed.ids, JSON.stringify(ed));
    chk(tag + 'Guardar y Cancelar en una sola fila', ed.fila, JSON.stringify(ed));
    await p.evaluate(() => uiCancelarEdicion());
    // usuario normal: formulario con etiquetas y sin tirador
    await p.evaluate(ARRANQUE, false); await p.waitForTimeout(300);
    const u = await p.evaluate(() => ({
      etq: document.querySelectorAll('.aj-nuevo label.ui-etiqueta').length, ids: ['ajusteProductoSel', 'ajusteMotivoTxt', 'ajusteCantidadIn'].every(i => !!document.getElementById(i)),
      resize: getComputedStyle(document.getElementById('ajusteMotivoTxt')).resize, areas: !!document.getElementById('ajustesAreasWrap'),
      tit: (document.querySelector('.adm-card:not(.aj-nuevo) h3') || {}).textContent
    }));
    chk(tag + 'usuario: formulario con 3 etiquetas visibles y los mismos identificadores', u.etq === 3 && u.ids, JSON.stringify(u));
    chk(tag + 'usuario: la caja de motivo no se redimensiona y no ve las áreas', u.resize === 'none' && !u.areas, JSON.stringify(u));
    chk(tag + 'usuario: «Mis solicitudes»', /Mis solicitudes/.test(u.tit || ''), u.tit);
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

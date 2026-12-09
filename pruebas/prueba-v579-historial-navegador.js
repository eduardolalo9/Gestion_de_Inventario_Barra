// v5.79 — Historial: un solo nivel de filtro, conteos primero y reportes plegables, «Eliminar historial» en el ⋮, tabla legible en teléfono.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const ARRANQUE = () => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
  const pr = (n, s, u, g, a) => ({ name: n, stock: s, unit: u, group: g, abiertas: a });
  inventories = [
    { id: 'INV-1', date: '7/12/2026, 22:14', area: 'barra1', totalProducts: 128.5, products: [pr('TEQUILA DON JULIO 70 700 ML', 4, 'PZA', 'TEQUILA', [0.5, 0.25]), pr('RON BACARDÍ BLANCO 980 ML', 2, 'PZA', 'RON', [0.8])] },
    { id: 'INV-2', date: '6/12/2026, 21:40', area: 'almacen', totalProducts: 310, products: [pr('VODKA ABSOLUT 750 ML', 12, 'PZA', 'VODKA', [])] }
  ];
  expandedInventories = new Set(['INV-1']); _historiaVista = 'inventario'; activeTab = 'historia'; renderTab();
};
(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const vp of [{ w: 412, h: 915, t: true, tel: true }, { w: 1440, h: 900, t: false, tel: false }]) {
    const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.waitForTimeout(800); await p.evaluate(ARRANQUE); await p.waitForTimeout(400);
    const tag = vp.w + 'px · ';
    const r = await p.evaluate(() => {
      const q = s => document.querySelector(s);
      const rep = q('#historiaReportesWrap'), reg = q('[data-sbx-region="historia"]') || q('.hi-lista');
      const sum = rep && rep.querySelector('summary');
      const menu = q('[data-psm-wrap]'); const it = q('[data-psm-accion="eliminar-conteos"]');
      const tr = q('.hi-tabla tbody tr'); const th = q('.hi-tabla thead');
      return {
        sinTipos: !q('.hi-tipos'), sinBorrar: !q('.hs-borrar'),
        orden: !!(reg && rep && (reg.compareDocumentPosition(rep) & Node.DOCUMENT_POSITION_FOLLOWING)),
        abierto: !!(rep && rep.open), sumAlto: sum ? Math.round(sum.getBoundingClientRect().height) : 0,
        menu: !!menu, item: !!it, itemOff: it ? it.disabled : null,
        meta: [...document.querySelectorAll('.hi-inv__meta')].map(e => e.textContent),
        theadVisible: th ? getComputedStyle(th).display !== 'none' : null,
        filaAlto: tr ? Math.round(tr.getBoundingClientRect().height) : 0,
        grupoVisible: !!(tr && tr.querySelector('.hi-td-g') && tr.querySelector('.hi-td-g').getBoundingClientRect().width > 0),
        sw: document.documentElement.scrollWidth, vw: innerWidth
      };
    });
    chk(tag + 'ya no hay chips Todo / Reportes / Conteos', r.sinTipos);
    chk(tag + 'ya no hay botón rojo «Eliminar historial» a la vista', r.sinBorrar);
    chk(tag + 'el historial de conteos va antes que los reportes', r.orden);
    chk(tag + 'reportes plegables: ' + (vp.tel ? 'cerrados en teléfono' : 'abiertos en PC'), r.abierto === !vp.tel, String(r.abierto));
    chk(tag + 'cabecera de reportes de 44 px o más', r.sumAlto >= 44, String(r.sumAlto));
    chk(tag + '⋮ del encabezado con «Eliminar historial de conteos» (admin)', r.menu && r.item && r.itemOff === false);
    chk(tag + '«1 producto» sin plural y «Cant. total»', r.meta.some(m => /\b1 producto ·/.test(m)) && !r.meta.some(m => /\b1 productos/.test(m)) && r.meta.every(m => /Cant\. total/.test(m)), JSON.stringify(r.meta));
    if (vp.tel) {
      chk(tag + 'tabla del conteo en filas (sin cabecera) con grupo visible', r.theadVisible === false && r.grupoVisible, JSON.stringify([r.theadVisible, r.grupoVisible]));
      chk(tag + 'cada fila de producto es compacta (< 80 px)', r.filaAlto > 0 && r.filaAlto < 80, String(r.filaAlto));
    }
    chk(tag + 'sin desborde horizontal', r.sw <= r.vw, r.sw + '/' + r.vw);
    // el ⋮ lanza la misma confirmación de siempre y no borra nada por sí solo
    const c = await p.evaluate(() => {
      window.__msg = null; const orig = window.showConfirm; window.showConfirm = function(m) { window.__msg = m; };
      document.querySelector('[data-psm-btn]').click();
      document.querySelector('[data-psm-accion="eliminar-conteos"]').click();
      window.showConfirm = orig; return { msg: window.__msg, n: inventories.length };
    });
    chk(tag + 'el ⋮ pide confirmación y no borra sin ella', /TODO el historial de inventarios/.test(c.msg || '') && c.n === 2, JSON.stringify(c));
    // no admin: sin menú de borrado
    const na = await p.evaluate(() => { const o = window.isAdmin; window.isAdmin = () => false; renderTab(); const r = !document.querySelector('[data-psm-accion="eliminar-conteos"]'); window.isAdmin = o; return r; });
    chk(tag + 'sin permisos de admin no aparece el borrado', na);
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

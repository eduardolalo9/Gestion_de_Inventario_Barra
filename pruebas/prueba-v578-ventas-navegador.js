// v5.78 — Ventas: periodos como chips, % de venta junto al importe, Cortesías como tarjeta, acciones y confirmación sin emojis.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const ARRANQUE = () => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
  products = [{ id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA', precio: 1480, conversion: 700, stockByArea: { almacen: 10 } }];
  recetas = [{ id: 'r1', nombre: 'MARGARITA', pv: 'PVB1000001', categoria: 'Cocteles', activa: true, ingredientes: [{ productoId: '1180001', cantidad: 60, uom: 'ml' }], _v: 1 }];
  const sem = semanaId(new Date()); ventasSemanaId = sem; const d = parseFechaLocal(sem);
  const mk = o => fechaISOLocal(new Date(d.getFullYear(), d.getMonth(), d.getDate() + o));
  ventas = [{ sku: 'PVB1000001', nombre: 'MARGARITA', tipo: 'Cocteles', cantidad: 312, ventaNeta: 46800 }, { sku: 'PVB1000006', nombre: 'SHOT TEQUILA', tipo: 'Shots', cantidad: 60, ventaNeta: 0, cortesia: 60 }];
  ventasPeriodos = [{ id: mk(0) + '_' + mk(2), inicio: mk(0), fin: mk(2) }, { id: mk(3) + '_' + mk(4), inicio: mk(3), fin: mk(4) }];
  _vs.datos = {}; activeTab = 'ventas'; renderTab();
};
(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const vp of [{ w: 412, h: 915, t: true }, { w: 1440, h: 900, t: false }]) {
    const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.waitForTimeout(800); await p.evaluate(ARRANQUE); await p.waitForTimeout(400);
    const tag = vp.w + 'px · ';
    const r = await p.evaluate(() => {
      const q = s => [...document.querySelectorAll(s)];
      const chips = q('.vs-periodos__chip').map(e => e.textContent.trim());
      const f = document.querySelector('.vs-fila'); const imp = f && f.querySelector('.vs-fila__imp .vs-fila__parte');
      const cz = document.querySelector('.vt-cz');
      const btns = q('.vs-acciones .vs-btn').map(b => Math.round(b.getBoundingClientRect().height));
      return { chips, parte: imp && imp.textContent.trim(), sinDeLaVenta: !/de la venta/.test(document.getElementById('tabContent').innerText),
        czCard: !!(cz && cz.classList.contains('vs-dias')), btns, sw: document.documentElement.scrollWidth, vw: innerWidth,
        impAlto: f ? Math.round(f.querySelector('.vs-fila__imp').getBoundingClientRect().height) : 0 };
    });
    chk(tag + 'v5.88: ya no se muestran chips de «Periodos» (se quitaron)', r.chips.length === 0 && !/Periodos/.test(await p.evaluate(() => document.getElementById('tabContent').innerText)), JSON.stringify(r.chips));
    chk(tag + '% de la venta junto al importe (96,3 % del top)', /%$/.test(r.parte || ''), r.parte);
    chk(tag + 'ya no se escribe «de la venta» en cada fila', r.sinDeLaVenta);
    chk(tag + 'Cortesías usa la misma tarjeta que el resto', r.czCard);
    chk(tag + 'Importar/Exportar con altura ≥ 44 px', r.btns.length >= 1 && r.btns.every(h => h >= 44), JSON.stringify(r.btns));
    chk(tag + 'sin desborde horizontal', r.sw <= r.vw, r.sw + '/' + r.vw);
    chk(tag + 'el importe con su % cabe en una sola línea', r.impAlto > 0 && r.impAlto < 30, String(r.impAlto));
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

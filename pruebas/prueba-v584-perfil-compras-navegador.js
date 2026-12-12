// v5.84 — Sin módulo de perfil aparte (todo en Configuración → Mi cuenta) y cantidades de Compras con máximo dos decimales.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const vp of [{ w: 412, h: 915, t: true }, { w: 1440, h: 900, t: false }]) {
    const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.waitForTimeout(800);
    await p.evaluate(() => { document.getElementById('authLoadingScreen').classList.add('auth-hidden'); document.getElementById('loginScreen').classList.add('auth-hidden'); document.getElementById('appWrapper').classList.add('auth-visible');
      currentUserRole = 'admin'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); products = []; renderTab(); });
    const tag = vp.w + 'px · ';
    const r = await p.evaluate(() => ({ btn: !!document.getElementById('perfilBtn'), sb: !!document.getElementById('sbPerfilBtn'), fn: typeof abrirMiPerfil, txt: /Mi perfil/.test(document.getElementById('appWrapper').innerHTML) }));
    chk(tag + 'sin icono de perfil en la cabecera ni «Mi perfil» en el menú', !r.btn && !r.sb && r.fn === 'undefined' && !r.txt, JSON.stringify(r));
    const m = await p.evaluate(() => { cfgAbrirSeccion('cuenta'); switchTab('ajustes'); const d = document.getElementById('cfg-cuenta'); return { abierta: d && d.open, cierre: !!(d && d.querySelector('[onclick*=signOutUser]')) }; });
    chk(tag + 'Configuración → Mi cuenta sigue con su contenido y «Cerrar sesión»', m.abierta && m.cierre, JSON.stringify(m));
    const q = await p.evaluate(() => {
      const c = { compraId: 'x1', folio: 'F1', proveedorNombre: 'Prov', origen: 'manual', importe: 10, lineas: [
        { productoId: 'a', cantidadInventario: 0.1, unidadDocumento: 'U' }, { productoId: 'b', cantidadInventario: 0.2, unidadDocumento: 'U' }, { productoId: 'c', cantidadInventario: 12.3456, unidadDocumento: 'U' }] };
      const h = _comprasTarjetaHtml(c, ''); const m = h.match(/ · ([\d.\-e]+) unidades/);
      return { unidades: m && m[1], f: [_cantidad2(0.30000000000000004), _cantidad2(5), _cantidad2(2.005), _cantidad2(12.5), _cantidad2('x')] };
    });
    chk(tag + 'tarjeta de compra: unidades con máximo dos decimales (0.1+0.2+12.3456 = 12.65)', q.unidades === '12.65', JSON.stringify(q));
    chk(tag + 'formato: 0.3, 5, 2.01, 12.5, 0', JSON.stringify(q.f) === JSON.stringify(['0.3', '5', '2.01', '12.5', '0']), JSON.stringify(q.f));
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

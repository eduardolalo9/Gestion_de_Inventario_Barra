// v5.81 — Configuración: Mi cuenta + Solicitudes + Áreas + Equipo + Papelera + Mantenimiento (sin Panel Admin ni modal de perfil).
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
const ARRANQUE = (perm) => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'u1'; currentUserRole = perm === 'admin' ? 'admin' : 'user'; _authzState.loaded = true; _authzState.overrides = {};
  _authzState.permissions = new Set(perm === 'admin' ? ['*'] : perm === 'subjefe' ? ['inventory.read', 'catalog.publish', 'permissions.read', 'settings.update'] : ['inventory.read']);
  _authzState.roleId = perm === 'admin' ? 'ADMIN' : 'BARTENDER';
  _lastUserData = { email: 'edu@barra.mx', displayName: 'Eduardo', role: currentUserRole, status: 'activo' };
  products = [{ id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA' }];
  _cfgAbiertas = {}; _adminSubvista = 'panel'; activeTab = 'ajustes'; renderTab();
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
    const secs = async (perm) => { await p.evaluate(ARRANQUE, perm); await p.waitForTimeout(250); return p.evaluate(() => [...document.querySelectorAll('.sa-cfg')].map(d => d.dataset.cfg)); };
    const a = await secs('admin');
    chk(tag + 'admin: ve las 5 secciones esperadas en orden', ['cuenta', 'solicitudes', 'equipo', 'papelera', 'mantenimiento'].every(x => a.includes(x)) && a.indexOf('cuenta') === 0, a.join(','));
    const s = await secs('subjefe');
    chk(tag + 'subjefe con permisos sueltos: equipo y mantenimiento (candado) sin papelera ni publicación', !s.includes('publicacion') && s.includes('equipo') && s.includes('mantenimiento') && !s.includes('papelera'), s.join(','));
    const b = await secs('bartender');
    chk(tag + 'bartender: solo Mi cuenta y Mis solicitudes', b.join(',') === 'cuenta,solicitudes', b.join(','));
    await p.evaluate(ARRANQUE, 'admin');
    const r = await p.evaluate(() => {
      const q = s => document.querySelector(s);
      return { menu: !!q('#sbAdminBtn') || !!q('#sbPapeleraBtn') || !!q('#perfilOverlay'), lbl: (q('.sb-item[data-sb-tab="ajustes"]') || {}).textContent.trim(),
               sum: [...document.querySelectorAll('.sa-cfg > summary')].map(x => Math.round(x.getBoundingClientRect().height)), sw: document.documentElement.scrollWidth, vw: innerWidth,
               reportes: !!q('#adminReportesList'), cuerpo: document.body.innerText.includes('Reportes publicados') };
    });
    chk(tag + 'sin Panel Admin, Papelera suelta ni modal de perfil en el menú; «Configuración» en la hoja Más', !r.menu && r.lbl === 'Configuración', JSON.stringify(r));
    chk(tag + 'cabeceras de sección de 44 px o más', r.sum.length > 0 && r.sum.every(h => h >= 44), JSON.stringify(r.sum));
    chk(tag + 'sin lista duplicada de «Reportes publicados» y sin desborde', !r.reportes && r.sw <= r.vw, r.sw + '/' + r.vw);
    const m = await p.evaluate(() => {
      switchTab('admin'); const t1 = activeTab;
      switchTab('inicio'); cfgAbrirSeccion('cuenta'); switchTab('ajustes');
      return { t1, t2: activeTab, cuentaAbierta: document.getElementById('cfg-cuenta').open, txt: document.getElementById('cfg-cuenta').innerText };
    });
    chk(tag + 'switchTab("admin") redirige a Configuración', m.t1 === 'ajustes');
    chk(tag + 'Configuración → Mi cuenta (v5.84: sin icono ni menú de perfil aparte) desplegada (correo, rol, estado)', m.t2 === 'ajustes' && m.cuentaAbierta && /edu@barra\.mx/.test(m.txt) && /Rol/.test(m.txt), JSON.stringify(m).slice(0, 200));
    const e = await p.evaluate(() => {
      abrirUsuariosPermisos(); const enEquipo = /Gestión de equipo/.test(document.getElementById('tabContent') ? document.getElementById('tabContent').innerText : document.body.innerText);
      cerrarUsuariosPermisos(); const vuelve = !!document.getElementById('cfg-equipo') && document.getElementById('cfg-equipo').open;
      abrirUsuariosPermisos(); switchTab('inicio'); switchTab('ajustes'); const limpia = !!document.getElementById('cfg-cuenta');
      return { enEquipo, vuelve, limpia };
    });
    chk(tag + 'Usuarios y permisos abre dentro de Configuración, vuelve a su sección y no queda pegado al salir', e.enEquipo && e.vuelve && e.limpia, JSON.stringify(e));
    const c = await p.evaluate(() => { _cfgAbiertas = {}; inventarioCicloEstado = 'CERRADO'; renderTab(); const d = document.getElementById('cfg-mantenimiento'); return { abierta: !!d && d.open, btn: !!(d && d.querySelector('[onclick*="desbloquearCandadoLocal"]')) }; });
    chk(tag + 'con el candado cerrado, Mantenimiento se abre sola y ofrece desbloquear', c.abierta && c.btn, JSON.stringify(c));
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

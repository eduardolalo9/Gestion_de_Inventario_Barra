// v5.83 — Modales y confirmaciones: showConfirm (rojo solo para lo destructivo, alertdialog, foco), foco en modales fijos, sin estilos repetidos.
const { chromium } = require('playwright');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';
(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  for (const vp of [{ w: 412, h: 915, t: true }, { w: 1440, h: 900, t: false }]) for (const tema of ['dark', 'light']) {
    const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t, colorScheme: tema });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
    await p.waitForTimeout(800);
    await p.evaluate((t) => {
      document.getElementById('authLoadingScreen').classList.add('auth-hidden'); document.getElementById('loginScreen').classList.add('auth-hidden'); document.getElementById('appWrapper').classList.add('auth-visible');
      document.documentElement.dataset.theme = t;
      currentUserUid = 'u1'; currentUserRole = 'admin'; _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']); products = []; renderTab();
    }, tema);
    const tag = vp.w + 'px · ' + tema + ' · ';

    // ── showConfirm ──
    const sc = await p.evaluate(async () => {
      const r = {}; window.__ok = 0;
      const abre = (m, f, o) => { showConfirm(m, f || function() { window.__ok++; }, o); return document.getElementById('_confirmOverlay'); };
      const medir = (ov) => { const ok = ov.querySelector('#_cfmOk'); return { clase: ok.className, alto: Math.round(ok.getBoundingClientRect().height), fs: parseFloat(getComputedStyle(ov.querySelector('.cf-txt,.cf-tit')).fontSize), bg: getComputedStyle(ok).backgroundColor }; };
      let ov = abre('¿Borrar TODAS las cantidades?\n\nEsta acción no se puede deshacer.');
      r.peligro = medir(ov); r.rol = ov.querySelector('[role=alertdialog]') ? ov.querySelector('[role=alertdialog]').getAttribute('aria-modal') : null;
      r.titulo = (ov.querySelector('.cf-tit') || {}).textContent; r.cuerpo = (ov.querySelector('.cf-txt') || {}).textContent;
      r.sinEstilos = ov.querySelectorAll('[style]').length;
      ov.remove();
      ov = abre('¿Iniciar captura de inventario?\n\nTodos los usuarios podrán registrar conteos.'); r.normal = medir(ov); ov.remove();
      // clasificación de mensajes reales de la app
      r.clasif = {};
      [['¿Finalizar conteo de Barra 1?\n\nEsto guardará…', false], ['¿Reabrir el área "Barra 1"?\n\nx', false], ['♻️ RESTAURAR DESDE LA PAPELERA\n\nx', false], ['¿Habilitar corrección de TODOS los productos?\n\nx', false],
       ['¿Eliminar este reporte publicado?\n\nx', true], ['🗑️ VACIAR PAPELERA\n\nx', true], ['¿Descartar este reconteo?\n\nx', true], ['¿Está seguro de eliminar este pedido?', true],
       ['¿Estás seguro de reemplazar todos los datos actuales con los del archivo?', true]].forEach(([m, esp]) => {
        const o = abre(m); r.clasif[m.slice(0, 22)] = o.querySelector('#_cfmOk').classList.contains('bt--peligro') === esp; o.remove(); });
      // Escape y fondo cancelan sin confirmar; el foco vuelve a quien abrió
      const btn = document.createElement('button'); btn.id = '__abridor'; btn.textContent = 'x'; document.body.appendChild(btn); btn.focus();
      ov = abre('¿Eliminar algo?\n\ncuerpo'); await new Promise(r => setTimeout(r, 80));
      r.focoInicial = document.activeElement && document.activeElement.id;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      r.escape = !document.getElementById('_confirmOverlay') && window.__ok === 0; r.focoVuelve = document.activeElement === btn;
      ov = abre('¿Eliminar algo?\n\ncuerpo'); ov.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      r.fondo = !document.getElementById('_confirmOverlay') && window.__ok === 0;
      ov = abre('¿Eliminar algo?\n\ncuerpo'); ov.querySelector('#_cfmOk').click(); r.confirma = window.__ok === 1;
      // Tab atrapa el foco
      ov = abre('¿Eliminar algo?\n\ncuerpo'); await new Promise(r => setTimeout(r, 80));
      ov.querySelector('#_cfmOk').focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      r.trap = document.activeElement.id === '_cfmCancel'; ov.remove();
      // solo informar
      ov = abre('Conteo de ana — Barra 1:\n\nTEQUILA: 2 ent', null, { soloInformar: true });
      r.info = { botones: ov.querySelectorAll('button').length, txt: ov.querySelector('#_cfmOk').textContent }; ov.querySelector('#_cfmOk').click(); r.infoNoLlama = window.__ok === 1;
      btn.remove(); return r;
    });
    chk(tag + 'destructivo: botón rojo (bt--peligro), 44 px o más, texto ≥ 15 px', /bt--peligro/.test(sc.peligro.clase) && sc.peligro.alto >= 44 && sc.peligro.fs >= 15, JSON.stringify(sc.peligro));
    chk(tag + 'normal: botón de acento, no rojo', /cf-btn--ok/.test(sc.normal.clase) && sc.normal.bg !== sc.peligro.bg, JSON.stringify([sc.normal.clase, sc.normal.bg, sc.peligro.bg]));
    chk(tag + 'alertdialog modal con título y cuerpo, sin estilos en línea', sc.rol === 'true' && /Borrar TODAS/.test(sc.titulo) && /no se puede deshacer/.test(sc.cuerpo) && sc.sinEstilos === 0, JSON.stringify([sc.rol, sc.titulo, sc.sinEstilos]));
    chk(tag + 'clasificación destructivo/normal correcta en mensajes reales de la app', Object.values(sc.clasif).every(Boolean), JSON.stringify(sc.clasif));
    chk(tag + 'Escape y tocar fuera cancelan sin confirmar; el foco vuelve a quien abrió; foco inicial en Cancelar', sc.escape && sc.fondo && sc.focoVuelve && sc.focoInicial === '_cfmCancel', JSON.stringify([sc.escape, sc.fondo, sc.focoVuelve, sc.focoInicial]));
    chk(tag + 'Confirmar ejecuta la acción una vez y Tab no escapa del diálogo', sc.confirma && sc.trap, JSON.stringify([sc.confirma, sc.trap]));
    chk(tag + 'aviso informativo: un solo botón «Entendido» que no ejecuta nada', sc.info.botones === 1 && sc.info.txt === 'Entendido' && sc.infoNoLlama, JSON.stringify(sc.info));

    // ── Modales fijos ──
    await p.evaluate(() => document.getElementById('appWrapper').insertAdjacentHTML('beforeend', '<button id="__op" type="button">abrir</button>'));
    const mo = await p.evaluate(async () => {
      const r = {}; const op = document.getElementById('__op'); op.focus();
      openProductModal(); await new Promise(x => setTimeout(x, 400));
      const m = document.getElementById('productModal'); const f = [...m.querySelectorAll('button,input,select,textarea,a[href]')].filter(e => !e.disabled && e.type !== 'hidden' && e.offsetParent);
      r.focoDentro = m.contains(document.activeElement);
      f[f.length - 1].focus(); m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); r.cicla = m.contains(document.activeElement) && document.activeElement === f[0];
      const box = m.querySelector('.modal-box'); r.maxAlto = getComputedStyle(box).maxHeight; r.estiloEnLinea = (m.getAttribute('style') || '') + (box.getAttribute('style') || '');
      r.campos = [...m.querySelectorAll('input:not([type=hidden]):not([type=checkbox]),select')].filter(i => i.offsetParent).map(i => Math.round(i.getBoundingClientRect().height));
      r.texto = /Compras y reposición/.test(m.innerText);
      closeProductModal(); await new Promise(x => setTimeout(x, 150)); r.devuelve = document.activeElement === op; op.remove(); return r;
    });
    chk(tag + 'modal de producto: el foco entra, Tab cicla dentro y al cerrar vuelve al botón que lo abrió', mo.focoDentro && mo.cicla && mo.devuelve, JSON.stringify([mo.focoDentro, mo.cicla, mo.devuelve]));
    chk(tag + 'modal de producto: sin estilos repetidos en línea, altura máxima por CSS, campos de 44 px y acento en «reposición»', mo.estiloEnLinea === '' && /calc|px/.test(mo.maxAlto) && mo.campos.every(h => h >= 44) && mo.texto, JSON.stringify([mo.estiloEnLinea, mo.maxAlto, mo.campos, mo.texto]));
    chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await nav.close();
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})();

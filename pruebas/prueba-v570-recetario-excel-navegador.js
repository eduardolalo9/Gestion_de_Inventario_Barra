// v5.70 en la app real (Chromium): Recetario — ⋮ del encabezado con «Importar
// desde Excel» y «Exportar a Excel», y «Publicar ahora» después de importar.
// Pedido de Eduardo (5-dic-2026): «asegúrate de que la exportación y la
// importación en Excel no tengan errores».
//
// El recorrido es el de un usuario, sin atajos:
//   ⋮ → Exportar a Excel  → se descarga el .xlsx
//   ⋮ → Importar desde Excel → se elige ESE MISMO archivo → vista previa
//   → Confirmar → las recetas quedan idénticas, sin incidencias y la pantalla
//     ofrece «Publicar recetario ahora».
// Además: el ⋮ en 412 px (Honor Magic 7 Lite), 360 px y PC, contraste AA en los
// dos temas, permisos (Importar solo con recipe.edit) y, en «Importar desde
// Excel → Catálogo», el botón «Publicar ahora» cuando la publicación automática
// no se pudo hacer.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('../js/xlsx.full.min.js');
const C = []; const chk = (n, ok, d) => C.push({ n, ok, d });
const PUERTO = process.env.PUERTO || '8080';

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  const errs = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v570-rc-'));

  async function abrir(ancho, alto, tema) {
    const ctx = await nav.newContext({ viewport: { width: ancho, height: alto }, acceptDownloads: true });
    await ctx.addInitScript(t => { try { localStorage.setItem('inventarioApp_theme', t); localStorage.setItem('inventarioApp_temaMarca', 'ultra-pro'); } catch (_) {} }, tema);
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => {
      const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister()));
      const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k)));
    });
    await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1000);
    await p.evaluate(() => {
      document.getElementById('authLoadingScreen').classList.add('auth-hidden');
      document.getElementById('loginScreen').classList.add('auth-hidden');
      document.getElementById('appWrapper').classList.add('auth-visible');
      currentUserUid = 'u'; _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
      window.__toasts = []; const n0 = window.showNotification; window.showNotification = (t) => { window.__toasts.push(String(t)); };
      products = [
        { id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA', stockByArea: {} },
        { id: '1020064', name: 'LIMÓN KG', group: 'FRUTAS', unit: 'KGS', stockByArea: {} },
        { id: '0012345', name: 'JARABE NATURAL', group: 'JARABES', unit: 'LTS', stockByArea: {} }
      ];
      recetas.length = 0;
      recetas.push(
        { id: 'r1', pv: 'PVB1000006', nombre: 'MARGARITA', categoria: 'COCTELERÍA', activa: true, metodo: 'Shake', cristaleria: 'Copa margarita', hielo: 'Frappé', decoracion: 'Sal',
          ingredientes: [{ productoId: '1180001', cantidad: 0.0857, uom: 'PZA' }, { productoId: '1020064', cantidad: 0.03, uom: 'KGS' }, { productoId: '0012345', cantidad: 0.015, uom: 'LTS' }], _v: 1 },
        { id: 'r2', pv: 'PVB1001308', nombre: 'TÉ GOURMET', categoria: 'CALIENTES', activa: true, ingredientes: [], _v: 1 },
        { id: 'r3', pv: 'PVB1000888', nombre: 'SHOT DON JULIO', categoria: 'SHOTS', activa: false, ingredientes: [{ productoId: '1180001', cantidad: 0.0429, uom: 'PZA' }], _v: 1 }
      );
      window.__origen = JSON.parse(JSON.stringify(recetas));
      allUsersAuditoria = {}; _inventarioActivo = null; cart = []; orders = [];
      recetarioView = 'lista'; recetarioImportView = 'lista';
      switchTab('recetario');
    });
    await p.waitForTimeout(300);
    return { p, ctx };
  }

  // ── A · El ⋮ en el Honor Magic 7 Lite (≈ 412 px) ───────────────────────
  let { p, ctx } = await abrir(412, 915, 'dark');
  const a = await p.evaluate(() => {
    const btn = document.getElementById('rchMenuBtn'), r = btn && btn.getBoundingClientRect();
    return { enCab: !!(btn && btn.closest('header.pg-cab')), alto: r && Math.round(r.height), ancho: r && Math.round(r.width),
      nombre: btn && btn.getAttribute('aria-label'), exp: btn && btn.getAttribute('aria-expanded'), cerrada: document.getElementById('rchMenuLista').hidden,
      porReceta: document.querySelectorAll('[data-rec-menu]').length, desborde: document.documentElement.scrollWidth > window.innerWidth };
  });
  chk('★ Recetario tiene un ⋮ en su encabezado (44 × 44 px), cerrado al entrar', a.enCab && a.alto >= 44 && a.ancho >= 44 && a.exp === 'false' && a.cerrada && /recetario/i.test(a.nombre), JSON.stringify(a));
  chk('El ⋮ de cada receta (Editar · Activar · Eliminar) sigue ahí', a.porReceta === 3, a.porReceta);
  await p.click('#rchMenuBtn'); await p.waitForTimeout(150);
  const b = await p.evaluate(() => {
    const l = document.getElementById('rchMenuLista'), r = l.getBoundingClientRect(), it = [...l.querySelectorAll('[role="menuitem"]')];
    return { acc: it.map(i => i.getAttribute('data-rch-accion')), txt: it.map(i => i.textContent.trim()), altos: it.map(i => Math.round(i.getBoundingClientRect().height)),
      dentro: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, foco: document.activeElement.getAttribute('data-rch-accion'),
      recetaAbierta: [...document.querySelectorAll('[data-rec-menu-wrap] .rec-menu__lista')].some(x => !x.hidden) };
  });
  chk('★ El ⋮ ofrece Nueva receta · Importar desde Excel · Publicar recetario · Exportar a Excel (≥ 44 px, dentro de la pantalla)',
      b.acc.join() === 'nueva,importar,publicar,exportar' && /Importar desde Excel/.test(b.txt[1]) && /Exportar a Excel/.test(b.txt[3]) && b.altos.every(h => h >= 44) && b.dentro, JSON.stringify(b));
  chk('★ «Nueva» y «Publicar» ya no están en la barra superior', await p.evaluate(() => !document.querySelector('#headerActions [onclick="openRecetaModal()"], #headerActions [onclick="publicarRecetarioFirestore()"]')));
  chk('El foco entra al menú y no abre ningún ⋮ de receta', b.foco === 'nueva' && !b.recetaAbierta, JSON.stringify(b));
  await p.keyboard.press('ArrowDown');
  chk('Flecha abajo → «Importar desde Excel»', await p.evaluate(() => document.activeElement.getAttribute('data-rch-accion') === 'importar'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(80);
  const llam = await p.evaluate(() => { window.__ll = []; const o1 = window.openRecetaModal, o2 = window.publicarRecetarioFirestore;
    window.openRecetaModal = () => window.__ll.push('nueva'); window.publicarRecetarioFirestore = () => { window.__ll.push('publicar'); return Promise.resolve(); };
    for (const a of ['nueva', 'publicar']) { document.getElementById('rchMenuBtn').click(); document.querySelector('[data-rch-accion="' + a + '"]').click(); }
    window.openRecetaModal = o1; window.publicarRecetarioFirestore = o2; return window.__ll.join(); });
  chk('★ «Nueva receta» → openRecetaModal() y «Publicar recetario» → publicarRecetarioFirestore() (las de siempre)', llam === 'nueva,publicar', llam);
  await p.click('#rchMenuBtn'); await p.waitForTimeout(80);
  await p.keyboard.press('Escape'); await p.waitForTimeout(80);
  chk('Escape cierra y devuelve el foco al ⋮', await p.evaluate(() => document.getElementById('rchMenuLista').hidden && document.activeElement.id === 'rchMenuBtn'));

  // ── B · Exportar desde el ⋮ ────────────────────────────────────────────
  await p.click('#rchMenuBtn');
  const [desc] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('[data-rch-accion="exportar"]')]);
  const archivo = path.join(tmp, desc.suggestedFilename());
  await desc.saveAs(archivo);
  const wb = XLSX.read(fs.readFileSync(archivo), { type: 'buffer' });
  const filas = XLSX.utils.sheet_to_json(wb.Sheets.Recetas || {}, { header: 1 });
  chk('★ «Exportar a Excel» descarga Recetario_BarInventory_AAAA-MM-DD.xlsx con la hoja «Recetas»',
      /^Recetario_BarInventory_\d{4}-\d{2}-\d{2}\.xlsx$/.test(desc.suggestedFilename()) && wb.SheetNames[0] === 'Recetas' && wb.SheetNames.includes('Instrucciones'), desc.suggestedFilename() + ' ' + wb.SheetNames);
  chk('El archivo trae una fila por insumo (3 + 1 de la receta sin insumos + 1) y la cabecera', filas.length === 1 + 5 && filas[0][0] === 'PV' && filas[0][8] === 'Almacén', JSON.stringify(filas.slice(0, 2)));
  chk('Aviso: «3 receta(s) exportadas…» y el menú se cierra', await p.evaluate(() => window.__toasts.some(t => /3 receta\(s\) exportadas a Recetario_BarInventory_/.test(t)) && document.getElementById('rchMenuLista').hidden), await p.evaluate(() => window.__toasts.join(' | ')));

  // ── C · Importar ESE archivo desde el ⋮ ────────────────────────────────
  await p.click('#rchMenuBtn');
  const [chooser] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.click('[data-rch-accion="importar"]')]);
  await chooser.setFiles(archivo);
  await p.waitForFunction(() => recetarioImportView === 'vista_previa', null, { timeout: 8000 }).catch(() => null);
  const prev = await p.evaluate(() => { const x = _recetarioImportPendiente; return x && { n: x.recetas.length, nuevas: x.recetas.filter(r => r.esNueva).length,
    inc: x.recetas.reduce((s, r) => s + r.incidencias.length, 0), sinPV: x.filasSinPV, fuera: x.lineasFueraDeAlcance, vista: document.getElementById('tabContent').innerText.slice(0, 300) }; });
  chk('★ Importar el archivo exportado → vista previa con las 3 recetas como actualización, 0 nuevas, 0 incidencias, 0 filas descartadas',
      prev && prev.n === 3 && prev.nuevas === 0 && prev.inc === 0 && prev.sinPV === 0 && prev.fuera === 0, JSON.stringify(prev));
  await p.click('button[onclick="confirmarImportacionRecetario()"]'); await p.waitForTimeout(300);
  const desp = await p.evaluate(() => {
    const quita = (r) => ({ id: r.id, pv: r.pv, nombre: r.nombre, categoria: r.categoria, activa: r.activa, metodo: r.metodo || '', cristaleria: r.cristaleria || '',
      ingredientes: (r.ingredientes || []).map(i => ({ p: String(i.productoId), c: Number(i.cantidad), u: i.uom || '' })) });
    return { iguales: JSON.stringify(recetas.map(quita)) === JSON.stringify(window.__origen.map(quita)), n: recetas.length,
      vista: recetarioImportView, publicar: !!document.getElementById('rcImpPublicar'), texto: document.getElementById('tabContent').innerText };
  });
  chk('★ Tras confirmar, el recetario queda IDÉNTICO (mismas 3 recetas, mismos insumos y cantidades; método y cristalería intactos)', desp.iguales && desp.n === 3, JSON.stringify(desp).slice(0, 400));
  chk('El resultado dice «Sin incidencias»', /Sin incidencias/.test(desp.texto), desp.texto.slice(0, 300));
  chk('★ Sugiere publicar: «Publica el recetario para que todos vean la última actualización» + botón «Publicar recetario ahora»',
      desp.publicar && /Publica el recetario para que todos vean la última actualización/.test(desp.texto), desp.texto.slice(0, 300));
  const pub = await p.evaluate(async () => { window.__pub = 0; window.publicarRecetarioFirestore = () => { window.__pub++; return Promise.resolve(); }; document.getElementById('rcImpPublicar').click(); await new Promise(r => setTimeout(r, 50)); return window.__pub; });
  chk('«Publicar recetario ahora» llama a publicarRecetarioFirestore()', pub === 1);

  // ── D · Permisos ───────────────────────────────────────────────────────
  await p.evaluate(() => { cerrarResultadoImportacionRecetario(); _authzState.roleId = 'BARTENDER'; _authzState.permissions = new Set(['recipe.read']); renderTab(); }); await p.waitForTimeout(200);
  chk('★ Con solo recipe.read: el ⋮ ofrece únicamente «Exportar a Excel» (Nueva, Importar y Publicar exigen recipe.edit)',
      await p.evaluate(() => [...document.querySelectorAll('#rchMenuLista [data-rch-accion]')].map(i => i.getAttribute('data-rch-accion')).join() === 'exportar'));
  const negado = await p.evaluate(() => { window.__toasts = []; recetarioImportarExcel(); return window.__toasts.join(); });
  chk('…y llamar al importador directo tampoco pasa', /No tienes permiso para importar recetas/.test(negado), negado);
  await ctx.close();

  // ── E · Contraste AA y tamaños ─────────────────────────────────────────
  for (const tema of ['dark', 'light']) {
    ({ p, ctx } = await abrir(412, 915, tema));
    await p.click('#rchMenuBtn'); await p.waitForTimeout(350);
    const c = await p.evaluate(() => {
      const lum = (rgb) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(rgb[0]) + .7152 * f(rgb[1]) + .0722 * f(rgb[2]); };
      const num = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const efectivo = (el) => { let base = [255, 255, 255]; const cad = []; for (let e = el; e; e = e.parentElement) cad.push(e);
        for (let i = cad.length - 1; i >= 0; i--) { const c = num(getComputedStyle(cad[i]).backgroundColor); if (c.length < 3) continue; const al = c.length === 4 ? c[3] : 1; if (al > 0) base = [0, 1, 2].map(k => c[k] * al + base[k] * (1 - al)); } return base; };
      const cr = (el) => { const a = lum(num(getComputedStyle(el).color).slice(0, 3)), b = lum(efectivo(el)); return +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(2); };
      document.activeElement.blur();
      return ['nueva', 'importar', 'publicar', 'exportar'].map(s => [s, cr(document.querySelector('[data-rch-accion="' + s + '"] span'))]);
    });
    chk('★ Tema ' + tema + ': opciones del ⋮ con contraste ≥ 4.5:1', c.every(x => x[1] >= 4.5), JSON.stringify(c));
    await ctx.close();
  }
  for (const [w, h] of [[360, 780], [1440, 900]]) {
    ({ p, ctx } = await abrir(w, h, 'dark'));
    await p.click('#rchMenuBtn'); await p.waitForTimeout(150);
    const m = await p.evaluate(() => { const r = document.getElementById('rchMenuLista').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), ancho: innerWidth, desborde: document.documentElement.scrollWidth > innerWidth }; });
    chk('El menú del Recetario cabe a ' + w + ' px, sin desplazamiento horizontal', m.l >= 0 && m.r <= m.ancho && !m.desborde, JSON.stringify(m));
    await ctx.close();
  }

  // ── F · Catálogo: «Publicar ahora» cuando la publicación automática falló ─
  ({ p, ctx } = await abrir(412, 915, 'dark'));
  const cat = await p.evaluate(async () => {
    _impResultado = { seccion: 'catalogo', ok: true, stats: { nuevos: 2, actualizados: 5 }, publicado: false, archivo: 'catalogo.xlsx' };
    importarSeccion = 'catalogo'; _impPendiente = null; activeTab = 'importar'; renderTab();
    const antes = { boton: !!document.getElementById('impPublicarCatalogo'), texto: document.getElementById('tabContent').innerText };
    window.__pubCat = 0; window.publicarCatalogoFirestore = () => { window.__pubCat++; return Promise.resolve(true); };
    const dbAntes = _db; _db = _db || {};   // simula conexión (la publicación real está sustituida arriba)
    const ok = await importarPublicarCatalogo();
    _db = dbAntes;
    return { antes, ok, llamadas: window.__pubCat, despues: { boton: !!document.getElementById('impPublicarCatalogo'), texto: document.getElementById('tabContent').innerText } };
  });
  chk('★ Catálogo importado sin poder publicar: «Publica para que todos vean la última actualización» + botón «Publicar ahora»',
      cat.antes.boton && /Publica para que todos vean la última actualización/.test(cat.antes.texto), cat.antes.texto.slice(0, 300));
  chk('★ «Publicar ahora» publica y el resultado cambia a «Publicado a todos los dispositivos»',
      cat.ok === true && cat.llamadas === 1 && !cat.despues.boton && /Publicado a todos los dispositivos/.test(cat.despues.texto), JSON.stringify({ ok: cat.ok, n: cat.llamadas, t: cat.despues.texto.slice(0, 200) }));
  const cat2 = await p.evaluate(() => { _impResultado = { seccion: 'catalogo', ok: true, stats: {}, publicado: true }; renderTab(); return !!document.getElementById('impPublicarCatalogo'); });
  chk('Si ya se publicó solo (lo normal), no aparece el botón', cat2 === false);
  await ctx.close();

  chk('Sin errores de JavaScript en toda la prueba', errs.length === 0, errs.join(' | '));
  await nav.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + (c.d || ''))));
  const f = C.filter(c => !c.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
  process.exit(f ? 1 : 0);
})();

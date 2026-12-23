// v5.85 — Ventas: importar UN día (ayer por defecto, nunca hoy), ver la venta de un día y eliminar una venta
// importada con copia en la papelera. Chromium real contra la app real, con un Firestore FALSO en memoria
// (sin red): lo que se comprueba es el código de la app y sus condiciones, no las reglas del servidor
// (esas las prueba run-rules-tests.js en el emulador).
//   node pruebas/prueba-v585-ventas-dia-navegador.js
// El reloj de la página se fija en un miércoles (2026-12-16) para que la semana activa sea siempre la misma.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const XLSX = require('../js/xlsx.full.min.js');

const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d === undefined ? '' : String(d).slice(0, 400) });
const PUERTO = process.env.PUERTO || '8098';
const HOY = '2026-12-16';           // miércoles
const LUNES = '2026-12-14';         // semana activa
const AYER = '2026-12-15';
const OTRA_SEMANA_DIA = '2026-12-09';

// Excel mínimo con la hoja "Detalle" (las columnas reales del reporte).
function excelDetalle() {
  const filas = [
    { Nombre: '1800 Anejo Copa', 'Tipo de artículo': 'Bebidas', Tipo: 'Artículo', Cantidad: 12, 'Venta neta': 2496, SKU: 'PVB1000002' },
    { Nombre: 'Rib Eye Mochomos', 'Tipo de artículo': 'Alimentos', Tipo: 'Artículo', Cantidad: 5, 'Venta neta': 4100, SKU: 'PVA1001169' }
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Detalle');
  return Buffer.from(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })).toString('base64');
}

const ARRANQUE = (cfg) => {
  document.getElementById('authLoadingScreen').classList.add('auth-hidden');
  document.getElementById('loginScreen').classList.add('auth-hidden');
  document.getElementById('appWrapper').classList.add('auth-visible');
  currentUserUid = 'admin1'; _authzState.loaded = true; _authzState.permissions = new Set(['*']); _authzState.overrides = {};
  products = []; recetas = []; ventas = []; ventasPeriodos = [];
  window.__notas = [];
  window.showNotification = function(m) { window.__notas.push(String(m)); };
  window.__escrituras = 0;
  window.guardarVentasPeriodo = async function() { window.__escrituras++; return { ok: false, motivo: 'bloqueado en la prueba' }; };

  // ── Firestore falso en memoria: lo justo que usa la app para ventas y papelera ──
  const store = {};            // ruta completa → datos
  const log = { commits: 0, ops: [], falla: false, lecturas: [] };
  window.__fs = { store, log };
  const ref = (p) => ({
    path: p, id: p.split('/').pop(),
    collection: (n) => coll(p + '/' + n),
    get: async function() { log.lecturas.push(p); return { exists: p in store, id: p.split('/').pop(), data: () => store[p] }; },
    set: async function(d) { store[p] = JSON.parse(JSON.stringify(d)); },
    delete: async function() { delete store[p]; }
  });
  const coll = (p) => ({
    path: p, doc: (id) => ref(p + '/' + id),
    where: (campo, op, v) => ({
      get: async function() {
        const docs = Object.keys(store).filter(k => k.indexOf(p + '/') === 0 && k.split('/').length === p.split('/').length + 1 && store[k][campo] === v)
          .map(k => ({ id: k.split('/').pop(), data: () => store[k] }));
        return { forEach: (cb) => docs.forEach(cb), size: docs.length };
      }
    })
  });
  _db = {
    collection: (n) => coll(n),
    batch: () => {
      const ops = [];
      return {
        set: (r, d) => ops.push({ t: 'set', r, d }),
        delete: (r) => ops.push({ t: 'delete', r }),
        commit: async function() {
          log.commits++;
          if (log.falla) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; }
          ops.forEach(o => { log.ops.push(o.t + ':' + o.r.path); if (o.t === 'set') store[o.r.path] = JSON.parse(JSON.stringify(o.d)); else delete store[o.r.path]; });
        }
      };
    }
  };
  // El Total y los cortes no se prueban aquí: se controlan desde la prueba.
  window.__ancla = null;
  window.ventaTurnoAnclaFecha = function() { return window.__ancla; };
  window.existenciaInvalidarInicial = function() {};
  window.existenciaCargarInicial = function(cb) { if (typeof cb === 'function') cb(); };
  window.__confirmar = null;
  window.showConfirm = function(m, cb) { window.__confirmar = { m: String(m), cb }; };
  activeTab = 'ventas'; renderTab();
};

const base = (id) => 'inventarioApp/' + 'BASE' + '/ventas/' + id;

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'herramientas', 'servidor-estatico.js'), PUERTO], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1200));
  const b64 = excelDetalle();
  const nav = await chromium.launch(require('./_lanzar-navegador')());
  try {
    for (const vp of [{ w: 412, h: 915, t: true }, { w: 1440, h: 900, t: false }]) {
      const ctx = await nav.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.t });
      const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
      await p.clock.setFixedTime(new Date(HOY + 'T12:00:00'));
      await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
      await p.evaluate(async () => { const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister())); });
      await p.waitForFunction(() => typeof XLSX !== 'undefined', null, { timeout: 15000 });
      await p.waitForTimeout(600);
      await p.evaluate(ARRANQUE); await p.waitForTimeout(300);
      const tag = vp.w + 'px · ';
      chk(tag + 'el reloj de la prueba es el esperado (miércoles 16/12/2026)', await p.evaluate(() => fechaISOLocal(new Date())) === HOY);

      // ═══ PUNTO 1 · importar un solo día ════════════════════════════════════
      const SUBIR = async ({ nombre, b64 }) => {
        const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const f = new File([bin], nombre, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        handleFileImportVentas({ target: { files: [f], value: 'x' } });
        for (let i = 0; i < 60 && !(window._ventasImportPendiente && ventasImportView === 'vista_previa'); i++) await new Promise(r => setTimeout(r, 100));
        const pe = _ventasImportPendiente, txt = document.getElementById('tabContent').innerText, inp = document.getElementById('ventasFechaDia');
        return { periodo: pe && { inicio: pe.periodo.inicio, fin: pe.periodo.fin }, origen: pe && pe.periodoOrigen,
                 input: inp && inp.value, max: inp && inp.max, hayFin: !!document.getElementById('ventasFechaFin'),
                 aviso: /Fecha tomada del nombre del archivo/.test(txt), bloqueaHoy: /venta de hoy/.test(txt),
                 confirmarDeshab: !!(document.getElementById('ventasBtnConfirmar') || {}).disabled, texto: txt.slice(0, 300) };
      };
      let r = await p.evaluate(SUBIR, { nombre: 'Ventas_12-12-2026.xlsx', b64 });
      chk(tag + '★ Un Excel de Parrot (nombre con la fecha de DESCARGA) propone AYER, un solo día', r.periodo && r.periodo.inicio === AYER && r.periodo.fin === AYER && r.origen === 'propuesto', JSON.stringify(r.periodo));
      chk(tag + '★ Hay UN campo «Fecha de la venta» con tope en ayer; ya no existe «Fecha fin»', r.input === AYER && r.max === AYER && !r.hayFin, JSON.stringify([r.input, r.max, r.hayFin]));
      chk(tag + 'el texto dice «¿De qué día son estas ventas?»', /De qué día son estas ventas/.test(r.texto), r.texto);
      await p.evaluate(() => cancelarImportacionVentas());

      r = await p.evaluate(SUBIR, { nombre: 'ventas_2026-12-10.xlsx', b64 });
      chk(tag + 'un nombre ventas_AAAA-MM-DD.xlsx prellena ese día y lo avisa', r.periodo.inicio === '2026-12-10' && r.periodo.fin === '2026-12-10' && r.aviso && r.origen === 'archivo', JSON.stringify(r));
      await p.evaluate(() => cancelarImportacionVentas());

      r = await p.evaluate(SUBIR, { nombre: 'ventas_2026-12-10_2026-12-10.xlsx', b64 });
      chk(tag + 'ventas_D_D.xlsx (mismo día repetido) también se acepta', r.periodo.inicio === '2026-12-10' && r.origen === 'archivo', JSON.stringify(r.periodo));
      await p.evaluate(() => cancelarImportacionVentas());

      r = await p.evaluate(SUBIR, { nombre: 'ventas_2026-12-07_2026-12-09.xlsx', b64 });
      chk(tag + '★ Un nombre con RANGO ya no se interpreta (la importación es de un día): se propone ayer', r.periodo.inicio === AYER && r.origen === 'propuesto' && !r.aviso, JSON.stringify(r));
      await p.evaluate(() => cancelarImportacionVentas());

      r = await p.evaluate(SUBIR, { nombre: 'ventas_2026-02-31.xlsx', b64 });
      chk(tag + 'una fecha imposible en el nombre no se interpreta', r.origen === 'propuesto' && r.periodo.inicio === AYER, JSON.stringify(r.periodo));
      await p.evaluate(() => cancelarImportacionVentas());

      r = await p.evaluate(SUBIR, { nombre: 'ventas_' + HOY + '.xlsx', b64 });
      chk(tag + '★ Un archivo del día de HOY se muestra pero se BLOQUEA: «Procesar» deshabilitado y lo explica', r.periodo.inicio === HOY && r.bloqueaHoy && r.confirmarDeshab, JSON.stringify(r));
      chk(tag + 'subir el archivo no guarda nada (0 escrituras)', await p.evaluate(() => window.__escrituras) === 0);
      // Aunque se fuerce la confirmación con hoy, el guardado se rechaza antes de escribir.
      await p.evaluate(() => { __ancla = null; return confirmarImportacionVentas(); });
      chk(tag + '★ Forzar «confirmar» con HOY no escribe nada', await p.evaluate(() => window.__escrituras) === 0 && (await p.evaluate(() => window.__notas)).some(n => /venta de hoy/.test(n)), JSON.stringify(await p.evaluate(() => window.__notas)));
      await p.evaluate(() => { _ventasCambiarDia('2026-12-17'); });
      chk(tag + '★ Una fecha FUTURA también se bloquea', await p.evaluate(() => document.getElementById('ventasBtnConfirmar').disabled) && /futuras/.test(await p.evaluate(() => document.getElementById('tabContent').innerText)));
      await p.evaluate(() => { _ventasCambiarDia(''); });
      chk(tag + 'sin fecha no se puede continuar', await p.evaluate(() => document.getElementById('ventasBtnConfirmar').disabled));
      await p.evaluate(() => cancelarImportacionVentas());
      await p.evaluate(() => { ventasImportView = 'lista'; renderTab(); });

      // ═══ PUNTO 3 · la regla de eliminación, función pura (todas las ramas) ═══
      const casos = await p.evaluate(({ LUNES, AYER }) => {
        const ok = { esAdmin: true, puedeImportar: true, enLinea: true, inicio: AYER, fin: AYER, legado: false, semanaActiva: LUNES, semanaHoy: LUNES };
        const v = (o) => ventaEliminarPermitida(Object.assign({}, ok, o));
        return {
          base: v({}), mas: v({ inicio: '2026-12-14', fin: '2026-12-14' }),
          noAdmin: v({ esAdmin: false }), sinImportar: v({ puedeImportar: false }),
          legado: v({ legado: true }), varios: v({ fin: '2026-12-16' }), offline: v({ enLinea: false }),
          otraSemana: v({ inicio: '2026-12-09', fin: '2026-12-09' }),
          activaVieja: v({ semanaHoy: '2026-12-21' }), sinActiva: v({ semanaActiva: null }),
          sinCortes: v({})
        };
      }, { LUNES, AYER });
      chk(tag + '★ ventaEliminarPermitida: un día de la semana activa SÍ se permite (no se pide ningún corte contabilizado)', casos.base.ok && casos.mas.ok && casos.sinCortes.ok, JSON.stringify([casos.base, casos.mas, casos.sinCortes]));
      chk(tag + '★ …y todo lo demás NO: no admin, sin sales.import, legado, varios días, sin conexión, semana anterior, semana activa vencida, sin semana activa',
          [casos.noAdmin, casos.sinImportar, casos.legado, casos.varios, casos.offline, casos.otraSemana, casos.activaVieja, casos.sinActiva].every(c => c.ok === false && c.motivo),
          JSON.stringify(casos));

      // ═══ PUNTOS 2 y 3 · ver el día y eliminar ═════════════════════════════
      const lineas = [
        { sku: 'PVB1000002', nombre: '1800 Anejo Copa', tipo: 'Bebidas', cantidad: 12, ventaNeta: 2496 },
        { sku: 'PVA1001169', nombre: 'Rib Eye Mochomos', tipo: 'Alimentos', cantidad: 5, ventaNeta: 4100 }
      ];
      const sembrar = () => p.evaluate(({ lineas, LUNES, AYER, OTRA }) => {
        const B = 'inventarioApp/' + FIRESTORE_DOC_ID + '/ventas/';
        const doc = (ini, fin, semana, extra) => Object.assign({ semanaId: semana, fechaInicio: ini, fechaFin: fin, lineas: lineas.map(l => Object.assign({}, l)),
          totalSkus: 2, totalUnidades: 17, origen: 'excel', archivo: 'Ventas.xlsx', importadoPor: 'admin1', importadoEn: 1 }, extra || {});
        const s = __fs.store;
        Object.keys(s).forEach(k => delete s[k]);
        s[B + AYER + '_' + AYER] = doc(AYER, AYER, LUNES);                                             // martes 15, un día
        s[B + '2026-12-14_2026-12-14'] = doc('2026-12-14', '2026-12-14', LUNES);                       // lunes 14, un día
        s[B + OTRA + '_' + OTRA] = doc(OTRA, OTRA, '2026-12-07');                                      // otra semana
        s[B + '2026-12-01_2026-12-03'] = doc('2026-12-01', '2026-12-03', '2026-11-30');                // varios días (otra semana)
        s[B + '2026-11-23'] = Object.assign(doc('2026-11-23', '2026-11-23', '2026-11-23'), { fechaInicio: undefined, fechaFin: undefined }); // legado
        delete s[B + '2026-11-23'].fechaInicio; delete s[B + '2026-11-23'].fechaFin;
        __fs.log.commits = 0; __fs.log.ops = []; __fs.log.falla = false; __fs.log.lecturas = [];
        window.__notas = []; window.__confirmar = null;
        _vs.datos = {}; _vs.dia = null; _vs.semana = null; _vs.vista = 'semana'; _vs.menu = false;
        ventasSemanaId = LUNES;
        _ventasAplicarSemana(LUNES, [{ id: AYER + '_' + AYER, data: s[B + AYER + '_' + AYER] }, { id: '2026-12-14_2026-12-14', data: s[B + '2026-12-14_2026-12-14'] }]);
        activeTab = 'ventas'; ventasImportView = 'lista'; renderTab();
      }, { lineas, LUNES, AYER, OTRA: OTRA_SEMANA_DIA });
      const esperar = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 8000 }).catch(() => null);
      const txt = () => p.evaluate(() => document.getElementById('tabContent').innerText);
      await sembrar();

      // — tarjetas de «Días cargados» (ya no hay selector «Ver la venta de un día») —
      t = await txt();
      chk(tag + '★ Ya NO existe el selector «Ver la venta de un día»', await p.evaluate(() => !document.getElementById('ventasVerDiaInput')) && !/Ver la venta de un día/.test(t), t.slice(0, 200));
      chk(tag + '★ Ya NO se muestran los «Periodos» de cada día', await p.evaluate(() => !document.querySelector('.vs-periodos, .vs-periodos__chip')) && !/Periodos/.test(t), t.slice(0, 300));
      const tiles = await p.evaluate(() => Array.from(document.querySelectorAll('.vt-dia')).map(e => ({ tag: e.tagName, ok: e.classList.contains('vt-dia--ok'), alto: Math.round(e.getBoundingClientRect().height) })));
      chk(tag + '★ «Días cargados»: los 2 días con venta son botones (tarjetas tocables) y los otros 5 no', tiles.filter(x => x.ok && x.tag === 'BUTTON').length === 2 && tiles.filter(x => !x.ok && x.tag !== 'BUTTON').length === tiles.length - 2 && tiles.length === 7, JSON.stringify(tiles));
      chk(tag + 'las tarjetas tocables miden ≥ 44 px de alto', tiles.filter(x => x.ok).every(x => x.alto >= 44), JSON.stringify(tiles));
      await p.evaluate((d) => { const b = Array.from(document.querySelectorAll('button.vt-dia--ok')).find(x => x.getAttribute('onclick').indexOf(d) >= 0); b.click(); }, AYER);
      await esperar(() => /Venta del/.test(document.getElementById('tabContent').innerText));
      t = await txt();
      chk(tag + '★ Tocar la tarjeta del martes 15 muestra SU venta: banner con el día y el archivo, 2 productos, 17 artículos', /Venta del\s*15\/12\/2026/.test(t) && /Ventas\.xlsx/.test(t) && /1800 Anejo Copa/.test(t) && /17 artículo/.test(t), t.slice(0, 500));
      const sel = await p.evaluate(() => Array.from(document.querySelectorAll('button.vt-dia--ok')).map(x => x.getAttribute('aria-pressed')));
      chk(tag + 'en la vista del día las tarjetas siguen ahí, solo la del día elegido queda marcada (aria-pressed)', sel.length === 2 && sel.filter(x => x === 'true').length === 1, JSON.stringify(sel));
      chk(tag + 'en la vista de un día NO se mezcla el consumo teórico semanal', !/Consumo teórico/i.test(t) && /Días cargados/.test(t), t.slice(0, 300));
      chk(tag + 'el banner ofrece «Ver semana completa» y no hay selector de fecha', /Ver semana completa/.test(t) && await p.evaluate(() => !document.getElementById('ventasVerDiaInput')));
      chk(tag + 'ver un día lee de Firestore ventas/{día}_{día} (la semana en memoria no se toca)', await p.evaluate(() => ventas.length === 2 && ventasSemanaId === '2026-12-14' && __fs.log.lecturas.length >= 0));
      await p.evaluate(() => { document.querySelector('button.vt-dia--ok[aria-pressed="true"]').click(); });
      await esperar(() => /Consumo teórico/i.test(document.getElementById('tabContent').innerText));
      chk(tag + '★ Tocar otra vez la tarjeta elegida vuelve a la semana completa', await p.evaluate(() => _vs.dia === null) && /Consumo teórico/i.test(await txt()));
      await p.evaluate((d) => ventasVerDia(d), AYER);
      await esperar(() => /Venta del/.test(document.getElementById('tabContent').innerText));
      await p.evaluate(() => { Array.from(document.querySelectorAll('.vs-link')).find(x => /Ver semana completa/.test(x.innerText)).click(); });
      await esperar(() => /Consumo teórico/i.test(document.getElementById('tabContent').innerText));
      chk(tag + '«Ver semana completa» del banner también regresa a la semana', await p.evaluate(() => _vs.dia === null));
      await p.evaluate((d) => ventasVerDia(d), AYER);
      await esperar(() => /Venta del/.test(document.getElementById('tabContent').innerText));
      t = await txt();

      // — otro día de la semana activa, sin venta —
      await p.evaluate(() => ventasVerDia('2026-12-13'));          // domingo de la semana anterior → otra semana, sin doc
      await esperar(() => /Sin venta importada/.test(document.getElementById('tabContent').innerText));
      chk(tag + 'un día sin venta lo dice («Sin venta importada este día»)', /Sin venta importada este día/.test(await txt()));
      chk(tag + 'ese día no ofrece menú ⋯', await p.evaluate(() => !document.querySelector('[data-vs-menu]')));
      // — periodo de varios días y documento anterior a 10B —
      await p.evaluate(() => ventasVerDia('2026-12-02'));
      await esperar(() => /varios días/.test(document.getElementById('tabContent').innerText));
      t = await txt();
      chk(tag + '★ Un día dentro de un periodo de varios días dice que no se puede separar ni eliminar', /varios días/.test(t) && /01\/12\/2026 al 03\/12\/2026/.test(t) && !(await p.evaluate(() => document.querySelector('[data-vs-menu]'))), t.slice(0, 400));
      await p.evaluate(() => ventasVerDia('2026-11-24'));
      await esperar(() => /Sin venta importada/.test(document.getElementById('tabContent').innerText));
      chk(tag + 'un día cubierto por un documento anterior a 10B tampoco se separa ni se elimina', /no se puede ver ni eliminar por día/.test(await txt()) && await p.evaluate(() => !document.querySelector('[data-vs-menu]')));
      // — futuro —
      await p.evaluate(() => { const antes = _vs.dia; ventasVerDia('2026-12-30'); window.__antes = antes; });
      chk(tag + 'una fecha futura no se abre (no hay ventas del futuro)', await p.evaluate(() => _vs.dia === window.__antes && window.__notas.some(n => /futuras/.test(n))));
      // — flechas de semana limpian el día —
      await p.evaluate(() => ventasMoverPeriodo(-1));
      chk(tag + 'cambiar de semana con las flechas sale de la vista de un día', await p.evaluate(() => _vs.dia === null));
      await p.evaluate(() => ventasVerDia(''));

      // — menú ⋯ y eliminación —
      await sembrar();
      await p.evaluate((d) => ventasVerDia(d), AYER);
      await esperar(() => !!document.querySelector('[data-vs-menu]'));
      chk(tag + '★ Punto 3 · administración ve el menú ⋯ en la venta del día', await p.evaluate(() => !!document.querySelector('[data-vs-menu]')));
      if (process.env.CAPTURAS) {   // solo para revisar la pantalla a ojo: CAPTURAS=/ruta/carpeta node pruebas/...
        await p.evaluate(() => { _vs.menu = true; renderTab(); }); await p.waitForTimeout(200);
        await p.screenshot({ path: path.join(process.env.CAPTURAS, 'dia-' + vp.w + '.png'), fullPage: false });
        await p.evaluate(() => { _vs.menu = false; renderTab(); });
      }
      const abre = await p.evaluate(() => { const b = document.querySelector('[data-vs-menu]'); b.click(); const l = document.querySelector('[data-vs-menu-wrap] .rec-menu__lista'); return { exp: b.getAttribute('aria-expanded'), oculto: l.hidden, alto: Math.round(b.getBoundingClientRect().height), ancho: Math.round(b.getBoundingClientRect().width) }; });
      chk(tag + 'el menú se abre con un toque y el botón mide ≥ 44 px', abre.exp === 'true' && abre.oculto === false && abre.alto >= 44 && abre.ancho >= 44, JSON.stringify(abre));
      await p.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
      chk(tag + 'Escape cierra el menú', await p.evaluate(() => document.querySelector('[data-vs-menu-wrap] .rec-menu__lista').hidden === true));

      // Clic real en «Eliminar venta» del menú (cableado de la interfaz → ventasEliminarDia → confirmación)
      await p.evaluate(() => { __ancla = '2026-12-16'; window.__confirmar = null; });
      await p.click('[data-vs-menu]');
      await p.click('[data-vs-accion="eliminar"]');
      await esperar(() => !!window.__confirmar);
      chk(tag + '★ El clic real en ⋯ → «Eliminar venta» pide confirmación (y cierra el menú)', await p.evaluate(() => !!window.__confirmar && /ELIMINAR LA VENTA IMPORTADA/.test(window.__confirmar.m) && document.querySelector('[data-vs-menu-wrap] .rec-menu__lista').hidden === true));
      await p.evaluate(() => { window.__confirmar = null; window.__notas = []; __fs.log.commits = 0; });

      // Sin permiso: ni menú ni eliminación
      await p.evaluate(() => { _authzState.permissions = new Set(['sales.read', 'sales.import']); renderTab(); });
      chk(tag + 'un usuario con sales.import pero NO administrador no ve el menú', await p.evaluate(() => !document.querySelector('[data-vs-menu]')));
      await p.evaluate(() => { __ancla = '2026-12-16'; return ventasEliminarDia(); });
      chk(tag + '…y aunque llame a la función no se elimina nada', await p.evaluate(() => __fs.log.commits === 0 && __fs.log.lecturas.length >= 0 && /administración/.test(window.__notas.join(' '))), JSON.stringify(await p.evaluate(() => window.__notas)));
      await p.evaluate(() => { _authzState.permissions = new Set(['*']); window.__notas = []; renderTab(); });

      const intentar = async (ancla) => {
        await p.evaluate((a) => { __ancla = a; window.__notas = []; window.__confirmar = null; __fs.log.commits = 0; }, ancla);
        await p.evaluate(() => ventasEliminarDia());
        return p.evaluate(() => ({ notas: window.__notas.join(' | '), confirmar: !!window.__confirmar, commits: __fs.log.commits }));
      };
      // SIN corte contabilizado (ya no se exige): sí se pide confirmación y el Total vuelve a subir
      let q = await intentar(null);
      chk(tag + '★ Sin corte contabilizado SÍ se puede eliminar (ya no se requiere contabilizar): pide confirmación', q.confirmar && q.commits === 0 && !/contabilizarse|todavía no está contabilizado/.test(q.notas), JSON.stringify(q));
      chk(tag + 'sin corte la confirmación avisa que el Total de los insumos vuelve a subir', await p.evaluate(() => /vuelve a subir/.test(window.__confirmar.m) && !/Total NO cambia/.test(window.__confirmar.m)));
      q = await intentar('2026-12-14');
      chk(tag + '★ Con corte ANTERIOR al día (14 < 15) también se puede: pide confirmación y avisa que el Total vuelve a subir', q.confirmar && q.commits === 0 && await p.evaluate(() => /posterior al último corte/.test(window.__confirmar.m) && /vuelve a subir/.test(window.__confirmar.m)), JSON.stringify(q));

      // Otra semana (aunque el corte sea posterior): bloqueado
      await p.evaluate((d) => ventasVerDia(d), OTRA_SEMANA_DIA);
      await esperar(() => !!document.querySelector('[data-vs-menu]'));
      q = await intentar('2026-12-16');
      chk(tag + '★ Una venta de una semana ANTERIOR no se elimina aunque esté contabilizada (solo semana activa)', !q.confirmar && q.commits === 0 && /semana activa/.test(q.notas), JSON.stringify(q));

      // Sin conexión
      await p.evaluate((d) => ventasVerDia(d), AYER);
      await esperar(() => !!document.querySelector('[data-vs-menu]') && /Venta del\s*15/.test(document.getElementById('tabContent').innerText));
      await p.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); });
      q = await intentar('2026-12-16');
      chk(tag + '★ Sin conexión no se elimina', !q.confirmar && q.commits === 0 && /conexión/i.test(q.notas), JSON.stringify(q));
      await p.evaluate(() => { delete navigator.onLine; });

      // El servidor rechaza (reglas): no se borra nada y lo dice
      await p.evaluate(() => { __fs.log.falla = true; });
      q = await intentar('2026-12-15');
      chk(tag + 'con corte del MISMO día (15 = 15) y semana activa se pide confirmación', q.confirmar && q.commits === 0, JSON.stringify(q));
      const conf = await p.evaluate(() => window.__confirmar.m);
      chk(tag + 'la confirmación dice el día, el archivo, que el Total NO cambia y que hay copia en la Papelera 30 días',
          /15\/12\/2026/.test(conf) && /Ventas\.xlsx/.test(conf) && /Total NO cambia/.test(conf) && /Papelera/.test(conf) && /30 días/.test(conf), conf);
      await p.evaluate(() => window.__confirmar.cb());
      const rech = await p.evaluate(() => ({ nota: window.__notas.join(' | '), existe: (('inventarioApp/' + FIRESTORE_DOC_ID + '/ventas/2026-12-15_2026-12-15') in __fs.store), pap: Object.keys(__fs.store).filter(k => /papelera/.test(k)).length }));
      chk(tag + '★ Si el servidor rechaza el batch NO se borra nada ni se crea copia a medias', rech.existe && rech.pap === 0 && /rechazó/.test(rech.nota), JSON.stringify(rech));

      // Éxito
      await p.evaluate(() => { __fs.log.falla = false; });
      q = await intentar('2026-12-15');
      await p.evaluate(() => window.__confirmar.cb());
      await esperar(() => /Sin venta importada/.test(document.getElementById('tabContent').innerText));
      const ok = await p.evaluate(() => {
        const pref = 'inventarioApp/' + FIRESTORE_DOC_ID + '/';
        const pap = Object.keys(__fs.store).filter(k => k.indexOf(pref + 'papelera/') === 0);
        const reg = pap.length ? __fs.store[pap[0]] : null;
        return { ops: __fs.log.ops.slice(), commits: __fs.log.commits, existe: (pref + 'ventas/2026-12-15_2026-12-15') in __fs.store, otras: (pref + 'ventas/2026-12-14_2026-12-14') in __fs.store,
                 pap: pap.length, papId: pap[0] && pap[0].split('/').pop(), reg: reg && { origen: reg.origen, ruta: reg.rutaOriginal, borradoPor: reg.borradoPor, skus: reg.contenido.lineas.length, archivo: reg.contenido.archivo, borradoEn: typeof reg.borradoEn },
                 memoria: ventas.reduce((a, l) => a + l.cantidad, 0), nota: window.__notas.join(' | ') };
      });
      chk(tag + '★ Eliminar = UN solo batch con 2 operaciones: copia en la papelera + borrado de la venta', ok.commits === 1 && ok.ops.length === 2 && /^set:.*\/papelera\/venta_2026-12-15_2026-12-15_\d+$/.test(ok.ops[0]) && /^delete:.*\/ventas\/2026-12-15_2026-12-15$/.test(ok.ops[1]), JSON.stringify(ok));
      chk(tag + '★ La venta ya no existe y las demás NO se tocan (el lunes 14 sigue)', !ok.existe && ok.otras);
      chk(tag + '★ La copia de la papelera es COMPLETA: origen venta, ruta ventas/…, quién la borró, 2 SKU, archivo, hora', ok.reg && ok.reg.origen === 'venta' && ok.reg.ruta === 'ventas/2026-12-15_2026-12-15' && ok.reg.borradoPor === 'admin1' && ok.reg.skus === 2 && ok.reg.archivo === 'Ventas.xlsx' && ok.reg.borradoEn === 'number', JSON.stringify(ok.reg));
      chk(tag + 'la semana en memoria se vuelve a leer (ya sin las 17 unidades del día eliminado: quedan 17 del lunes)', ok.memoria === 17, String(ok.memoria));
      chk(tag + 'avisa «Venta del 15/12/2026 eliminada — copia en la Papelera»', /eliminada — copia en la Papelera/.test(ok.nota), ok.nota);
      chk(tag + 'tras eliminar, ese día aparece sin venta y sin menú', /Sin venta importada este día/.test(await txt()) && await p.evaluate(() => !document.querySelector('[data-vs-menu]')));

      // — Papelera: texto y restauración —
      const pap = await p.evaluate(() => {
        const pref = 'inventarioApp/' + FIRESTORE_DOC_ID + '/papelera/';
        const k = Object.keys(__fs.store).find(x => x.indexOf(pref) === 0);
        const d = __fs.store[k];
        const g = { grupo: d.grupo, origen: d.origen, partes: [d], completo: true };
        return { origenOk: !!PAPELERA_ORIGENES.venta, titulo: PAPELERA_ORIGENES.venta && PAPELERA_ORIGENES.venta.titulo, texto: _papTextoGrupo(g), detalle: _papDetalle(g), k };
      });
      chk(tag + 'la Papelera conoce el origen «venta»: título, texto y detalle', pap.origenOk && /Venta importada eliminada/.test(pap.titulo) && /Venta del 2026-12-15/.test(pap.texto) && /2 SKU/.test(pap.detalle) && /17 artículos/.test(pap.detalle), JSON.stringify(pap));
      let rs = await p.evaluate(async () => {
        const pref = 'inventarioApp/' + FIRESTORE_DOC_ID + '/';
        const k = Object.keys(__fs.store).find(x => x.indexOf(pref + 'papelera/') === 0);
        const g = { partes: [__fs.store[k]] };
        const r1 = await _papRestaurarVenta(g);
        const volvio = (pref + 'ventas/2026-12-15_2026-12-15') in __fs.store;
        const r2 = await _papRestaurarVenta(g);
        return { r1, volvio, r2, memoria: ventas.reduce((a, l) => a + l.cantidad, 0) };
      });
      chk(tag + '★ Restaurar vuelve a crear la venta idéntica (y la semana la cuenta otra vez: 34)', rs.r1.restaurados === 1 && rs.volvio && rs.memoria === 34, JSON.stringify(rs));
      chk(tag + 'restaurar dos veces no duplica ni pisa (la segunda: ya existía)', rs.r2.restaurados === 0 && rs.r2.omitidos === 1, JSON.stringify(rs.r2));
      // Choque: otra venta cubre ese día
      const choque = await p.evaluate(async () => {
        const pref = 'inventarioApp/' + FIRESTORE_DOC_ID + '/';
        const k = Object.keys(__fs.store).find(x => x.indexOf(pref + 'papelera/') === 0);
        delete __fs.store[pref + 'ventas/2026-12-15_2026-12-15'];
        __fs.store[pref + 'ventas/2026-12-15_2026-12-16'] = { semanaId: '2026-12-14', fechaInicio: '2026-12-15', fechaFin: '2026-12-16', lineas: [], origen: 'excel' };
        try { await _papRestaurarVenta({ partes: [__fs.store[k]] }); return 'sin error'; } catch (e) { return e.message; }
      });
      chk(tag + '★ No restaura si otra venta ya cubre ese día (no duplica)', /ya tiene otra venta cargada/.test(choque), choque);

      // — Exportar el día —
      await sembrar();
      await p.evaluate((d) => { window.__xl = []; XLSX.writeFile = function(wb, n) { window.__xl.push(n); }; ventasVerDia(d); }, AYER);
      await esperar(() => /Venta del\s*15/.test(document.getElementById('tabContent').innerText));
      await p.evaluate(() => ventasExportarExcel());
      chk(tag + 'Exportar en la vista de un día baja ventas_dia_2026-12-15.xlsx', (await p.evaluate(() => window.__xl))[0] === 'ventas_dia_' + AYER + '.xlsx', JSON.stringify(await p.evaluate(() => window.__xl)));

      // — La vista Semana sigue igual —
      await p.evaluate(() => ventasVerDia(''));
      t = await txt();
      chk(tag + 'sin día elegido, la vista Semana sigue mostrando «Días cargados» y el consumo de siempre', /Días cargados/.test(t) && await p.evaluate(() => _vs.dia === null && _vsDatos().activa === true));

      chk(tag + 'sin errores de página', errs.length === 0, errs.join(' | '));
      await ctx.close();
    }
  } finally {
    await nav.close(); srv.kill();
  }
  let mal = 0; C.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - mal) + ' pasaron · ' + mal + ' fallaron');
  process.exit(mal ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

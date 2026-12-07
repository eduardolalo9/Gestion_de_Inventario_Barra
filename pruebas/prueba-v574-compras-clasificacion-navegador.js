// v5.74 en la app real (Chromium): Compras con clasificación de líneas — Total · Inventario · Gasto · Otros
// (opción B autorizada por Eduardo, 7-dic-2026; la clase se elige en el paso 2 de importar).
//
// Vigila las dos mitades del trato:
//   · lo nuevo: los 4 botones (44 px+, con su importe), el filtro por línea (la lista, el resumen, la tarjeta «1 de 3
//     líneas» y el detalle siguen la clase), el paso 2 con Gasto/Otros por línea y por entrada, la memoria por código,
//     la columna «Clasificación» del Excel con la clase real, sin desborde a 360 / 412 px ni en PC, los dos temas;
//   · que no se rompió nada: Inventario + Gasto + Otros = Total (a centavo), las canceladas no suman, el filtro no
//     modifica las compras guardadas, una línea fuera del catálogo SIN clase (anteriores a v5.74) cuenta como Otros,
//     y las líneas del catálogo se guardan sin campo nuevo.
const { chromium } = require('playwright');
const path = require('path');
const XLSX = require(path.join(__dirname, '..', 'js', 'xlsx.full.min.js'));
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

const CAB = ['Folio', 'Doc SAP', 'Proveedor', 'Fecha', 'Código', 'Artículo', 'UoM', 'Almacén', 'Cantidad', 'Precio', 'Total línea'];
const ALM = '12 — BARRA MOCHOMOS MONTERREY';
function archivo(filas) {
  const ws = XLSX.utils.aoa_to_sheet([CAB].concat(filas));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Entrada');
  return Buffer.from(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
}
const ARCH1 = archivo([
  ['5001', '71001', 'P9 — SURTIDORA DEL NORTE', '2026-12-05', '1180001', 'TEQUILA DON JULIO 70', 'PZA', ALM, 2, 1480, 2960],
  ['5001', '71001', 'P9 — SURTIDORA DEL NORTE', '2026-12-05', 'GAS20', 'GAS LP CILINDRO 20 KG', 'PZA', ALM, 3, 450, 1350],
  ['5001', '71001', 'P9 — SURTIDORA DEL NORTE', '2026-12-05', 'DET01', 'DETERGENTE MULTIUSOS 5 L', 'PZA', ALM, 4, 85, 340]
]);
const ARCH2 = archivo([
  ['5002', '71002', 'P9 — SURTIDORA DEL NORTE', '2026-12-06', 'GAS20', 'GAS LP CILINDRO 20 KG', 'PZA', ALM, 1, 450, 450],
  ['5002', '71002', 'P9 — SURTIDORA DEL NORTE', '2026-12-06', 'DET01', 'DETERGENTE MULTIUSOS 5 L', 'PZA', ALM, 1, 85, 85]
]);

async function abrir(nav, ancho, alto, tema) {
  const ctx = await nav.newContext({ viewport: { width: ancho, height: alto } });
  await ctx.addInitScript(t => { try { localStorage.setItem('inventarioApp_theme', t); localStorage.setItem('inventarioApp_temaMarca', 'ultra-pro'); } catch (_) {} }, tema);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
  await p.evaluate(async () => {
    const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister()));
    const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k)));
  });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(900);
  await p.evaluate(() => {
    document.getElementById('authLoadingScreen').classList.add('auth-hidden');
    document.getElementById('loginScreen').classList.add('auth-hidden');
    document.getElementById('appWrapper').classList.add('auth-visible');
    currentUserUid = 'u'; currentUserRole = 'admin'; _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
    products = [{ id: '1180001', name: 'TEQUILA DON JULIO 70 700 ML', group: 'TEQUILA', unit: 'PZA', precio: 1480, stockByArea: {} },
                { id: 'VIC', name: 'CERVEZA VICTORIA 355 ML', group: 'CERVEZA', unit: 'PZA', precio: 19.5, stockByArea: {} }];
    const L = (id, q, c, extra) => Object.assign({ productoId: id, cantidadDocumento: q, unidadDocumento: 'PZA', cantidadInventario: q, unidadInventario: 'PZA', costoUnitario: c, importe: q * c, enCatalogo: true }, extra || {});
    const NC = (id, desc, q, c, cl) => ({ productoId: id, descripcionSap: desc, cantidadDocumento: q, unidadDocumento: 'PZA', cantidadInventario: q, costoUnitario: c, importe: q * c, enCatalogo: false, ...(cl ? { clasificacion: cl } : {}) });
    compras = [
      { compraId: 'C1', folio: 'CM-0007', origen: 'manual', proveedorNombre: 'DISTRIBUIDORA ALTOS', fecha: '2026-12-05', fechaIngreso: '2026-12-05', lineas: [L('1180001', 6, 1480)], importe: 8880 },
      { compraId: 'C2', folio: '4501', docSap: '4501', origen: 'excel', proveedorNombre: 'GRUPO MODELO', fecha: '2026-12-03', fechaIngreso: '2026-12-05',
        lineas: [L('VIC', 96, 19.5), NC('GAS20', 'GAS LP CILINDRO 20 KG', 5, 500, 'gasto'), NC('DET01', 'DETERGENTE MULTIUSOS 5 L', 4, 75)], importe: 1872 + 2500 + 300 },
      { compraId: 'C4', folio: '4499', docSap: '4499', origen: 'excel', proveedorNombre: 'GRUPO MODELO', fecha: '2026-12-02', fechaIngreso: '2026-12-02', lineas: [L('VIC', 48, 19.5)], importe: 936, cancelada: true, motivoCancelacion: 'Se importó duplicada' }];
    allUsersAuditoria = {}; _inventarioActivo = null; cart = []; _comprasFiltroClase = 'total'; _comprasFiltroProveedor = '';
    try { localStorage.removeItem('inventarioApp_comprasClase'); } catch (_) {}
    switchTab('compras');
  });
  await p.waitForTimeout(300);
  return { p, ctx, errs };
}
const dinero = (p) => p.evaluate(() => ({ tot: document.querySelector('#cp-resumen .cp-sum__tot b').textContent, etq: document.querySelector('#cp-resumen .cp-sum__etq').textContent,
  det: document.querySelector('#cp-resumen .cp-sum__det').textContent.replace(/\s+/g, ' '), cards: [...document.querySelectorAll('.cp-tarjeta')].map(t => t.getAttribute('data-compra-id')),
  cifras: [...document.querySelectorAll('.cp-tarjeta__cifras')].map(t => t.textContent.replace(/\s+/g, ' ')) }));

(async () => {
  const nav = await chromium.launch(require('./_lanzar-navegador')());

  // ═══ A · Honor Magic 7 Lite (412 px), oscuro: la lista ═══
  let { p, ctx, errs } = await abrir(nav, 412, 915, 'dark');
  const a = await p.evaluate(() => {
    const bs = [...document.querySelectorAll('.cp-cl .fvs-tab')];
    return { n: bs.length, txt: bs.map(b => b.textContent.replace(/\s+/g, ' ').trim()), h: bs.map(b => Math.round(b.getBoundingClientRect().height)),
      on: bs.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.getAttribute('data-cp-clase')),
      dentro: bs.every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), desborde: document.documentElement.scrollWidth > innerWidth,
      t: comprasTotalesPorClase(compras) };
  });
  chk('★ Cuatro botones: Total · Inventario · Gasto · Otros, cada uno con su importe', a.n === 4 && /^Total\$13,552\.00$/.test(a.txt[0]) && /^Inventario\$10,752\.00$/.test(a.txt[1]) && /^Gasto\$2,500\.00$/.test(a.txt[2]) && /^Otros\$300\.00$/.test(a.txt[3]), JSON.stringify(a.txt));
  chk('Los botones miden ≥ 44 px, caben en la pantalla y «Total» es el activo al empezar', a.h.every(h => h >= 44) && a.dentro && !a.desborde && a.on.join() === 'total', JSON.stringify([a.h, a.on]));
  chk('★ Inventario + Gasto + Otros = Total, a centavo (nada desaparece; la cancelada no suma)', Math.round((a.t.inventario.importe + a.t.gasto.importe + a.t.otros.importe) * 100) === Math.round(a.t.total.importe * 100) && a.t.total.importe === 13552, JSON.stringify(a.t));
  chk('★ Una línea fuera del catálogo SIN clase (anterior a v5.74) cuenta como Otros', a.t.otros.importe === 300 && a.t.otros.lineas === 1);
  const antes = await p.evaluate(() => JSON.stringify(compras));
  const t0 = await dinero(p);
  chk('Total: igual que antes (2 entradas vigentes, 4 líneas, $13,552.00, etiqueta sin clase)', t0.tot === '$13,552.00' && t0.etq === 'Total compras' && /2 entradas/.test(t0.det) && /4 líneas/.test(t0.det), JSON.stringify(t0));

  await p.click('[data-cp-clase="gasto"]'); await p.waitForTimeout(250);
  const g = await dinero(p);
  chk('★ Gasto: solo la entrada que tiene gasto, con su importe y «1 de 3 líneas»; el resumen lo dice', g.tot === '$2,500.00' && /Gasto/.test(g.etq) && g.cards.join() === 'C2' && /1 de 3 líneas/.test(g.cifras[0]) && /1 entrada/.test(g.det) && /1 línea/.test(g.det), JSON.stringify(g));
  await p.click('[data-cp-clase="otros"]'); await p.waitForTimeout(250);
  const o = await dinero(p);
  chk('★ Otros: la línea sin clase aparece aquí ($300.00)', o.tot === '$300.00' && o.cards.join() === 'C2' && /1 de 3 líneas/.test(o.cifras[0]), JSON.stringify(o));
  await p.click('[data-cp-clase="inventario"]'); await p.waitForTimeout(250);
  const inv = await dinero(p);
  // La lista siempre muestra también las canceladas (con su insignia): C4 aparece pero NO suma al total.
  chk('★ Inventario: las 2 entradas vigentes (+ la cancelada, que se ve pero no suma); la de 3 líneas dice «1 de 3»', inv.tot === '$10,752.00' && inv.cards.slice().sort().join() === 'C1,C2,C4' && /2 entradas/.test(inv.det) && /1 cancelada, no suma/.test(inv.det) && /1 de 3 líneas/.test(inv.cifras[1]), JSON.stringify(inv));
  chk('Inventario: la entrada solo de catálogo no dice «de» (1 línea, sin fracción)', /^1 línea/.test(inv.cifras.find(c => /8,880/.test(c)) || '') && !/ de /.test(inv.cifras.find(c => /8,880/.test(c)) || ''), JSON.stringify(inv.cifras));

  // El detalle sigue la clase
  await p.click('.cp-tarjeta[data-compra-id="C2"]'); await p.waitForTimeout(250);
  const d = await p.evaluate(() => ({ txt: document.querySelector('.cd-lista').innerText.replace(/\s+/g, ' '), tag: (document.querySelector('.cd-resumen .cd-tag') || {}).textContent || '', n: document.querySelectorAll('.cd-lista')[0].children.length }));
  chk('★ El detalle abre solo con las líneas de Inventario («Solo Inventario: 1 de 3») sin las de gasto', d.n === 1 && /VICTORIA|CERVEZA/.test(d.txt) && !/GAS LP/.test(d.txt) && /Solo Inventario: 1 de 3/.test(d.tag), JSON.stringify(d));
  await p.evaluate(() => comprasCerrarDetalle());
  await p.click('[data-cp-clase="gasto"]'); await p.waitForTimeout(200);
  await p.click('.cp-tarjeta[data-compra-id="C2"]'); await p.waitForTimeout(250);
  const d2 = await p.evaluate(() => document.querySelectorAll('.cd-lista')[0].innerText.replace(/\s+/g, ' '));
  chk('En Gasto el detalle muestra la línea y la marca «no está en el catálogo · Gasto»', /GAS LP/.test(d2) && /no está en el catálogo · Gasto/.test(d2) && !/VICTORIA/.test(d2), d2);
  await p.evaluate(() => comprasCerrarDetalle());

  // Búsqueda + proveedor + clase se combinan
  await p.click('[data-cp-clase="total"]'); await p.waitForTimeout(200);
  chk('★ Volver a Total devuelve las 2 entradas y las cifras de siempre', (await dinero(p)).tot === '$13,552.00');
  chk('★ Filtrar no modifica las compras guardadas (la proyección es una copia)', await p.evaluate(() => JSON.stringify(compras)) === antes);
  await p.click('[data-cp-clase="gasto"]'); await p.waitForTimeout(150);
  await p.fill('input[placeholder^="Buscar producto"]', 'victoria'); await p.waitForTimeout(350);
  chk('Búsqueda por producto dentro de Gasto: «victoria» no es gasto → sin resultados', (await dinero(p)).cards.length === 0);
  await p.fill('input[placeholder^="Buscar producto"]', 'gas lp'); await p.waitForTimeout(350);
  chk('…y «gas lp» sí aparece', (await dinero(p)).cards.join() === 'C2');
  await p.fill('input[placeholder^="Buscar producto"]', ''); await p.waitForTimeout(250);
  await p.selectOption('#cp-filtro-prov', { index: 1 }); await p.waitForTimeout(250);
  const pr = await p.evaluate(() => ({ btn: [...document.querySelectorAll('.cp-cl .fvs-tab')].map(b => b.textContent.replace(/\s+/g, ' ').trim()) }));
  chk('★ Los importes de los botones siguen al proveedor elegido (DISTRIBUIDORA ALTOS: solo Inventario $8,880.00)', /^Total\$8,880\.00$/.test(pr.btn[0]) && /^Gasto\$0\.00$/.test(pr.btn[2]), JSON.stringify(pr.btn));
  await p.selectOption('#cp-filtro-prov', ''); await p.waitForTimeout(200);

  // Exportación: la columna «Clasificación» con la clase real
  const ex = await p.evaluate(() => { _comprasFiltroClase = 'total';
    const f = comprasExportFilas(_comprasAlcance(), products).filas.map(x => x.codigo + ':' + x.clasificacion);
    _comprasFiltroClase = 'gasto'; const g = comprasExportFilas(_comprasAlcance(), products); _comprasFiltroClase = 'total';
    return { f, g: g.filas.map(x => x.codigo + ':' + x.clasificacion), gt: g.total }; });
  chk('★ El Excel trae la clase real por línea (Inventario / Gasto / Otros), ya no «Inventario» fijo', JSON.stringify(ex.f) === JSON.stringify(['1180001:Inventario', 'VIC:Inventario', 'GAS20:Gasto', 'DET01:Otros']) || ex.f.slice().sort().join() === ['1180001:Inventario', 'VIC:Inventario', 'GAS20:Gasto', 'DET01:Otros'].sort().join(), JSON.stringify(ex.f));
  chk('Con «Gasto» elegido el Excel solo lleva esa clase y su total = $2,500.00', JSON.stringify(ex.g) === JSON.stringify(['GAS20:Gasto']) && ex.gt === 2500, JSON.stringify(ex));
  chk('Sin errores de JavaScript (lista, 412 px)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // ═══ B · Paso 2 de importar: se clasifica ═══
  ({ p, ctx, errs } = await abrir(nav, 412, 915, 'light'));
  await p.evaluate(() => {
    window.__guardadas = [];
    comprasVerificarDuplicados = async (parsed) => { parsed.verificando = false; parsed.verificacionCompleta = true; };
    guardarCompra = async (c) => { window.__guardadas.push(JSON.parse(JSON.stringify(c))); return { ok: true, motivo: 'creada' }; };
  });
  await p.setInputFiles('#fileInputCompras', { name: 'entrada.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: ARCH1 });
  await p.waitForFunction(() => !!document.querySelector('.cp-nc'), null, { timeout: 6000 }); await p.waitForTimeout(250);
  const s2 = await p.evaluate(() => {
    const filas = [...document.querySelectorAll('.cp-nc__fila')];
    const btn = [...document.querySelectorAll('.cp-nc button')];
    return { n: filas.length, cab: document.querySelector('.cp-nc__cab').textContent.replace(/\s+/g, ' '),
      sel: filas.map(f => [...f.querySelectorAll('.fvs-tab')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent).join()),
      h: btn.map(b => Math.round(b.getBoundingClientRect().height)), desborde: document.documentElement.scrollWidth > innerWidth,
      txt: filas.map(f => f.textContent.replace(/\s+/g, ' ')) };
  });
  chk('★ El paso 2 lista SOLO las 2 líneas fuera del catálogo (la del catálogo no pide clase) y avisa que no suman al inventario', s2.n === 2 && /2 líneas fuera del catálogo/.test(s2.cab) && /no suman al inventario/.test(s2.cab), JSON.stringify(s2));
  chk('Cada línea nace en «Otros» (nunca queda sin clase) y los botones miden ≥ 44 px, sin desborde', s2.sel.join('|') === 'Otros|Otros' && s2.h.every(h => h >= 44) && !s2.desborde, JSON.stringify([s2.sel, s2.h]));
  await p.click('.cp-nc__fila >> nth=0 >> .fvs-tab >> nth=0'); await p.waitForTimeout(200);
  const s3 = await p.evaluate(() => [...document.querySelectorAll('.cp-nc__fila')].map(f => [...f.querySelectorAll('.fvs-tab')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent).join()));
  chk('★ Elegir «Gasto» en una línea cambia solo esa línea', s3.join('|') === 'Gasto|Otros', JSON.stringify(s3));
  await p.click('.cp-nc__todas button:nth-child(2)'); await p.waitForTimeout(200);
  chk('«Todas Otros» las deja todas en Otros', (await p.evaluate(() => [...document.querySelectorAll('.cp-nc__fila')].every(f => f.querySelector('.fvs-tab--on').textContent === 'Otros'))));
  await p.click('.cp-nc__fila >> nth=0 >> .fvs-tab >> nth=0'); await p.waitForTimeout(150);   // GAS20 → Gasto
  await p.click('button[onclick*="confirmarImportacionCompras"]'); await p.waitForTimeout(900);
  const gu = await p.evaluate(() => window.__guardadas);
  const ls = (gu[0] || {}).lineas || [];
  const por = (id) => ls.find(l => l.productoId === id) || {};
  chk('★ Se guarda 1 entrada con 3 líneas: el catálogo SIN campo nuevo, GAS20 = gasto, DET01 = otros', gu.length === 1 && ls.length === 3 && por('1180001').enCatalogo === true && !('clasificacion' in por('1180001')) && por('GAS20').clasificacion === 'gasto' && por('DET01').clasificacion === 'otros', JSON.stringify(ls.map(l => [l.productoId, l.enCatalogo, l.clasificacion])));
  chk('El importe de la entrada no cambia por clasificar ($4,650.00)', gu[0] && gu[0].importe === 4650, gu[0] && gu[0].importe);
  // Memoria por código: el siguiente archivo nace con lo elegido
  await p.evaluate(() => { cancelarImportacionCompras && cancelarImportacionCompras(); comprasImportView = 'lista'; renderTab(); });
  await p.setInputFiles('#fileInputCompras', { name: 'entrada2.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: ARCH2 });
  await p.waitForFunction(() => !!document.querySelector('.cp-nc'), null, { timeout: 6000 }); await p.waitForTimeout(250);
  const m2 = await p.evaluate(() => [...document.querySelectorAll('.cp-nc__fila')].map(f => f.textContent.replace(/\s+/g, ' ').slice(0, 14) + '=' + f.querySelector('.fvs-tab--on').textContent));
  chk('★ La próxima vez el código nace con la clase de la última vez (GAS20 → Gasto; DET01 → Otros)', /GAS LP/.test(m2[0]) && /=Gasto$/.test(m2[0]) && /=Otros$/.test(m2[1]), JSON.stringify(m2));
  chk('Sin errores de JavaScript (paso 2)', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // ═══ C · 360 px y PC, en los dos temas ═══
  for (const [w, h, tema] of [[360, 780, 'light'], [360, 780, 'dark'], [1440, 900, 'light'], [1440, 900, 'dark']]) {
    ({ p, ctx, errs } = await abrir(nav, w, h, tema));
    const b = await p.evaluate(() => { const bs = [...document.querySelectorAll('.cp-cl .fvs-tab')];
      return { desborde: document.documentElement.scrollWidth > innerWidth, h: Math.min(...bs.map(x => x.getBoundingClientRect().height)),
        corta: bs.some(x => x.scrollWidth > x.clientWidth + 1), fondo: getComputedStyle(document.querySelector('.cp-cl')).backgroundColor,
        on: getComputedStyle(document.querySelector('.cp-cl .fvs-tab--on')).backgroundColor, txt: getComputedStyle(document.querySelector('.cp-cl .fvs-tab--on')).color }; });
    chk(`${w} px · ${tema}: botones ≥ 44 px, importes completos (sin cortarse), sin desborde y con colores del tema`, !b.desborde && b.h >= 44 && !b.corta && b.fondo !== 'rgba(0, 0, 0, 0)' && b.on !== b.txt, JSON.stringify(b));
    chk(`${w} px · ${tema}: sin errores de JavaScript`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }

  await nav.close();
  C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
  const f = C.filter(c => !c.ok).length;
  console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
  process.exit(f ? 1 : 0);
})();

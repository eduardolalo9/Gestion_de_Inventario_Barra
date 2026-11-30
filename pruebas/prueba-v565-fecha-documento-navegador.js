// v5.65 — Importar compras: la fecha de ingreso se llena SOLA con la fecha del
// documento (editable). En Chromium real, cargando un .xlsx de verdad por el
// input de archivo de la app.
//   node pruebas/prueba-v565-fecha-documento-navegador.js   (servidor en :8080)
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const XLSX = require(path.join(__dirname, '..', 'js', 'xlsx.full.min.js'));
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const PUERTO = process.env.PUERTO || '8080';

const PRODS = [{ id: '1020110', name: 'GRANADA', group: 'FRUTA', unit: 'KG', precio: 131.6, stockByArea: { almacen: 1 } }];
const CAB = ['Folio', 'Doc SAP', 'Proveedor', 'Fecha', 'Código', 'Artículo', 'UoM', 'Almacén', 'Cantidad', 'Precio', 'Total línea'];
function archivo(filas) {
    const ws = XLSX.utils.aoa_to_sheet([CAB].concat(filas));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Entrada');
    return Buffer.from(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
}
const DOS_DOCS = archivo([
    ['3800', '31195', 'P1 — DEPOSITOS FRESCOS DEL VALLE', '2026-11-28', '1020110', 'GRANADA KG', 'KG', '12 — BARRA MOCHOMOS MONTERREY', 10, 131.6, 1316],
    ['3700', '30971', 'P2 — VINOTECA MEXICO', '2026-11-24', '1020110', 'GRANADA KG', 'KG', '12 — BARRA MOCHOMOS MONTERREY', 1, 131.6, 131.6]
]);
const UN_DOC = archivo([
    ['3900', '31300', 'P1 — DEPOSITOS FRESCOS DEL VALLE', '2026-11-27', '1020110', 'GRANADA KG', 'KG', '12 — BARRA MOCHOMOS MONTERREY', 2, 131.6, 263.2]
]);

async function preparar(nav) {
    const ctx = await nav.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + PUERTO + '/index.html', { waitUntil: 'load' });
    await p.evaluate(async () => {
        const rs = await navigator.serviceWorker.getRegistrations(); await Promise.all(rs.map(r => r.unregister()));
        const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k)));
    });
    await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(700);
    await p.evaluate((prods) => {
        document.getElementById('authLoadingScreen').classList.add('auth-hidden');
        document.getElementById('loginScreen').classList.add('auth-hidden');
        document.getElementById('appWrapper').classList.add('auth-visible');
        currentUserUid = 'u'; currentUserRole = 'admin';
        _authzState.loaded = true; _authzState.overrides = {}; _authzState.permissions = new Set(['*']);
        products = prods; compras = []; movimientos = [];
        activeTab = 'compras'; comprasImportView = 'lista'; renderTab();
    }, PRODS);
    await p.waitForTimeout(250);
    return { ctx, p, errs };
}
async function cargar(p, buffer) {
    await p.setInputFiles('#fileInputCompras', { name: 'entrada.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
    await p.waitForFunction(() => !!document.getElementById('cp-fecha-ingreso'), null, { timeout: 5000 });
    await p.waitForTimeout(250);
}
const estado = (p) => p.evaluate(() => {
    const i = document.getElementById('cp-fecha-ingreso');
    return {
        valor: i ? i.value : null, req: i ? i.required : null,
        ayuda: (document.getElementById('cp-fi-ayuda') || {}).textContent || '',
        etiqueta: (document.querySelector('.cp-fi__req') || {}).textContent || '',
        ok: !!document.querySelector('.cp-fi.cp-fi--ok'),
        error: (document.querySelector('.cp-fi__error') || {}).textContent || '',
        ingresos: [...document.querySelectorAll('.cp-prev__ingreso')].map(e => e.textContent.trim()),
        botonDoc: !!document.querySelector('.cp-fi__doc'),
        modo: _comprasImportPendiente && _comprasImportPendiente.fechaIngresoModo,
        porGrupo: _comprasImportPendiente ? _comprasImportPendiente.grupos.map(g => comprasFechaIngresoGrupo(_comprasImportPendiente, g)) : [],
        motivo: [...document.querySelectorAll('.pg-fija p')].map(e => e.textContent).join(' '),
        anchoOk: document.documentElement.scrollWidth <= window.innerWidth + 1
    };
});

(async () => {
    const nav = await chromium.launch(require('./_lanzar-navegador')());

    // ══ 1 · Un solo documento: el campo muestra su fecha ══════════════════
    {
        const { ctx, p, errs } = await preparar(nav);
        await cargar(p, UN_DOC);
        const e = await estado(p);
        chk('★ Un documento: la fecha de ingreso se llena sola con la del documento (27-nov)', e.valor === '2026-11-27' && e.modo === 'documento' && e.ok, JSON.stringify(e));
        chk('Etiqueta «del documento» y ayuda que dice que se puede cambiar', e.etiqueta === 'del documento' && /fecha del documento/.test(e.ayuda) && /Cámbiala/.test(e.ayuda), e.ayuda);
        chk('La fecha ya no bloquea «Confirmar» (el motivo, si hay, no es la fecha)', !/Elige la fecha de ingreso/.test(e.motivo), e.motivo);
        chk('La tarjeta muestra «Ingreso: 27 de noviembre de 2026»', e.ingresos.length === 1 && /27 de noviembre de 2026/.test(e.ingresos[0]), JSON.stringify(e.ingresos));

        // Modificar a mano
        await p.fill('#cp-fecha-ingreso', '2026-11-29'); await p.dispatchEvent('#cp-fecha-ingreso', 'change'); await p.waitForTimeout(200);
        const m = await estado(p);
        chk('★ Se puede modificar: la fecha elegida se aplica (modo manual)', m.valor === '2026-11-29' && m.modo === 'manual' && m.porGrupo.join() === '2026-11-29' && m.ok, JSON.stringify(m));
        chk('Aparece «Fecha del documento» para volver a la automática', m.botonDoc);
        await p.click('.cp-fi__doc'); await p.waitForTimeout(200);
        const d = await estado(p);
        chk('«Fecha del documento» regresa a la del documento', d.valor === '2026-11-27' && d.modo === 'documento' && !d.botonDoc, JSON.stringify(d));
        // «Hoy» sigue funcionando
        await p.click('.cp-fi__hoy'); await p.waitForTimeout(200);
        const h = await estado(p);
        const hoy = await p.evaluate(() => _comprasHoyISO());
        chk('«Hoy» sigue funcionando', h.valor === hoy && h.modo === 'manual', JSON.stringify(h));
        // Fecha futura → error, igual que antes
        await p.evaluate(() => comprasCambiarFechaIngreso('2099-01-01')); await p.waitForTimeout(150);
        const f = await estado(p);
        chk('Fecha futura sigue rechazada', /futura/.test(f.error) && /Elige la fecha de ingreso/.test(f.motivo), JSON.stringify(f));
        chk('Sin errores de JavaScript (un documento)', errs.length === 0, errs.join(' | '));
        await ctx.close();
    }

    // ══ 2 · Dos documentos de fechas distintas: cada uno con la suya ══════
    {
        const { ctx, p, errs } = await preparar(nav);
        await cargar(p, DOS_DOCS);
        const e = await estado(p);
        chk('★ Dos documentos: cada entrada usa la fecha de SU documento (28-nov y 24-nov)',
            e.modo === 'documento' && e.porGrupo.join() === '2026-11-28,2026-11-24' && e.ok, JSON.stringify(e));
        chk('Las tarjetas muestran cada fecha de ingreso', e.ingresos.length === 2 && /28 de noviembre/.test(e.ingresos[0]) && /24 de noviembre/.test(e.ingresos[1]), JSON.stringify(e.ingresos));
        chk('La ayuda explica que son 2 fechas y que elegir una la aplica a todas', /2 fechas distintas/.test(e.ayuda) && /aplica a todas/.test(e.ayuda), e.ayuda);
        chk('El campo no obliga a escribir nada', e.req === false && !/Elige la fecha de ingreso/.test(e.motivo), JSON.stringify(e));
        await p.fill('#cp-fecha-ingreso', '2026-11-29'); await p.dispatchEvent('#cp-fecha-ingreso', 'change'); await p.waitForTimeout(200);
        const m = await estado(p);
        chk('★ Elegir una fecha la aplica a las dos entradas', m.porGrupo.join() === '2026-11-29,2026-11-29' && m.modo === 'manual', JSON.stringify(m));
        await p.fill('#cp-fecha-ingreso', ''); await p.dispatchEvent('#cp-fecha-ingreso', 'change'); await p.waitForTimeout(200);
        const v = await estado(p);
        chk('Borrar el campo regresa a la fecha de cada documento', v.modo === 'documento' && v.porGrupo.join() === '2026-11-28,2026-11-24', JSON.stringify(v));
        chk('Sin desplazamiento horizontal en la vista previa', v.anchoOk);
        chk('Sin errores de JavaScript (dos documentos)', errs.length === 0, errs.join(' | '));
        await ctx.close();
    }

    await nav.close();
    const fallos = C.filter(c => !c.ok);
    C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + '  ' + c.n + (c.ok ? '' : '   ← ' + c.d)));
    console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
    process.exit(fallos.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

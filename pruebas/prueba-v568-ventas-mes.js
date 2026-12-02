#!/usr/bin/env node
/**
 * prueba-v568-ventas-mes.js — v5.68 · Ventas, vista «Mes», en la semana del
 * CAMBIO DE MES, con el reloj fijo. Código REAL de js/93-ventas.js y
 * js/15-ciclo-semanal.js.
 *
 * Regla (v5.61, propuesta 3.7): «Mes abre el mes de la semana que se mira»:
 * las ventas se agrupan por el mes en que INICIA cada periodo, así que la
 * semana que empezó el lunes 30-nov vive en noviembre aunque hoy sea 1-dic.
 * prueba-v561-modulos-navegador.js comparaba contra el mes de hoy y fallaba
 * solo esa semana; esta prueba fija las dos fechas que importan.
 *
 *   node pruebas/prueba-v568-ventas-mes.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
function extraer(f, nombre) {
    const m = new RegExp('function ' + nombre + '\\(').exec(f); if (!m) throw new Error('falta ' + nombre);
    let n = 0, d = false;
    for (let j = m.index; j < f.length; j++) { if (f[j] === '{') { n++; d = true; } else if (f[j] === '}') { n--; if (d && !n) return f.slice(m.index, j + 1); } }
}
const ventas = leer('js/93-ventas.js'), ciclo = leer('js/15-ciclo-semanal.js');

/** Monta Ventas con «hoy» fijo (fecha local). */
function montar(y, m, d) {
    const AHORA = new Date(y, m - 1, d, 12, 0, 0).getTime();
    class FechaFija extends Date {
        constructor(...a) { if (a.length) super(...a); else super(AHORA); }
        static now() { return AHORA; }
    }
    const deps = { Date: FechaFija, renderTab() {}, escapeHtml: (s) => String(s), jsArg: (s) => String(s), ventasEtiquetaCorta: (s) => String(s), console: { warn() {}, info() {}, log() {} } };
    const codigo = ciclo + '\n' +
        'var _vs = { vista: "semana", semana: null, mes: null, verTodo: false, datos: {} };\n' +
        'var ventasSemanaId = semanaId(new Date());\n' +
        ['_vsSemanaVista', '_vsEsActiva', '_vsEtiquetaMes', 'ventasMoverPeriodo', 'ventasVerSemanaActiva', 'ventasVerMes', 'ventasVerVista', '_vsPeriodoPills']
            .map(n => extraer(ventas, n)).join('\n') +
        '\nreturn { _vs: function() { return _vs; }, ventasSemanaId: ventasSemanaId, ventasVerVista, ventasMoverPeriodo, _vsPeriodoPills };';
    return new Function('deps', 'with (deps) {\n' + codigo + '\n}')(deps);
}
const siguienteDeshabilitada = (html) => /aria-label="Mes siguiente" disabled/.test(html);

// ── Martes 1-dic-2026: la semana activa empezó el lunes 30-nov ─────────────
let v = montar(2026, 12, 1);
chk('Arranque: la semana activa del 1-dic-2026 empieza el lunes 30-nov', v.ventasSemanaId === '2026-11-30', v.ventasSemanaId);
v.ventasVerVista('mes');
chk('★ «Mes» abre NOVIEMBRE (el mes de la semana que se mira, donde están sus ventas)', v._vs().vista === 'mes' && v._vs().mes === '2026-11', JSON.stringify(v._vs()));
chk('★ En noviembre la flecha › está HABILITADA: diciembre ya empezó', !siguienteDeshabilitada(v._vsPeriodoPills()));
v.ventasMoverPeriodo(1);
chk('★ › lleva a diciembre', v._vs().mes === '2026-12', v._vs().mes);
chk('En diciembre (el mes de hoy) › queda deshabilitada', siguienteDeshabilitada(v._vsPeriodoPills()));
v.ventasMoverPeriodo(1);
chk('No pasa de hoy: › en diciembre no lleva a enero', v._vs().mes === '2026-12', v._vs().mes);
v.ventasMoverPeriodo(-1); v.ventasMoverPeriodo(-1);
chk('‹ va al mes anterior al mostrado (diciembre → noviembre → octubre)', v._vs().mes === '2026-10', v._vs().mes);

// ── Miércoles 18-nov-2026: semana normal, a mitad de mes ──────────────────
v = montar(2026, 11, 18);
v.ventasVerVista('mes');
chk('Semana normal (18-nov): «Mes» abre noviembre y › está en el tope', v._vs().mes === '2026-11' && siguienteDeshabilitada(v._vsPeriodoPills()), v._vs().mes);

// ── Fin de año: lunes 28-dic-2026 → la semana es de diciembre aunque hoy sea 1-ene-2027 ──
v = montar(2027, 1, 1);
v.ventasVerVista('mes');
chk('Cambio de AÑO (hoy 1-ene-2027, semana del 28-dic): «Mes» abre diciembre 2026 y › lleva a enero 2027',
    v._vs().mes === '2026-12' && (v.ventasMoverPeriodo(1), v._vs().mes === '2027-01'), v._vs().mes);

C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
const f = C.filter(c => !c.ok).length;
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
process.exit(f ? 1 : 0);

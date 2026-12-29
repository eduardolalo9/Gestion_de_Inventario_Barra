#!/usr/bin/env node
/**
 * prueba-v588-totales-local.js — v5.88 · Total por almacén para ADMINISTRACIÓN (Lista de reconteo)
 * Ejecuta el código REAL de js/49-fisico-vs-sistema.js (capa pura, sin Firestore):
 *   · muestreoTotalesCalcular: solo almacenes con conteo, n = personas, valores crudos.
 *   · Cableado: el total es solo de administración, se calcula en vivo y NO se publica ni se escribe.
 *   node pruebas/prueba-v588-totales-local.js
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const RAIZ = path.resolve(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const casos = []; let fallos = 0;
function chk(n, ok, d) { casos.push({ n, ok: !!ok, d: d || '' }); if (!ok) fallos++; }

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(leer('js/49-fisico-vs-sistema.js') + '\n;this.__calc = muestreoTotalesCalcular;', ctx);
const calc = ctx.__calc;
const AREAS = ['almacen', 'barra1', 'barra2'];

const consolidado = {
  A: { almacen: { enteras: 6, abiertas: [], _usuarios: 2 }, barra1: { enteras: 0, abiertas: [], _usuarios: 1 } },
  B: { barra2: { enteras: 0, abiertas: [0, 0], _usuarios: 1 } },            // solo ceros: no aparece
  C: {},                                                                      // nadie contó
  DJ7: { almacen: { enteras: 1, abiertas: [22.5, 0], _usuarios: 1 } }       // oz crudas, no convertidas
};
const t = calc(['A', 'B', 'C', 'DJ7', 'NO_EN_LISTA'], consolidado, AREAS);
chk('★ Solo se cuentan almacenes con conteo real (un cero o nadie no genera entrada)',
    JSON.stringify(Object.keys(t).sort()) === JSON.stringify(['A', 'DJ7']) && !t.A.barra2 && !t.B && !t.C, JSON.stringify(t));
chk('★ n = personas que contaron ese almacén (_usuarios)', t.A.almacen.n === 2 && t.A.almacen.enteras === 6 && t.DJ7.almacen.n === 1, JSON.stringify(t));
chk('★ Guarda los valores CRUDOS (oz abiertas tal cual): el total se recalcula con la botella vigente',
    JSON.stringify(t.DJ7.almacen.abiertas) === JSON.stringify([22.5, 0]), JSON.stringify(t.DJ7));
chk('Solo los productos de la lista: uno fuera de ella no se publica', !t.NO_EN_LISTA, JSON.stringify(t));
chk('Sin lista o sin consolidado no falla y devuelve vacío', JSON.stringify(calc([], consolidado, AREAS)) === '{}' && JSON.stringify(calc(['A'], null, AREAS)) === '{}');

// ── Cableado (estático) ────────────────────────────────────────────────────
const ui = leer('js/85-ui-inventario-fisico.js'), consol = leer('js/45-inventario-datos.js');
const bloque = (nombre) => {
    const m = new RegExp('function ' + nombre + '\\(').exec(ui); if (!m) return '';
    let n = 0, d2 = false;
    for (let j = m.index; j < ui.length; j++) { if (ui[j] === '{') { n++; d2 = true; } else if (ui[j] === '}') { n--; if (d2 && !n) return ui.slice(m.index, j + 1); } }
    return '';
};
const render = bloque('renderMuestreoConteo'), tarjeta = bloque('_mcTarjetaHtml');
chk('★ El total de todos solo se calcula para administración (isAdmin); el equipo recibe {}', /esAdmin\s*=[^;]*isAdmin\(\)/.test(render) && /m\.totales\s*=\s*\(esAdmin[\s\S]*?: \{\}/.test(render) && /if \(esAdmin\) h \+= _mcTotalesHtml/.test(render));
chk('★ Conteo ciego: en la tarjeta del equipo el total de otros nunca se usa (pub solo si esAdmin)', /var pub = esAdmin \? _mcPublicado\(id, area, m\) : null/.test(tarjeta));
chk('★ NO se escribe nada para publicar el total: sin publicador, sin gancho en js/45, sin campos en el documento',
    !/_muestreoProgramarTotales|_muestreoPublicarTotales|muestreoTotalesDif/.test(ui + consol + leer('js/49-fisico-vs-sistema.js')) && !/totalesTs/.test(ui));
chk('El equipo no recibe el «Sistema» ni diferencias en su Lista de reconteo', !/Sistema|fvs-t__dif|Diferencia/.test(tarjeta) && !/Sistema/.test(render));
chk('Totales por almacén en valor y productos (no unidades sumadas entre productos)', /precioProducto\(p\)/.test(bloque('_mcTotalesHtml')) && /productos?|contado/.test(bloque('_mcTotalesHtml')) && /valor \+= _muestreoTotal\(p, pub\) \* /.test(bloque('_mcTotalesHtml')));   // se suma en pesos (unidad común), no en unidades
chk('Grupo: botón de administración en Comparativo para llevar el grupo entero a la lista', /grupo-muestreo/.test(ui) && /fisicoVsSistemaFiltrarGrupo\(datos\.filas, _fvsVista\.grupos\)/.test(bloque('fvsGrupoAMuestreo')));

let mal = 0;
casos.forEach(c => { console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '   ← ' + c.d)); if (!c.ok) mal++; });
console.log('\n  ' + casos.length + ' comprobaciones · ' + (casos.length - mal) + ' pasaron · ' + mal + ' fallaron');
process.exit(mal ? 1 : 0);

#!/usr/bin/env node
/**
 * prueba-v567-fusion-conteo.js — v5.67 · _fusionarConteoPropio (js/40-firestore.js)
 * La regla con la que la PC y el teléfono de la MISMA cuenta llegan al mismo
 * número: producto por producto y área por área gana el _ts más reciente;
 * en empate se queda lo local. Código REAL, sin emulador. La prueba contra
 * Firestore está en prueba-dos-dispositivos-integracion.js.
 *
 *   node pruebas/prueba-v567-fusion-conteo.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const src = fs.readFileSync(path.join(RAIZ, 'js/40-firestore.js'), 'utf8');
function extraer(f, nombre) {
    const m = new RegExp('function ' + nombre + '\\(').exec(f); if (!m) throw new Error('falta ' + nombre);
    let n = 0, d = false;
    for (let j = m.index; j < f.length; j++) { if (f[j] === '{') { n++; d = true; } else if (f[j] === '}') { n--; if (d && !n) return f.slice(m.index, j + 1); } }
}
const fusionar = new Function(extraer(src, '_fusionarConteoPropio') + '; return _fusionarConteoPropio;')();
const reg = (e, ts, extra) => Object.assign({ enteras: e, abiertas: [], _ts: ts }, extra || {});

let r = fusionar({ A: { barra1: reg(5, 1000) } }, { A: { barra1: reg(7, 2000, { _fvs: true }) } });
chk('★ Gana el servidor cuando es más reciente', r.conteo.A.barra1.enteras === 7 && r.adoptadas.length === 1, JSON.stringify(r));
r = fusionar({ A: { barra1: reg(6, 3000) } }, { A: { barra1: reg(7, 2000, { _fvs: true }) } });
chk('★ Gana lo local cuando es más reciente, y no hereda campos del otro registro', r.conteo.A.barra1.enteras === 6 && r.conteo.A.barra1._fvs === undefined && !r.adoptadas.length, JSON.stringify(r));
r = fusionar({ A: { barra1: reg(6, 2000) } }, { A: { barra1: reg(7, 2000) } });
chk('Empate de _ts → se queda lo local', r.conteo.A.barra1.enteras === 6 && !r.adoptadas.length);
r = fusionar({ A: { barra1: reg(6, 2000) } }, { A: { almacen: reg(2, 100) }, B: { barra2: reg(1, 50) } });
chk('Lo que este aparato no tenía (otra área, otro producto) se adopta', r.conteo.A.almacen.enteras === 2 && r.conteo.B.barra2.enteras === 1 && r.conteo.A.barra1.enteras === 6 && r.adoptadas.length === 2);
r = fusionar({ A: { barra1: reg(6, 2000) } }, {});
chk('Servidor vacío → todo lo local intacto', r.conteo.A.barra1.enteras === 6 && !r.adoptadas.length);
r = fusionar({}, { 'X__Y': { barra1: reg(4, 10) } });
chk('Un código con "__" no se parte mal', r.adoptadas.length === 1 && r.adoptadas[0].pid === 'X__Y' && r.adoptadas[0].area === 'barra1');
const local = { A: { barra1: reg(5, 1000) } }, serv = { A: { barra1: reg(7, 2000, { abiertas: [12.5] }) } };
const congelado = JSON.stringify([local, serv]);
r = fusionar(local, serv); r.conteo.A.barra1.abiertas.push(99);
chk('Pura: no modifica sus entradas ni comparte arreglos con ellas', JSON.stringify([local, serv]) === congelado);
r = fusionar({ A: { barra1: reg(5, 1000) } }, { A: { barra1: { enteras: 9, abiertas: [] } } });
chk('Un registro del servidor sin _ts (viejo) no pisa uno local con _ts', r.conteo.A.barra1.enteras === 5);
const datos = fs.readFileSync(path.join(RAIZ, 'js/45-inventario-datos.js'), 'utf8');
chk('★ El listener propio (Path E) usa la misma fusión y solo con la sesión vigente',
    /data\.sessionId === _auditoriaSessionId[\s\S]{0,120}_fusionarConteoPropio/.test(datos));
chk('★ La subida escribe el mapa de conteo completo (update) en la misma sesión', /tx\.update\(ref, \{ conteo: fusion\.conteo \}\)/.test(src));

C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
const f = C.filter(c => !c.ok).length;
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
process.exit(f ? 1 : 0);

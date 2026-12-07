// v5.75 — Cuadros de búsqueda: guarda estática (el recorrido real en navegador está en prueba-v575-busqueda-navegador.js).
'use strict';
const fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const js = fs.readdirSync(path.join(RAIZ, 'js')).filter(f => f.endsWith('.js'));
const ui = leer('js/06-busqueda-ui.js');
const nav = leer('pruebas/prueba-v575-busqueda-navegador.js');

const claves = new Set();
js.forEach(f => { (leer('js/' + f).match(/BusquedaUI\.barra\('[a-z]+'/g) || []).forEach(m => claves.add(m.slice(18, -1))); });
const probadas = new Set(((/const CLAVES = \[([^\]]*)\]/.exec(nav) || [])[1] || '').match(/[a-z]+/g) || []);
const sinProbar = [...claves].filter(k => !probadas.has(k));
chk('★ Todo cuadro de búsqueda (' + claves.size + ') está en el recorrido de «un solo toque en la ✕»', claves.size >= 12 && sinProbar.length === 0, sinProbar.join(','));

const fuera = js.filter(f => f !== '06-busqueda-ui.js' && /type=["']search["']/.test(leer('js/' + f)));
chk('Ningún cuadro de búsqueda se crea fuera de BusquedaUI (type="search")', fuera.length === 0, fuera.join(','));

chk('★ La ✕ actúa al soltar el dedo (touchstart + touchend no pasivos, en captura)',
    /addEventListener\('touchstart',\s+_alTocarLimpiar,\s+\{ capture: true, passive: false \}\)/.test(ui) &&
    /addEventListener\('touchend',\s+_alSoltarLimpiar,\s+\{ capture: true, passive: false \}\)/.test(ui));
chk('Se cancela el gesto al deslizar o cancelar (touchcancel) y se evita perder el foco (mousedown)',
    /touchcancel/.test(ui) && /addEventListener\('mousedown',\s+_alPresionarLimpiar/.test(ui));
chk('El clic (teclado/ratón) sigue limpiando', /case 'limpiar'/.test(ui));

const inv = leer('js/85-ui-inventario-fisico.js');
chk('★ La barra del Conteo por almacén es fija (sticky: true)', /BusquedaUI\.barra\('conteo',[^)]*sticky: true/.test(inv));
const den = leer('css/densidad.css');
chk('Escritorio: regla sticky del Conteo en densidad.css', /\.sbx--sticky\[data-sbx="conteo"\]\s*\{[^}]*position: sticky/.test(den));
chk('estilos.css congelado (203,196 bytes)', fs.statSync(path.join(RAIZ, 'css/estilos.css')).size === 203196);
const tot = fs.readdirSync(path.join(RAIZ, 'css')).filter(f => f.endsWith('.css')).reduce((n, f) => n + fs.statSync(path.join(RAIZ, 'css', f)).size, 0);
chk('Presupuesto CSS ≤ 403,154 bytes (' + tot + ')', tot <= 403154);

const fallos = C.filter(c => !c.ok);
C.forEach(c => console.log((c.ok ? '  ✅ ' : '  ❌ ') + c.n + (c.ok ? '' : '  ← ' + c.d)));
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron');
process.exit(fallos.length ? 1 : 0);

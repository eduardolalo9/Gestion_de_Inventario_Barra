#!/usr/bin/env node
/**
 * prueba-flujo-reglas.js — (4-dic-2026) El flujo que publica firestore.rules
 * (.github/workflows/reglas.yml) conserva sus protecciones. Estática: lee el
 * YAML como texto (sin dependencias). Lo que vigila:
 *   · nunca corre en pull requests (el repo es público: un PR de un fork no
 *     puede publicar ni ver el secreto);
 *   · primero prueba las reglas contra el emulador y solo después publica;
 *   · solo publica desde «produccion»;
 *   · el modo manual por defecto es «verificar» (--dry-run, no publica);
 *   · la llave se borra siempre y nunca se imprime.
 *
 *   node pruebas/prueba-flujo-reglas.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const y = fs.readFileSync(path.join(__dirname, '..', '.github/workflows/reglas.yml'), 'utf8');
const sinComentarios = y.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
const disparadores = (/^on:\n([\s\S]*?)\n\S/m.exec(sinComentarios) || [])[1] || '';

chk('★ Nunca corre en pull_request ni pull_request_target', !/pull_request/.test(disparadores), disparadores);
chk('Automático solo con un cambio de firestore.rules en «produccion»', /push:\s*\n\s*branches: \[produccion\]\s*\n\s*paths: \[firestore\.rules\]/.test(disparadores));
chk('★ El modo manual arranca en «verificar» (no publica)', /default: verificar/.test(disparadores) && /options: \[verificar, publicar\]/.test(disparadores));
chk('★ Publicar depende de las pruebas (needs: probar)', /\n  publicar:[\s\S]*?\n    needs: probar\n/.test(sinComentarios));
chk('★ Las pruebas de reglas corren contra el emulador (npm run test:reglas)', /\n  probar:[\s\S]*?run: npm run test:reglas/.test(sinComentarios));
chk('★ Solo publica desde la rama «produccion»', /if: github\.ref == 'refs\/heads\/produccion'/.test(sinComentarios));
chk('Modo verificar = firebase deploy --dry-run', /SOLO_VERIFICAR" = "true" \]; then EXTRA="--dry-run"/.test(sinComentarios));
chk('Publica solo firestore:rules del proyecto de producción', /firebase deploy --only firestore:rules --project gestor-de-inventarios-76c19 --non-interactive/.test(sinComentarios));
chk('★ La llave se borra siempre (if: always())', /if: always\(\)\s*\n\s*run: rm -f "\$RUNNER_TEMP\/cuenta\.json"/.test(sinComentarios));
chk('★ La llave nunca se imprime (sin echo/cat del secreto ni del archivo)', !/echo[^\n]*\$CUENTA|cat [^\n]*cuenta\.json/.test(sinComentarios));
chk('Permisos mínimos del token de GitHub (contents: read)', /^permissions:\n  contents: read$/m.test(sinComentarios));
chk('Sin publicaciones simultáneas ni cancelaciones a medias', /cancel-in-progress: false/.test(sinComentarios));

C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
const f = C.filter(c => !c.ok).length;
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - f) + ' pasaron · ' + f + ' fallaron\n');
process.exit(f ? 1 : 0);

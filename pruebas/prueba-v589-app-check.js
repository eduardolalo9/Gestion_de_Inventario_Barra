// v5.89 — App Check en modo monitor (auditoría de seguridad): inerte sin clave, solo en producción, nunca rompe la app, CSP mínima.
//   node pruebas/prueba-v589-app-check.js
const fs = require('fs'), path = require('path'), vm = require('vm'), { spawnSync } = require('child_process'), os = require('os');
const RAIZ = path.join(__dirname, '..');
const C = []; const chk = (n, ok, d) => C.push({ n, ok: !!ok, d: d || '' });
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');
const html = leer('index.html');
const { leerPolitica } = require('../herramientas/csp-hashes');

// ═══ 1 · La función real de index.html, con un Firebase simulado ═══
const i0 = html.indexOf('function iniciarAppCheck('), i1 = html.indexOf('\n}\n', i0) + 3;
chk('La función iniciarAppCheck existe en index.html', i0 > 0 && i1 > i0);
const ctx = vm.createContext({ console: { warn() {} } });
vm.runInContext(html.slice(i0, i1), ctx);
const correr = (fb, entorno, clave, doc) => { ctx.fb = fb; ctx.entorno = entorno; ctx.clave = clave; ctx.doc = doc; return vm.runInContext('iniciarAppCheck(fb, entorno, clave, doc)', ctx); };
const fakeFb = () => { const llamadas = []; return { llamadas, appCheck: () => ({ activate: (k, auto) => llamadas.push([k, auto]) }) }; };
const fakeDoc = () => { const el = { hidden: true }; return { el, getElementById: (id) => (id === 'sbRecaptcha' ? el : null) }; };
let fb = fakeFb(), doc = fakeDoc();
chk('★ SIN clave no hace nada: devuelve «sin_clave», no llama a Firebase y no muestra la atribución (así se puede publicar antes de tener la clave)', correr(fb, 'produccion', '', doc) === 'sin_clave' && fb.llamadas.length === 0 && doc.el.hidden === true);
fb = fakeFb(); doc = fakeDoc();
chk('★ En el entorno de PRUEBAS (localhost / file://) no se activa aunque haya clave: no se llama a reCAPTCHA en desarrollo ni en las pruebas', correr(fb, 'pruebas', 'CLAVE', doc) === 'entorno_pruebas' && fb.llamadas.length === 0);
chk('Si el SDK de App Check no cargó (sin red, bloqueado) la app sigue: «sdk_no_cargado»', correr({}, 'produccion', 'CLAVE', fakeDoc()) === 'sdk_no_cargado' && correr(null, 'produccion', 'CLAVE', fakeDoc()) === 'sdk_no_cargado');
fb = fakeFb(); doc = fakeDoc();
chk('★ Con clave, en producción y con el SDK: activa con la clave y renovación automática del token (true) y muestra la atribución', correr(fb, 'produccion', 'CLAVE-PUBLICA', doc) === 'activo' && JSON.stringify(fb.llamadas) === '[["CLAVE-PUBLICA",true]]' && doc.el.hidden === false);
const roto = { appCheck: () => ({ activate: () => { throw new Error('reCAPTCHA no disponible'); } }) }; let doc2 = fakeDoc();
chk('★ Si activar falla (clave mala, reCAPTCHA caído) NO lanza excepción: devuelve «error» y no muestra la atribución (la app sigue sin App Check)', correr(roto, 'produccion', 'CLAVE', doc2) === 'error' && doc2.el.hidden === true);

// ═══ 2 · Cómo se usa en index.html ═══
const iInit = html.indexOf('firebase.initializeApp(firebaseConfig);');
const iAC = html.indexOf('iniciarAppCheck(firebase, ENTORNO, APP_CHECK_SITE_KEY, document);');
const iDb = html.indexOf('_db   = firebase.firestore();');
chk('★ Se activa justo DESPUÉS de initializeApp y ANTES de crear Firestore y Auth: el primer pedido ya lleva token', iInit > 0 && iAC > iInit && iDb > iAC);
const iScript = html.indexOf('firebase-app-check-compat.js'), iApp = html.indexOf('firebase-app-compat.js');
chk('El SDK de App Check es la MISMA versión (10.14.1) y del mismo host que el resto de Firebase, y se carga antes del script de arranque', /firebasejs\/10\.14\.1\/firebase-app-check-compat\.js/.test(html) && iScript > iApp && iScript < iInit);
chk('La clave del sitio es una constante pública (cadena; vacía hasta pegar la de la consola) y NO hay ninguna clave secreta en el código', /const APP_CHECK_SITE_KEY = '[A-Za-z0-9_-]*';/.test(html) && !/secret/i.test(html.slice(html.indexOf('APP_CHECK_SITE_KEY'), html.indexOf('APP_CHECK_SITE_KEY') + 800)));
chk('No hay modo «debug token» en producción (self.FIREBASE_APPCHECK_DEBUG_TOKEN permitiría saltarse App Check)', !/FIREBASE_APPCHECK_DEBUG_TOKEN/.test(html) && !/FIREBASE_APPCHECK_DEBUG_TOKEN/.test(leer('sw.js')));

// ═══ 3 · CSP mínima: solo las rutas de reCAPTCHA, y los hashes siguen al día ═══
const pol = leerPolitica(html), P = pol.politica;
const dir = (n) => ((new RegExp('(?:^|;)\\s*' + n + '([^;]*)').exec(P) || [])[1] || '');
chk('★ script-src sigue SIN \'unsafe-inline\' y solo ganó la RUTA https://www.google.com/recaptcha/ (no todo google.com, que aloja endpoints reutilizables por un atacante)', !pol.tieneUnsafeInline && / https:\/\/www\.google\.com\/recaptcha\//.test(pol.scriptSrc) && !/https:\/\/www\.google\.com(?!\/recaptcha\/)/.test(pol.scriptSrc.replace(/'sha256-[^']+'/g, '')));
chk('connect-src gana solo la ruta de reCAPTCHA y frame-src (antes heredado de default-src) se define SOLO para esa ruta', /https:\/\/www\.google\.com\/recaptcha\//.test(dir('connect-src')) && !/https:\/\/www\.google\.com(?!\/recaptcha\/)/.test(dir('connect-src')) && dir('frame-src').trim() === 'https://www.google.com/recaptcha/');
chk('★ El resto de la política se conserva: default-src, object-src none, base-uri self, form-action self, worker-src self y style-src', /default-src 'self'/.test(P) && /object-src 'none'/.test(P) && /base-uri 'self'/.test(P) && /form-action 'self'/.test(P) && /worker-src 'self'/.test(P) && /style-src[^;]*'unsafe-inline'/.test(P));
chk('★ Los hashes de los scripts en línea están AL DÍA (el script de arranque cambió: hay que recalcularlos)', spawnSync(process.execPath, [path.join(RAIZ, 'herramientas', 'csp-hashes.js'), '--verificar'], { encoding: 'utf8' }).status === 0);
chk('App Check habla con firebaseappcheck.googleapis.com, ya cubierto por connect-src https://*.googleapis.com (no se agregó ningún host de datos nuevo)', /https:\/\/\*\.googleapis\.com/.test(dir('connect-src')));

// ═══ 4 · Insignia y atribución ═══
const css = leer('css/utilidades.css');
chk('★ La insignia flotante de reCAPTCHA (taparía el menú inferior) se oculta y la atribución exigida por Google queda en el menú lateral, oculta (hidden) hasta que App Check esté activo', /\.grecaptcha-badge\{visibility:hidden\}/.test(css) && /id="sbRecaptcha" class="sb-version" hidden>Protegido por reCAPTCHA/.test(html) && /policies\.google\.com\/privacy/.test(html) && /policies\.google\.com\/terms/.test(html));
chk('La atribución reutiliza la clase existente sb-version (sin CSS nuevo salvo una regla) y el CSS nuevo usa solo tokens', !/#[0-9a-fA-F]{3,6}\b|rgba\(/.test(css.slice(css.indexOf('v5.89 App Check'))));
chk('Los enlaces externos del menú llevan rel="noopener noreferrer"', (html.match(/id="sbRecaptcha"[\s\S]{0,400}/) || [''])[0].match(/rel="noopener noreferrer"/g).length === 2);

// ═══ 5 · Staging y service worker ═══
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stg-'));
const b = spawnSync(process.execPath, [path.join(RAIZ, 'herramientas', 'construir-staging.js'), out], { encoding: 'utf8' });
const hs = b.status === 0 ? fs.readFileSync(path.join(out, 'index.html'), 'utf8') : '';
chk('★ El build de STAGING sigue funcionando (hashes recalculados) y su entorno forzado a pruebas deja App Check inerte', b.status === 0 && /const ENTORNO\s+= 'pruebas'/.test(hs) && !leerPolitica(hs).tieneUnsafeInline, b.stderr.slice(0, 200));
fs.rmSync(out, { recursive: true, force: true });
const sw = leer('sw.js');
chk('El service worker deja pasar a reCAPTCHA sin interceptarlo (www.google.com no está en sus listas) y cachea el SDK de gstatic como el resto de Firebase', !/www\.google\.com/.test(sw) && /www\.gstatic\.com/.test(sw));
const ver = /APP_VERSION = '([^']+)'/.exec(sw)[1];
chk('La versión es 5.89 o posterior y coincide en index.html', parseFloat(ver) >= 5.89 && new RegExp('js/02-despachador-eventos\\.js\\?v=' + ver.replace('.', '\\.')).test(html), ver);

const fallos = C.filter(c => !c.ok);
C.forEach(c => console.log('  ' + (c.ok ? '✅' : '❌') + ' ' + c.n + (c.ok ? '' : '  ←  ' + c.d)));
console.log('\n  ' + C.length + ' comprobaciones · ' + (C.length - fallos.length) + ' pasaron · ' + fallos.length + ' fallaron\n');
process.exit(fallos.length ? 1 : 0);

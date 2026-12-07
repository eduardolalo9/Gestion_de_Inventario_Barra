

        // ==================== TEMA CLARO / OSCURO ====================
        function applyTheme(theme) {
            document.documentElement.setAttribute('data-theme', theme);
            const isDark = theme === 'dark';

            // Icono del header
            const moonIcon = document.getElementById('themeIconMoon');
            const sunIcon  = document.getElementById('themeIconSun');
            if (moonIcon) moonIcon.classList.toggle('hidden', !isDark);
            if (sunIcon)  sunIcon.classList.toggle('hidden', isDark);

            // Label del sidebar
            const sbLabel = document.getElementById('sbThemeLabel');
            if (sbLabel) sbLabel.textContent = isDark ? 'Modo claro' : 'Modo oscuro';

            // Icono del sidebar
            const sbBtn = document.getElementById('sbThemeBtn');
            if (sbBtn) {
                const sbSvgPath = sbBtn.querySelector('path');
                if (sbSvgPath) {
                    if (isDark) {
                        // luna
                        sbSvgPath.setAttribute('d', 'M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z');
                    } else {
                        // sol
                        sbSvgPath.setAttribute('d', 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M17.657 17.657l-.707-.707M6.343 6.343l-.707-.707M12 8a4 4 0 100 8 4 4 0 000-8z');
                    }
                }
            }

            try { localStorage.setItem('inventarioApp_theme', theme); } catch(_) {}
        }

        function toggleTheme() {
            const current = document.documentElement.getAttribute('data-theme') || 'dark';
            applyTheme(current === 'dark' ? 'light' : 'dark');
        }

        function initTheme() {
            let saved = 'dark';    // v5.38: "Ultra Pro Emerald" — el oscuro es el predeterminado
            try {
                let t = localStorage.getItem('inventarioApp_theme');
                if (t !== 'dark' && t !== 'light') t = 'dark';
                saved = t;
            } catch (_) {}
            applyTheme(saved);
        }

        // ==================== FUNCIÓN DE ESCAPE PARA SEGURIDAD ====================
        /**
         * jsArg(valor) — v5.48 (auditoría de seguridad C-1)
         * Devuelve el CUERPO de un literal de cadena JavaScript entre comillas
         * simples, seguro para ir dentro de un atributo HTML (onclick="f('…')").
         *
         * POR QUÉ NO BASTA escapeHtml: el navegador decodifica las entidades del
         * atributo ANTES de ejecutar el JavaScript. escapeHtml convierte ' en
         * &#039;, que el parser vuelve a ' y cierra la cadena: un id como
         * x');alert(1);// ejecutaba código. Aquí todo lo que no sea
         * letra/número/espacio/_ . - sale como \xHH o \uHHHH: ni HTML ni JS
         * lo pueden interpretar como sintaxis, y al ejecutarse el JS recupera
         * exactamente el valor original.
         *
         * Uso:  onclick="f(\'' + jsArg(id) + '\')"
         */
        function jsArg(valor) {
            if (valor === null || valor === undefined) return '';
            return String(valor).replace(/[^A-Za-z0-9 _.\-]/g, function(c) {
                var h = c.charCodeAt(0).toString(16);
                return h.length <= 2 ? '\\x' + ('0' + h).slice(-2) : '\\u' + ('0000' + h).slice(-4);
            });
        }

        /**
         * datoNubeSeguro(item) — v5.48 (auditoría de seguridad C-1, defensa en
         * profundidad). Las subcolecciones ordersChunks/inventoriesChunks las
         * puede escribir cualquier cuenta activa (todas sincronizan sus propios
         * pedidos e inventarios), y Firestore Rules no recorre listas: el
         * contenido de cada elemento no se puede validar en el servidor. Aquí
         * se descarta, al LEER, cualquier elemento cuyo id traiga caracteres de
         * sintaxis (comillas, <, >, &, \, acento grave, saltos de línea) o sea
         * absurdamente largo. Un id legítimo (PED-001-ab12, INV-…, sesiones)
         * nunca los contiene.
         */
        function datoNubeSeguro(item) {
            if (item === null || typeof item !== 'object') return false;
            var campos = ['id', 'inventoryId'];
            for (var i = 0; i < campos.length; i++) {
                var v = item[campos[i]];
                if (v === undefined || v === null) continue;
                if (typeof v !== 'string' && typeof v !== 'number') return false;
                var s = String(v);
                if (s.length > 120 || /['"<>&\\`\r\n\u2028\u2029]/.test(s)) return false;
            }
            return true;
        }

        function escapeHtml(unsafe) {
            if (unsafe === null || unsafe === undefined) return '';
            return String(unsafe)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#039;');
        }

        // ==================== DINERO (D6 · rediseño 2026-11) ====================
        // Un solo formato de pesos para toda la pantalla (no para Excel ni
        // WhatsApp, que no lo usan). Reglas por contexto:
        //   · por omisión (precio, costo, total, diferencia): 2 decimales
        //     siempre, separador de miles y el signo ANTES del símbolo
        //     (-$250.00, nunca $-250.00).
        //   · 'kpi' (cifra agregada de tablero): sin decimales ($69,468,383).
        // Solo presentación: devuelve texto, nunca cambia el número. Los
        // formateadores de cada módulo (_psMoneda, _fvsMoneda…) lo usan.
        function biDinero(n, contexto) {
            if (typeof n !== 'number' || !isFinite(n)) return '—';
            var dec = contexto === 'kpi' ? 0 : 2;
            var v = dec === 0 ? Math.round(n) : n;
            var s = Math.abs(v).toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec });
            return (v < 0 && s !== (0).toFixed(dec) ? '-$' : '$') + s;
        }

        // ==================== ESTADO GLOBAL ENCAPSULADO ====================
        // Toda la mutación de estado ocurre a través de estas variables.
        // Para futuras refactorizaciones, centralizar aquí facilita migrar a un patrón store.
        let products = [];
        let cart = [];
        let orders = [];
        let inventories = [];
        // P1 — COMPRAS. Vacio hasta que se importe o capture la primera.
        // Se declara aqui, junto al resto del estado, para que renderTab() lo vea
        // igual que a products u orders.
        // FASE 4 — ya se persiste (localStorage + IndexedDB + Firestore, colección
        // propia `compras/{compraId}`, ver js/40-firestore.js). Cada elemento es
        // EL HECHO tal cual lo trajo el origen (Excel o captura manual): folio,
        // proveedor, fecha, importe y sus líneas. Inmutable una vez guardado.
        let compras = [];
        // FASE 4 — el libro de movimientos. Un asiento por línea de compra,
        // id determinista `compra_{compraId}_{productoId}`. Es EL EFECTO, separado
        // del hecho para que ventas y ajustes (fases futuras) sumen sobre una sola
        // forma de documento. Ver claude/fase4-diseno-compras-2026-09-20.md §2.1-2.2.
        let movimientos = [];
        // FASE 4 — último costo conocido por producto, espejo local del documento
        // único costos/ultimos de Firestore: { productoId: { costo, fecha, folio, compraId } }.
        // NO reescribe product.precio (ver §2.5 del diseño): es solo la señal para
        // el aviso de diferencia de costo en la importación.
        let costosUltimos = {};
        // v5.47 — el precio vigente de un producto es el costo de su última compra (costosUltimos) y, si
        // todavía no tiene compra, el precio del catálogo. Lo decide SOLO este acceso (ver js/88-compras.js,
        // «PRECIO VIGENTE»): toda pantalla, cálculo y Excel con dinero pasa por precioProducto().
        function _costoValido(c) {
            return !!c && typeof c.costo === 'number' && isFinite(c.costo) && c.costo > 0;
        }

        /** Costo de la última compra del producto, o null. */
        function ultimoCostoCompra(productoId) {
            var c = (typeof costosUltimos !== 'undefined' && costosUltimos) ? costosUltimos[productoId] : null;
            return _costoValido(c) ? c : null;
        }

        /** Precio vigente del producto: última compra si la hay; si no, el precio del catálogo (o undefined). */
        function precioProducto(p) {
            if (!p) return undefined;
            var c = ultimoCostoCompra(p.id);
            return c ? c.costo : p.precio;
        }

        /** De dónde sale el precio vigente: { origen: 'compra', fecha, folio } | { origen: 'catalogo' } | { origen: 'ninguno' }. */
        function precioProductoOrigen(p) {
            var c = p ? ultimoCostoCompra(p.id) : null;
            if (c) return { origen: 'compra', fecha: c.fecha || '', folio: c.folio || '' };
            return { origen: (p && typeof p.precio === 'number') ? 'catalogo' : 'ninguno' };
        }

        // FASE 4B — estado de la pantalla de importación de compras (js/88-compras.js).
        // 'lista' | 'vista_previa' | 'incidencias' | 'incidencias_previa'.
        let comprasImportView = 'lista';
        // Resultado sin confirmar de _parsearExcelCompras(), pendiente de que el
        // usuario revise la vista previa y confirme o cancele.
        let _comprasImportPendiente = null;
        // Resultado YA guardado (o con errores) de confirmarImportacionCompras(),
        // para la pantalla de incidencias (D-4).
        let _comprasImportResultado = null;
        // v5.27 — lista de Compras: búsqueda por producto (barra unificada) y
        // filtro por proveedor ('' = todos; si no, la clave de
        // _claveProveedorCompra en js/88-compras.js).
        let _comprasSearchTerm = '';
        let _comprasFiltroProveedor = '';
        let _comprasFiltroClase = 'total';   // v5.74 — 'total' | 'inventario' | 'gasto' | 'otros'
        // RECETARIO-1 — bill of materials plano (sin sub-recetas, ver diseño
        // 2026-09-26 y verificación contra Excel 2026-09-27). Mismo patrón que
        // `products`: el admin edita este arreglo localmente y lo PUBLICA a
        // `recetario/recetas` (documento único) — ver js/50-roles-permisos.js.
        // Cada elemento: { id, nombre, pv, categoria, activa, ingredientes:[{productoId,
        // cantidad, uom, descripcionExcel?}], metodo, cristaleria, hielo, decoracion,
        // _v, creadoPor, creadoEn, actualizadoPor, actualizadoEn }. `pv` es el código
        // único (ej. PVB1000001) — solo lo llena la importación (js/92-recetario-importar.js),
        // nunca el editor manual (ver corrección de nomenclatura, RECETARIO-2).
        let recetas = [];
        // Estado de la pantalla de Recetario (js/91-recetario.js).
        // 'lista' | 'ficha'. La búsqueda de texto vive en _recetarioSearchTerm
        // — REDISEÑO: ahora la gestiona BusquedaUI (js/80-buscador.js, registro
        // 'recetario'), igual que searchTerm/_pedidosSearchTerm/_historiaSearchTerm.
        let recetarioView = 'lista';
        let recetarioFichaId = null;
        let _recetarioSearchTerm = '';
        // Estado de la importación de recetas desde Excel (RECETARIO-2,
        // js/92-recetario-importar.js) — mismo patrón que comprasImportView.
        let recetarioImportView = 'lista'; // 'lista' | 'vista_previa' | 'incidencias'
        let _recetarioImportPendiente = null;
        let _recetarioImportResultado = null;
        // FASE 10 — VENTAS del POS (js/93-ventas.js). `ventas` son las líneas
        // de UNA semana (la que indica ventasSemanaId), no un histórico: el
        // histórico vive en Firestore. Cada línea:
        // { sku, nombre, tipo, cantidad, ventaNeta }.
        // FASE 10B — una semana puede tener VARIOS periodos (un día, varios
        // días, la semana completa), un documento por periodo
        // (inventarioApp/{docId}/ventas/{fechaInicio_fechaFin}). `ventas` es
        // la SUMA por SKU de todos los periodos de la semana, y
        // `ventasPeriodos` dice qué días cubren: { id, inicio, fin, totalSkus,
        // totalUnidades, legado }.
        let ventas = [];
        let ventasSemanaId = null;
        let ventasPeriodos = [];
        let ventasImportView = 'lista'; // 'lista' | 'vista_previa' | 'incidencias'
        let _ventasImportPendiente = null;
        let _ventasImportResultado = null;
        let activeTab = 'inicio';
        // v5.33-TABS-BEGIN — pestañas reconocidas por la app (Etapa 0: blindaje de activeTab)
        // TABS_VALIDAS: lista única de pestañas que renderTab sabe pintar. Cualquier valor
        //   restaurado (localStorage, IndexedDB, respaldo) se valida contra ella.
        // TABS_COMPARTIBLES: lista LITERAL y congelada de las pestañas que v5.32 reconoce.
        //   Es lo único que puede viajar a Firestore mientras haya dispositivos en v5.32.
        //   NO se deriva de TABS_VALIDAS: al agregar una pestaña nueva (p. ej. "perfil")
        //   debe quedar fuera de esta lista hasta que todos los dispositivos se actualicen.
        const TABS_VALIDAS = ['inicio', 'productos', 'pedidos', 'inventario', 'historia', 'compras', 'recetario', 'ventas', 'pedido_sugerido', 'importar', 'papelera', 'ajustes', 'notificaciones', 'admin'];
        const TABS_COMPARTIBLES = Object.freeze(['inicio', 'productos', 'pedidos', 'inventario', 'historia', 'compras', 'recetario', 'ventas', 'pedido_sugerido', 'importar', 'papelera', 'ajustes', 'notificaciones', 'admin']);
        function tabValida(t) { return typeof t === 'string' && TABS_VALIDAS.indexOf(t) !== -1; }
        function tabSegura(t) { return tabValida(t) ? t : 'inicio'; }
        function tabParaNube(t) { return (typeof t === 'string' && TABS_COMPARTIBLES.indexOf(t) !== -1) ? t : null; }
        // v5.33-TABS-END
        let editingProductId = null;
        let searchTerm = '';
        let selectedGroup = 'Todos';
        let selectedArea = 'almacen';
        let expandedInventories = new Set();
        let expandedCards = new Set(); // IDs de tarjetas de inventario expandidas
        // FIX 11: DeviceID más estable — incorpora fingerprint básico para reusar ID
        // si el usuario borra localStorage pero sigue desde el mismo navegador/dispositivo.
        const _deviceId = (function () {
            const LS_KEY = 'inventarioApp_deviceId';
            try {
                const stored = localStorage.getItem(LS_KEY);
                if (stored && stored.startsWith('dev-')) return stored;
                const id = 'dev-'
                    + Math.random().toString(36).substring(2, 10)
                    + '-'
                    + Date.now().toString(36);
                localStorage.setItem(LS_KEY, id);
                return id;
            } catch (_) {
                return 'dev-offline-' + Math.random().toString(36).slice(2, 10);
            }
        })();
        let inventarioConteo = {}; // { productId: { area: { enteras: 0, abiertas: [] } } }
        let inventarioModalProductId = null;
        let isInventarioModalOpen = false; // Para controlar botones de área

        // ══════════════════════════════════════════════════════════════════════
        //  FUENTE ÚNICA DE VERDAD — ÁREAS DE CONTEO
        //  ────────────────────────────────────────────────────────────────────
        //  Antes existían 15 declaraciones distintas de ['almacen','barra1',
        //  'barra2'] y 12 de { almacen:'pendiente', barra1:'pendiente',
        //  barra2:'pendiente' } repartidas por todo el archivo. Cualquier
        //  cambio (agregar un área, corregir un nombre) requería editar los
        //  27 sitios de forma consistente — y un olvido en cualquiera de ellos
        //  produce exactamente el tipo de reseteo parcial reportado en
        //  producción (un área que no se limpia porque una de las 27 copias
        //  no se actualizó). Todo el archivo referencia ahora esta única
        //  constante y su función auxiliar.
        // ══════════════════════════════════════════════════════════════════════
        const AREAS_CONTEO = ['almacen', 'barra1', 'barra2'];
        function estadoAreasVacio(valor) {
            const o = {};
            AREAS_CONTEO.forEach(function(a) { o[a] = valor; });
            return o;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  SESSION MANAGER — FASE 1: INFRAESTRUCTURA ÚNICAMENTE
        //  ────────────────────────────────────────────────────────────────────
        //  Este módulo NO controla la sesión todavía. onAuthStateChanged(),
        //  loadUserRole() e initializeApp() siguen siendo, hoy, los únicos
        //  responsables reales del arranque — sin ningún cambio en su lógica
        //  ni en el orden en que se ejecutan. Ningún método de SessionManager
        //  es invocado desde ningún punto del flujo real de la aplicación en
        //  esta fase.
        //
        //  Cada método de solo lectura (restoreSession, compareSession,
        //  isReady) SÍ reporta información real, leyendo las variables
        //  globales existentes tal como están — sin duplicar su lógica ni
        //  producir ningún efecto secundario. Los métodos que en una fase
        //  futura tendrían efectos reales (registerListeners,
        //  unregisterListeners, restoreAudit, clearOldState) están definidos
        //  como contenedores documentados, listos para que una fase
        //  posterior — con autorización explícita — los conecte por
        //  composición a las funciones ya existentes (subscribeMainDoc,
        //  loadUserRole, etc.), sin tener que reescribirlas.
        //
        //  Objetivo de esta fase, únicamente: que el módulo exista, compile,
        //  se pueda instanciar sin error, y quede listo para recibir
        //  responsabilidades — no que las ejerza todavía.
        // ══════════════════════════════════════════════════════════════════════
        const SessionManager = (function() {

            // Estado interno, privado al propio módulo — no interfiere con
            // ninguna variable global existente.
            let _initialized = false;
            let _ready = false;
            let _registeredListenerNames = [];

            /**
             * init()
             * Prepara el estado interno del SessionManager. No toca Firebase
             * Auth, no toca Firestore, no dispara ningún listener. Idempotente
             * — seguro de llamar cualquier cantidad de veces.
             */
            function init() {
                _initialized = true;
                _ready = false;
                console.info('[SessionManager] init() — infraestructura preparada (Fase 1, inactivo).');
                return { initialized: _initialized };
            }

            /**
             * start()
             * FASE 1: no orquesta el arranque todavía. En una fase futura,
             * con autorización explícita, aquí es donde se llamaría en
             * secuencia a restoreSession() → compareSession() →
             * restoreAudit() → registerListeners() — reemplazando la
             * orquestación que hoy vive repartida entre onAuthStateChanged
             * y loadUserRole(). Por ahora es un contenedor sin efecto.
             */
            function start() {
                if (!_initialized) init();
                console.info('[SessionManager] start() — Fase 1: sin efecto. El arranque real sigue '
                    + 'a cargo de onAuthStateChanged()/loadUserRole()/initializeApp(), sin cambios.');
                return { started: false, reason: 'fase_1_infraestructura_unicamente' };
            }

            /**
             * destroy()
             * Limpia únicamente el estado interno de este módulo. No cierra
             * ningún listener real todavía (ver unregisterListeners()).
             */
            function destroy() {
                _initialized = false;
                _ready = false;
                _registeredListenerNames = [];
                console.info('[SessionManager] destroy() — estado interno limpiado.');
            }

            /**
             * restoreSession()
             * Wrapper de SOLO LECTURA: reporta el estado de sesión ya
             * determinado por el flujo real existente (Firebase Auth y las
             * variables globales que loadUserRole() ya mantiene), sin
             * volver a ejecutar ni duplicar esa lógica.
             */
            function restoreSession() {
                const user = (typeof _auth !== 'undefined' && _auth && _auth.currentUser)
                    ? _auth.currentUser : null;
                return {
                    uid:  user ? user.uid : ((typeof currentUserUid !== 'undefined') ? currentUserUid : null),
                    role: (typeof currentUserRole !== 'undefined') ? currentUserRole : null,
                    restauradoPorSessionManager: false // Fase 1: informativo únicamente
                };
            }

            /**
             * compareSession(sessionIdRemoto)
             * Wrapper de SOLO LECTURA sobre la comparación de sesión que hoy
             * ya existe dentro de _applyCloudData(). No la reemplaza — la
             * reutiliza para reportar el resultado, sin ningún efecto
             * secundario ni limpieza de estado.
             */
            function compareSession(sessionIdRemoto) {
                const actual = (typeof _auditoriaSessionId !== 'undefined') ? _auditoriaSessionId : null;
                return {
                    local:    actual,
                    remoto:   sessionIdRemoto,
                    coincide: actual === sessionIdRemoto
                };
            }

            /**
             * registerListeners()
             * FASE 1: contenedor documentado, sin efecto — no invoca
             * subscribeMainDoc() ni ningún otro listener real todavía.
             * loadUserRole() sigue siendo, hoy, quien los registra.
             */
            function registerListeners() {
                console.info('[SessionManager] registerListeners() — Fase 1: definido pero no '
                    + 'invocado por el flujo real todavía.');
                return { registrados: _registeredListenerNames.slice(), fase: 1 };
            }

            /**
             * unregisterListeners()
             * Simétrico al anterior — sin efecto en esta fase.
             */
            function unregisterListeners() {
                console.info('[SessionManager] unregisterListeners() — Fase 1: sin efecto todavía.');
                return { liberados: [], fase: 1 };
            }

            /**
             * restoreAudit()
             * FASE 1: sin efecto. Placeholder para la apertura automática de
             * la auditoría activa — funcionalidad NUEVA que hoy no existe en
             * la aplicación y que corresponde a una fase posterior, con
             * autorización explícita por separado.
             */
            function restoreAudit() {
                console.info('[SessionManager] restoreAudit() — Fase 1: sin efecto '
                    + '(funcionalidad nueva, pendiente de autorización).');
                return { auditoriaAbierta: null, fase: 1 };
            }

            /**
             * clearOldState()
             * FASE 1: sin efecto — no toca inventarioConteo, myAuditoriaConteo,
             * localStorage, IndexedDB ni ninguna estructura de datos existente.
             */
            function clearOldState() {
                console.info('[SessionManager] clearOldState() — Fase 1: sin efecto todavía.');
                return { limpiado: false, fase: 1 };
            }

            /**
             * isReady()
             * Único estado que este módulo gestiona de forma real en esta
             * fase: si el propio SessionManager fue inicializado. No indica
             * nada sobre si la sesión de la aplicación está lista — eso
             * seguirá siendo responsabilidad del flujo actual hasta que una
             * fase futura conecte este módulo.
             */
            function isReady() {
                return _ready;
            }

            return {
                init, start, destroy,
                restoreSession, compareSession,
                registerListeners, unregisterListeners,
                restoreAudit, clearOldState,
                isReady
            };
        })();

        // ── AUDITORÍA FÍSICA CIEGA ────────────────────────────────────────────
        let auditoriaView = 'selection'; // 'selection' | 'counting' | 'historial' | 'detalle_cerrado' (ETAPA 15)
        let _detalleInventarioCerradoId = null; // ETAPA 15: qué inventario cerrado se está viendo en detalle
        let _detalleInventarioCerradoData = null; // registros de su snapshot ya cargados (cache de la vista actual)
        let auditoriaAreaActiva = null;
        let auditoriaStatus = estadoAreasVacio('pendiente');
        let auditoriaConteo = {}; // admin: vista agregada de todos los usuarios

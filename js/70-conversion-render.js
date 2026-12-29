        /** v5.53 — tocar la fila abre la ficha, salvo que el toque sea en un botón de la fila (antes era un if dentro del onclick). */
        function abrirFichaDesdeFila(ev, id) {
            if (ev && ev.target && ev.target.closest && ev.target.closest('button,details')) return;   // D5-B: «Más datos» (details) no abre la ficha
            if (typeof abrirFichaProducto === 'function') abrirFichaProducto(id);
        }

        function getTotalStock(product) {
            if (!product || !product.stockByArea) return 0;
            // PREMIUM — suma las áreas CONFIGURADAS (R6). Antes eran tres fijas,
            // así que un área nueva nunca contaba en el stock total ni en
            // "bajo mínimo".
            var areasStock = (typeof AREAS_CONTEO !== 'undefined' && AREAS_CONTEO.length)
                ? AREAS_CONTEO : ['almacen', 'barra1', 'barra2'];
            var t = 0;
            areasStock.forEach(function(a) { t += (product.stockByArea[a] || 0); });
            return Math.round(t * 1000) / 1000;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  CAPTURA DE CANTIDADES — saneamiento de entrada decimal (HOTFIX)
        //  ───────────────────────────────────────────────────────────────────
        //  Los campos de cantidad (inv_cantidadTotal, inv_abierta_N) eran
        //  <input type="number">, que por especificación SOLO acepta el punto
        //  como separador decimal. En un teléfono con el idioma en español, el
        //  teclado numérico decimal suele mostrar coma en vez de punto; al
        //  escribirla, el navegador la descarta EN SILENCIO y los dígitos que
        //  siguen se pegan a la parte entera: "0,850" queda guardado como 850
        //  (un error de ×1000 que ningún aviso detecta, porque 850 sigue
        //  pareciendo una cantidad razonable). Verificado de forma reproducible
        //  con un navegador real antes de este cambio.
        //
        //  La solución no es "validar mejor" un <input type="number">: ese tipo
        //  de campo nunca deja que la coma llegue al valor, sin importar qué se
        //  haga después en JS. Por eso estos campos pasan a ser type="text" con
        //  inputmode="decimal"/"numeric" (mismo teclado numérico en el móvil) y
        //  esta función sanea cada tecla: coma → punto, se descarta cualquier
        //  carácter que no sea dígito o punto, y solo se conserva el primer
        //  punto si el usuario alcanza a teclear más de uno.
        // ══════════════════════════════════════════════════════════════════════

        function _sanearEntradaDecimal(el) {
            if (!el) return;
            var v = String(el.value == null ? '' : el.value).replace(/,/g, '.');
            v = v.replace(/[^0-9.]/g, '');
            var partes = v.split('.');
            if (partes.length > 2) v = partes[0] + '.' + partes.slice(1).join('');
            if (el.value !== v) el.value = v;
        }

        // Botellas enteras (regla 13): no admite fracción — la fracción va en
        // "Abiertas". Basta con descartar cualquier carácter no numérico.
        function _sanearEntradaEntero(el) {
            if (!el) return;
            var v = String(el.value == null ? '' : el.value).replace(/[^0-9]/g, '');
            if (el.value !== v) el.value = v;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  CONVERSIÓN OZ → PUNTOS DE BOTELLA
        // ══════════════════════════════════════════════════════════════════════

        /**
         * convertirOzAPuntos(pesoActualOz, capacidadMl, pesoBotellaLlenaOz)
         * ────────────────────────────────────────────────────────────────────
         * Convierte el peso actual de una botella abierta (en oz) a una fracción
         * de botella (0 = vacía, 1 = llena).
         *
         * Lógica:
         *   liquidoOz    = capacidadMl / 29.5735          (capacidad en oz)
         *   pesoVidrio   = pesoBotellaLlenaOz - liquidoOz  (peso del vidrio)
         *   liquidoActual= pesoActualOz - pesoVidrio        (líquido restante en oz)
         *   puntos       = liquidoActual / liquidoOz         (fracción 0–1)
         *
         * @param {number} pesoActualOz      Peso que marca la báscula ahora (oz)
         * @param {number} capacidadMl       Capacidad nominal de la botella (ml)
         * @param {number} pesoBotellaLlenaOz Peso de la botella cuando estaba llena (oz)
         * @returns {number} Fracción entre 0 y 1 (limitada)
         */
        function convertirOzAPuntos(pesoActualOz, capacidadMl, pesoBotellaLlenaOz) {
            const ML_POR_OZ = 29.5735;
            const liquidoOz       = capacidadMl / ML_POR_OZ;
            const pesoVidrio      = pesoBotellaLlenaOz - liquidoOz;
            const liquidoActualOz = pesoActualOz - pesoVidrio;
            const puntos          = liquidoActualOz / liquidoOz;
            // FIX 3 — PRECISIÓN MATEMÁTICA
            // Math.min/max con aritmética de punto flotante IEEE-754 puede generar
            // resultados como 0.30000000000000004 que se propagan al acumular
            // múltiples botellas y distorsionan los totales de inventario.
            // Solución: redondear el resultado FINAL a exactamente 4 decimales
            // usando multiplicación-entero-división, que es más fiable que
            // parseFloat(toFixed(4)) en todos los motores JS.
            const clamped = Math.min(1, Math.max(0, puntos));
            return Math.round(clamped * 10000) / 10000;
        }

        /**
         * tieneDatosConversion(product)
         * Devuelve true si el producto tiene los NÚMEROS para convertir oz→puntos.
         * No dice si el producto debe contarse así — eso lo decide la casilla.
         */
        function tieneDatosConversion(product) {
            return !!(product &&
                   typeof product.capacidadMl === 'number' && product.capacidadMl > 0 &&
                   typeof product.pesoBotellaLlenaOz === 'number' && product.pesoBotellaLlenaOz > 0);
        }

        /**
         * tieneConversion(product)   — R1, regla 14
         * ─────────────────────────────────────────
         * Decide si ESTE producto se cuenta como botella (enteras + abierta en oz)
         * o como una sola cantidad con decimales.
         *
         * Son dos condiciones y las dos tienen que cumplirse:
         *   1. la casilla "Habilitar conteo de botella en oz" está marcada, y
         *   2. existen capacidadMl y pesoBotellaLlenaOz.
         * Sin (2) la conversión daría NaN, así que la casilla sola no basta.
         *
         * RETROCOMPATIBILIDAD — esto es lo delicado:
         * los productos creados antes de R1 no tienen el campo. Para ellos la regla
         * anterior era "si hay datos, se cuenta en oz", y se conserva exactamente.
         * Un producto ya capturado NO puede cambiar de modo de conteo porque se
         * actualizó la app: eso reinterpretaría conteos guardados y movería el
         * inventario sin que nadie lo tocara.
         */
        function tieneConversion(product) {
            if (!tieneDatosConversion(product)) return false;
            var casilla = product.conteoOzHabilitado;
            if (casilla === undefined || casilla === null) return true;  // producto anterior a R1
            return casilla === true;
        }

        /**
         * calcularTotalConAbiertas(productId, area)
         * ─────────────────────────────────────────
         * Calcula total = enteras + Σ(puntos de cada abierta).
         * Si el producto no tiene datos de conversión, las abiertas se suman
         * tal cual (compatible con comportamiento anterior).
         */
        function calcularTotalConAbiertas(productId, area) {
            const product  = products.find(p => p.id === productId);
            if (!product) return 0;
            const areaData = (inventarioConteo[productId] && inventarioConteo[productId][area]) || { enteras: 0, abiertas: [] };
            const enteras  = areaData.enteras || 0;
            const abiertas = areaData.abiertas || [];

            let sumaAbiertas = 0;
            if (tieneConversion(product)) {
                abiertas.forEach(pesoOz => {
                    sumaAbiertas += convertirOzAPuntos(pesoOz, product.capacidadMl, product.pesoBotellaLlenaOz);
                });
            } else {
                // Fallback: sumar como fracciones directas (comportamiento anterior)
                abiertas.forEach(val => { sumaAbiertas += (val || 0); });
            }

            return enteras + sumaAbiertas;
        }

        // FIX 1 — Fuente única de verdad: inventarioConteo → stockByArea
        // Reconstruye product.stockByArea para todos los productos a partir de
        // inventarioConteo. Ahora incluye la conversión oz→puntos de abiertas.
        function syncStockByAreaFromConteo() {
            products.forEach(p => {
                if (!p.stockByArea) p.stockByArea = { almacen: 0, barra1: 0, barra2: 0 };
                Object.keys(areas).forEach(area => {
                    const d = inventarioConteo[p.id] && inventarioConteo[p.id][area];
                    // Solo sobreescribir si hay un dato explícito en conteo
                    if (d && typeof d.enteras === 'number') {
                        // Almacenar el total real (enteras + puntos de abiertas)
                        p.stockByArea[area] = calcularTotalConAbiertas(p.id, area);
                    }
                });
            });
        }

        function getAvailableGroups() {
            const groups = new Set(products.map(p => p.group).filter(g => g && g.trim() !== ''));
            return ['Todos', ...Array.from(groups).sort()];
        }

        function sbOpen() {
            document.getElementById('sidebar').classList.add('sb-open');
            document.getElementById('sbOverlay').classList.add('sb-open');
            document.getElementById('hamburgerBtn').setAttribute('aria-expanded','true');
            document.body.style.overflow = 'hidden';
        }
        function sbClose() {
            document.getElementById('sidebar').classList.remove('sb-open');
            document.getElementById('sbOverlay').classList.remove('sb-open');
            document.getElementById('hamburgerBtn').setAttribute('aria-expanded','false');
            document.body.style.overflow = '';
            // Devolver foco al botón hamburguesa para accesibilidad
            document.getElementById('hamburgerBtn').focus();
        }
        // BUG-FIX C4: ESC solo cierra el sidebar si ningún modal está abierto
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            const anyModal = ['productModal','orderModal','inventarioModal'].some(
                id => !document.getElementById(id).classList.contains('hidden')
            );
            if (!anyModal) sbClose();
        });

        // ══════════════════════════════════════════════════════════════════
        //  REDISEÑO R2 — UNA SOLA NAVEGACIÓN
        //  ────────────────────────────────────────────────────────────────
        //  Había TRES juegos de botones de navegación en el HTML:
        //    · la barra inferior (#bottomTabBar) — la que se usa;
        //    · el panel lateral (.sb-item) — 11 módulos, se abre con "Más";
        //    · una barra horizontal de pestañas (.tab-btn) que llevaba
        //      `display:none !important` desde hacía varias versiones, con el
        //      comentario "Tabs ocultos (necesarios para switchTab)".
        //
        //  Ese tercer juego era código muerto que seguía vivo solo porque
        //  esta función lo tocaba: pintaba y quitaba un indicador dentro de
        //  botones invisibles en cada cambio de pestaña. Se retiró del HTML y
        //  de aquí. A cambio, switchTab() dice ahora en una sola lectura cuál
        //  es la jerarquía real: la barra inferior es la navegación primaria y
        //  el panel lateral es la hoja "Más", no una navegación paralela.
        //
        //  Los destinos NO cambian (Inicio · Conteo · Pedidos · Compras · Más):
        //  el equipo ya los tiene aprendidos y esta fase no es el momento de
        //  moverlos.
        // ══════════════════════════════════════════════════════════════════
        function switchTab(tab) {
            if (tab === 'admin') tab = 'ajustes';   // v5.81: el Panel Admin se fusionó en Configuración
            if (tab !== 'ajustes' && typeof _adminSubvista !== 'undefined') _adminSubvista = 'panel';   // la gestión de equipo no queda «pegada»
            activeTab = tab;
            // Navegación primaria: la barra inferior.
            document.querySelectorAll('#bottomTabBar .btab-item').forEach(btn => {
                const activo = btn.dataset.btab === tab;
                btn.classList.toggle('btab-active', activo);
                // `aria-current` es lo que un lector de pantalla anuncia como
                // "página actual"; la clase sola solo cambia el color, y el
                // color por sí solo no informa.
                if (activo) btn.setAttribute('aria-current', 'page');
                else        btn.removeAttribute('aria-current');
            });
            // Hoja "Más": refleja el destino activo para que al abrirla se vea
            // dónde está uno, aunque el módulo no esté en la barra inferior.
            document.querySelectorAll('.sb-item').forEach(btn => {
                const activo = btn.dataset.sbTab === tab;
                btn.classList.toggle('sb-active', activo);
                if (activo) btn.setAttribute('aria-current', 'page');
                else        btn.removeAttribute('aria-current');
            });
            saveToLocalStorage();
            renderTab();
        }

        function switchArea(area) {
            if (isInventarioModalOpen) {
                showNotification('Cierra el modal de inventario antes de cambiar de área');
                return;
            }
            selectedArea = area;
            saveToLocalStorage();
            renderTab();
        }

        // Throttling para notificaciones (mínimo 1s entre cada una)
        let notificationTimeout = null;
        // Timer externo para el toast (evita asignar propiedades en elementos DOM)
        let toastHideTimer = null;
        // ════════════════════════════════════════════════════════
        //  C1 — RESULTADO REAL DE LA SUBIDA DE UN CONTEO
        //  ───────────────────────────────────────────────────
        //  syncConteoProductoAtomico() siempre devolvio { ok, motivo }, pero los
        //  dos puntos que la invocan descartaban ese valor. Un rechazo por
        //  version desactualizada quedaba en un console.warn y en el registro de
        //  conflictos — sitios donde un bartender no mira nunca.
        //
        //  Reglas de esta funcion:
        //   · El fallo NUNCA es silencioso. El texto empieza por ⚠️, que en
        //     showNotification() se considera critico y salta el limitador de
        //     1 s. Un aviso de exito si puede perderse por ese limitador, y da
        //     igual: el indicador de la nube queda en verde igualmente.
        //   · Nunca dice que se perdio el conteo, porque no se pierde: sigue en
        //     el dispositivo y se reintenta. Decirle 'error' a secas a alguien que
        //     esta contando 424 productos solo provoca que recuente de mas.
        // ════════════════════════════════════════════════════════
        function _avisarResultadoConteo(res, prodId, area) {
            var prod   = products.find(function(p) { return p.id === prodId; });
            var nombre = prod ? prod.name : prodId;
            var areaTx = (typeof areas === 'object' && areas[area]) ? areas[area] : area;

            if (res && res.ok) {
                updateCloudSyncBadge('ok');
                showNotification('\u2713 Conteo confirmado en ' + areaTx);
                return;
            }

            var motivo = (res && res.motivo) || 'desconocido';

            if (motivo === 'offline' || motivo === 'sin_conexion_bd') {
                // No es un fallo: es el modo sin conexion funcionando como debe.
                _cloudSyncPending = true;
                updateCloudSyncBadge('pending');
                showNotification('\u23f3 Sin conexi\u00f3n \u2014 el conteo sube solo al reconectar');
                return;
            }

            if (motivo === 'conflicto_version') {
                // Otro dispositivo escribio este mismo producto y area. El conteo
                // local NO se pierde y el conflicto queda registrado; lo que no se
                // puede es seguir dejando que el bartender crea que quedo subido.
                updateCloudSyncBadge('error');
                showNotification('\u26a0\ufe0f ' + nombre + ': otro usuario cont\u00f3 este producto en '
                    + areaTx + '. Tu conteo est\u00e1 guardado \u2014 av\u00edsale al jefe de barra.');
                return;
            }

            updateCloudSyncBadge('error');
            var _msgSubida = '\u26a0\ufe0f ' + nombre + ' no se pudo subir a la nube. '
                + 'Sigue guardado en el dispositivo y se reintentar\u00e1.';
            // v5.62 (B2) — «Reintentar» sube el valor que hay AHORA en el dispositivo (no uno viejo) con la misma
            // sincronización versionada: si otro aparato lo cambió, sale «conflicto», nunca se pisa.
            if (typeof avisarErrorRecuperable === 'function') avisarErrorRecuperable(_msgSubida, 'conteo:' + prodId + '|' + area, function() {
                var cur = (typeof inventarioConteo === 'object' && inventarioConteo[prodId] && inventarioConteo[prodId][area]) || null;
                if (!cur) return;
                updateCloudSyncBadge('syncing');
                return syncConteoProductoAtomico(prodId, area, cur.enteras || 0, (cur.abiertas || []).slice())
                    .then(function(r) { _avisarResultadoConteo(r, prodId, area); })
                    .catch(function(e) { _avisarResultadoConteo({ ok: false, motivo: 'excepcion', error: e }, prodId, area); });
            }, res && res.error);
            else showNotification(_msgSubida);
        }

        function showNotification(message, opciones) {
            // Bug #9 fix: alertas críticas siempre pasan, independiente del throttle
            const isCritical = message.startsWith('⚠️') || message.startsWith('❌');
            if (notificationTimeout && !isCritical) return;
            const toast = document.getElementById('toast');
            const toastMessage = document.getElementById('toastMessage');
            if (!toast || !toastMessage) return;
            // D4-C (rediseño 2026-11) — un error (❌) ya no desaparece a los 3 s:
            // queda a la vista hasta que se cierra o lo sustituye otro aviso, y
            // se anuncia como alerta. «Reintentar» solo aparece si quien avisa
            // pasa un manejador real (opciones.reintentar); nunca se inventa.
            // El texto sigue en #toastMessage, igual que antes.
            const reintentar = (opciones && typeof opciones.reintentar === 'function') ? opciones.reintentar : null;
            // v5.62 (B2): un aviso con «Reintentar» (aunque empiece por ⚠️) se queda a la vista como un error, con su botón.
            const esError = message.startsWith('❌') || !!reintentar;
            toast.setAttribute('role', esError ? 'alert' : 'status');
            toast.setAttribute('aria-live', esError ? 'assertive' : 'polite');
            toast.classList.toggle('toast--error', esError);
            _toastAcciones(toast, esError, reintentar);
            toastMessage.textContent = message;
            toast.classList.remove('hidden');
            toast.style.animation = 'none';
            void toast.offsetWidth;
            toast.style.animation = '';
            clearTimeout(toastHideTimer);
            if (!esError) {
                toastHideTimer = setTimeout(() => {
                    toast.classList.add('hidden');
                }, 3000);
            }
            notificationTimeout = setTimeout(() => { notificationTimeout = null; }, 1000);
        }

        /** D4-C — botones del aviso persistente: «Reintentar» (solo con manejador real) y «Cerrar». */
        function _toastAcciones(toast, esError, reintentar) {
            const caja = toast.firstElementChild;
            let acc = document.getElementById('toastAcciones');
            if (!esError) { if (acc) acc.remove(); return; }
            if (!caja) return;
            if (!acc) { acc = document.createElement('span'); acc.id = 'toastAcciones'; acc.className = 'toast-acc'; caja.appendChild(acc); }
            acc.innerHTML = '';
            const boton = (txt, etq, fn) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'toast-acc__btn'; b.textContent = txt;
                if (etq) b.setAttribute('aria-label', etq);
                b.addEventListener('click', fn);
                acc.appendChild(b);
            };
            const cerrar = () => { clearTimeout(toastHideTimer); toast.classList.add('hidden'); };
            // Un solo uso: un doble toque (o un toque tardío sobre el botón ya usado) no repite la acción.
            let usado = false;
            if (reintentar) boton('Reintentar', null, () => { if (usado) return; usado = true; cerrar(); try { reintentar(); } catch (e) { console.error('[Aviso] Reintentar falló:', e); } });
            boton('✕', 'Cerrar aviso', cerrar);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.62 (B2) — REINTENTOS REALES. avisarErrorRecuperable(mensaje, clave, reintentar, error) muestra el aviso de
        //  siempre (MISMO texto) con «Reintentar», que repite LA MISMA operación: la misma función con los mismos
        //  argumentos, con sus mismas confirmaciones, candados y comprobaciones de estado. Por eso no duplica: cada una
        //  ya es atómica (transacción o lote) o comprueba el estado antes de escribir, igual que cuando la persona la
        //  vuelve a lanzar a mano. Reglas:
        //   · Solo con un error RECUPERABLE (red, servidor no disponible, tiempo agotado). Uno DEFINITIVO (permiso
        //     denegado, dato inválido, no existe, el estado cambió) se avisa igual pero sin botón: reintentar no lo arregla.
        //   · El botón es de un solo uso y hay un tope de REINTENTO_MAX intentos seguidos por operación (la cuenta vuelve
        //     a cero a los 2 minutos); al llegar al tope se pide revisar la conexión o avisar, sin ofrecer otro intento.
        //   · Nada se descarta: lo pendiente sigue guardado en el dispositivo mientras tanto.
        // ══════════════════════════════════════════════════════════════════════
        var REINTENTO_MAX = 3, _reintentos = {};
        var _ERRORES_RECUPERABLES = ['unavailable', 'deadline-exceeded', 'resource-exhausted', 'aborted', 'internal', 'unknown', 'cancelled'];
        function errorRecuperable(e) {
            const c = e && e.code ? String(e.code).replace(/^firestore\//, '') : '';
            if (_ERRORES_RECUPERABLES.indexOf(c) !== -1) return true;
            if (c) return false;          // permission-denied, invalid-argument, not-found, failed-precondition, already-exists…
            return true;                  // sin código: fallo de red o tiempo agotado → recuperable
        }
        function avisarErrorRecuperable(mensaje, clave, reintentar, error) {
            const previo = _reintentos[clave];
            if (previo && Date.now() - previo.t > 120000) delete _reintentos[clave];
            const n = _reintentos[clave] ? _reintentos[clave].n : 0;
            if (error && !errorRecuperable(error)) { showNotification(mensaje); return 'definitivo'; }
            if (n >= REINTENTO_MAX) {
                showNotification(mensaje + ' — ya se reintentó ' + n + ' veces. Revisa la conexión o avisa al administrador; lo guardado en el dispositivo no se pierde.');
                return 'tope';
            }
            showNotification(mensaje, { reintentar: function() {
                _reintentos[clave] = { n: n + 1, t: Date.now() };
                // El limitador de 1 s de showNotification se tragaría el «Reintentando…» y, peor, el RESULTADO del intento
                // («✓ Conteo confirmado»): se libera antes y después para que la persona vea qué pasó.
                _liberarLimitadorAvisos();
                showNotification('🔄 Reintentando… (' + (n + 1) + ' de ' + REINTENTO_MAX + ')');
                _liberarLimitadorAvisos();
                return reintentar();
            } });
            return 'reintentable';
        }
        function _liberarLimitadorAvisos() { clearTimeout(notificationTimeout); notificationTimeout = null; }
        /** Aviso del resultado de un reintento: siempre se ve (no lo para el limitador de 1 s). */
        function avisoResultado(msg) { _liberarLimitadorAvisos(); showNotification(msg); }
        window.avisoResultado = avisoResultado;
        window.avisarErrorRecuperable = avisarErrorRecuperable;
        window.errorRecuperable = errorRecuperable;

        // FASE 6 — El buscador del catálogo (Inicio y Productos) lo maneja
        // BusquedaUI (js/06-busqueda-ui.js). Antes esta función, por cada
        // tecla, guardaba TODO el estado en IndexedDB + localStorage y
        // reconstruía la pestaña entera (incluido el input). Queda como puente
        // por si algún botón o script la sigue llamando.
        function updateSearchTerm(value) {
            BusquedaUI.establecer('catalogo', value);
        }

        function updateSelectedGroup(value) {
            // v5.17 — cada grupo recuerda su posición (js/71-posicion-conteo.js):
            // se guarda la del grupo que se deja y se recupera la del que se elige.
            if (typeof posicionGuardarGrupo === 'function') posicionGuardarGrupo(selectedGroup);
            selectedGroup = value;
            saveToLocalStorage();
            renderTab();
            if (typeof posicionRestaurarGrupo === 'function') posicionRestaurarGrupo(value);
        }

        // FIX 4 — Re-render: preservar scroll y foco; evitar salto visual innecesario
        // BUG-FIX m4: _getElementSelector también detecta input de búsqueda por placeholder
        function _getElementSelector(el) {
            if (!el || el === document.body) return null;
            if (el.id) return '#' + el.id;
            // Detectar el input de búsqueda por su placeholder único
            if (el.tagName === 'INPUT' && el.placeholder === 'Buscar...') {
                return '#tabContent input[placeholder="Buscar..."]';
            }
            // Para inputs dentro de tabContent: guardar posición en el formulario
            const parent = el.closest('[data-render-key]');
            if (parent) return '[data-render-key="' + parent.dataset.renderKey + '"] ' + el.tagName.toLowerCase();
            return null;
        }

        function renderTab() {
            updateHeaderActions();
            const content = document.getElementById('tabContent');

            // FIX 4: capturar estado antes del re-render
            const scrollY  = window.scrollY || window.pageYOffset;
            const focused  = document.activeElement;
            const focusedSelector = _getElementSelector(focused);
            // Preservar cursor en inputs de texto (p.ej. buscador)
            const cursorPos = (focused && focused.selectionStart !== undefined) ? focused.selectionStart : null;
            const focusedValue = (focused && focused.tagName === 'INPUT') ? focused.value : null;

            content.style.animation = 'none';
            void content.offsetWidth;
            content.style.animation = '';

            switch(activeTab) {
                case 'inicio':          content.innerHTML = renderInicioTab(); break;
                case 'productos':       content.innerHTML = renderProductosTab(); break;
                case 'pedidos':         content.innerHTML = renderPedidosTab(); break;
                case 'inventario':      content.innerHTML = renderInventarioTab(); break;
                case 'historia':        content.innerHTML = renderHistoriaTab(); break;
                case 'compras':         content.innerHTML = renderComprasTab(); break;
                case 'recetario':       content.innerHTML = renderRecetarioTab(); break;
                case 'ventas':          content.innerHTML = renderVentasTab(); break;
                case 'pedido_sugerido': content.innerHTML = (typeof renderPedidoSugeridoTab === 'function') ? renderPedidoSugeridoTab() : renderInicioTab(); break;   // v5.28
                case 'importar':        content.innerHTML = (typeof renderImportarTab === 'function') ? renderImportarTab() : renderInicioTab(); break;   // v5.18
                case 'papelera':        content.innerHTML = (typeof renderPapeleraTab === 'function') ? renderPapeleraTab() : renderInicioTab(); break;   // v5.19
                case 'ajustes':         content.innerHTML = renderAjustesTab(); break;
                case 'notificaciones':  content.innerHTML = renderNotificacionesTab(); break;
                case 'admin':           content.innerHTML = isAdmin() ? renderAdminTab() : renderInicioTab(); break;
                // v5.33: pestaña desconocida → Inicio (solo pinta; no modifica activeTab, no guarda, no sincroniza)
                default:                content.innerHTML = renderInicioTab(); break;
            }

            // FASE 6 — centinelas de carga incremental y altura del encabezado
            // para la barra de búsqueda pegajosa.
            if (typeof BusquedaUI !== 'undefined') BusquedaUI.trasRender();
            // v5.17 — el riel de grupos conserva su desplazamiento y el grupo
            // activo queda a la vista (js/71-posicion-conteo.js).
            if (typeof posicionTrasRender === 'function') posicionTrasRender();
            // v5.19 — si el Total cambió (compra/venta guardada aquí), publicarlo
            // para el equipo. Con espera e intervalo mínimo: no cuesta por toque.
            if (typeof totalPublicadoQuizasPublicar === 'function') totalPublicadoQuizasPublicar(false);

            // FIX 4: restaurar scroll (en siguiente frame para no luchar con el layout)
            // v5.17 — sin animación: html tiene scroll-behavior:smooth y la
            // lista "viajaba" visiblemente hasta su sitio en cada repintado.
            if (scrollY > 0) {
                requestAnimationFrame(() => {
                    if (typeof posicionIrA === 'function') posicionIrA(scrollY); else window.scrollTo(0, scrollY);
                });
            }

            // FIX 4: restaurar foco y cursor si el elemento existe en el nuevo DOM
            if (focusedSelector) {
                requestAnimationFrame(() => {
                    try {
                        const restored = document.querySelector(focusedSelector);
                        if (restored && typeof restored.focus === 'function') {
                            restored.focus({ preventScroll: true });
                            if (cursorPos !== null && restored.setSelectionRange) {
                                const len = (focusedValue !== null ? focusedValue : restored.value).length;
                                const pos = Math.min(cursorPos, len);
                                restored.setSelectionRange(pos, pos);
                            }
                        }
                    } catch (_) { /* selector inválido — ignorar */ }
                });
            }
        }

        /**
         * REDISEÑO R3 — el chip "Solo lectura" de la cabecera.
         *
         * Estaba escrito tres veces idéntico (Productos, Recetario, Ventas) con
         * `rgba(255,255,255,.55)` a mano: en tema claro quedaba ilegible y no
         * había forma de cambiarlo en un sitio. Ahora es una función y un badge
         * del kit, igual que el resto de los estados de la app.
         *
         * Neutral a propósito: que tu rol no pueda escribir aquí no es un fallo
         * ni un aviso. El rojo se reserva para lo que está mal.
         */
        function _chipSoloLectura() {
            if (typeof UI !== 'undefined' && UI.badge) {
                return UI.badge({ texto: 'Solo lectura', tono: 'neutral', vivo: false });
            }
            return '<span class="bi-badge bi-badge--neutral">Solo lectura</span>';
        }

        /**
         * R8 — Botón del encabezado con clases del sistema de diseño.
         * Antes cada botón repetía ~300 caracteres de utilidades Tailwind,
         * medía 32-40 px de alto y en celular (390 px) la fila de Productos
         * desbordaba la pantalla. Ahora: 44 px de alto, una sola definición
         * (.hd-btn), la fila baja a su propio renglón y se parte en líneas.
         * tono: 'primario' (latón, acción decisiva) | 'ok' | 'acento' | 'peligro' | 'neutro'
         */
        function _hdBtn(onclick, icono, largo, corto, tono, aria) {
            return '<button type="button" class="hd-btn hd-btn--' + tono + '" onclick="' + onclick + '"' +
                (aria ? ' aria-label="' + aria + '" title="' + aria + '"' : '') + '>' +
                '<i class="fa-solid ' + icono + '" aria-hidden="true"></i>' +
                (largo ? '<span class="hd-btn__txt-largo">' + largo + '</span>' : '') +
                (corto ? '<span class="hd-btn__txt-corto">' + corto + '</span>' : '') +
                '</button>';
        }

        function updateHeaderActions() {
            const headerActions = document.getElementById('headerActions');
            if (activeTab === 'inicio') {
                // En inicio: header limpio — acciones en las tarjetas y stats
                headerActions.innerHTML = '';
            } else if (activeTab === 'inventario') {
                // Conteo — botón Excel para exportar
                // v5.73 — en Físico vs Sistema no: ahí se exporta desde su ⋮ (las diferencias), y dos «Excel»
                // distintos en la misma pantalla confundían (autorizado por Eduardo).
                headerActions.innerHTML = (typeof auditoriaView !== 'undefined' && auditoriaView === 'fisico_vs_sistema')
                    ? '' : _hdBtn('exportarAuditoriaExcel()', 'fa-download', 'Excel', '', 'ok');
            } else if (activeTab === 'productos') {
                // v5.70 — las acciones del catálogo (Agregar, Importar, Publicar,
                // Exportar, Eliminar) viven en el ⋮ del encabezado de la pantalla
                // (_productosMenuHtml): la barra superior queda limpia.
                if (isAdmin()) {
                    headerActions.innerHTML = '';
                } else {
                    headerActions.innerHTML = _chipSoloLectura();
                }
            } else if (activeTab === 'recetario') {
                // RECETARIO-1 — sin recipe.edit, solo la etiqueta de solo lectura.
                // v5.70 — «Nueva receta» y «Publicar recetario» pasaron al ⋮ del
                // encabezado de la pantalla (recetarioMenuHtml, js/92), como Productos.
                if (hasPermission('recipe.edit')) {
                    headerActions.innerHTML = '';
                } else {
                    headerActions.innerHTML = _chipSoloLectura();
                }
            } else if (activeTab === 'ventas') {
                // FASE 10 — mismo criterio: sin sales.import no hay botón de
                // escritura, solo la etiqueta de solo lectura.
                // v5.18 — importar ventas vive en el módulo "Importar desde
                // Excel" (decisión de Eduardo, 6-oct-2026): aquí ya no hay botón.
                if (hasPermission('sales.import')) {
                    headerActions.innerHTML = '';
                } else {
                    headerActions.innerHTML = _chipSoloLectura();
                }
            } else {
                headerActions.innerHTML = '';
            }
        }

        /**
         * _getAuditConteoParaProducto(prodId)
         * ─────────────────────────────────────
         * Devuelve los datos de auditoría para un producto desglosados por área.
         * Fuente: auditoriaConteo (admin) o myAuditoriaConteo (usuario regular),
         * exactamente la misma lógica que usa renderAuditoriaConteo().
         *
         * Retorna un objeto { almacen, barra1, barra2, _hayDatos } donde cada área es:
         *   null  → sin datos contados
         *   { enteras, numAbiertas, sumaAbiertas } → con datos
         */
        function _getAuditConteoParaProducto(prodId) {
            // Misma fuente de verdad que renderAuditoriaConteo
            // FASE 2B — el criterio deja de ser el rol y pasa a ser el
            // permiso de privacidad: auditoriaConteo agrega el conteo de
            // todas las personas, myAuditoriaConteo es solo el propio.
            const conteoFuente = puedeVerConteosAjenos() ? auditoriaConteo : myAuditoriaConteo;
            const AREAS        = AREAS_CONTEO;
            var result         = { _hayDatos: false };
            // FIX: buscar el producto para aplicar conversión oz→puntos si corresponde.
            // Sin esto, sumaAbiertas era la suma cruda de oz (ej. 33.45) en lugar de
            // la fracción de botella (ej. 0.86), haciendo que el total en el chip
            // mostrara valores absurdos como "2 + 33 = 35" en vez de "2.86 botellas".
            const product = products.find(function(p) { return p.id === prodId; });
            const usaConv = product ? tieneConversion(product) : false;

            AREAS.forEach(function(area) {
                var d = conteoFuente[prodId] && conteoFuente[prodId][area];
                if (!d) { result[area] = null; return; }

                var enteras     = d.enteras || 0;
                var abiertasArr = d.abiertas || [];
                // FIX: aplicar conversión oz→puntos si el producto la soporta.
                // Para productos sin conversión, sumamos directo (fracciones ya normalizadas).
                var suma = 0;
                if (usaConv) {
                    abiertasArr.forEach(function(oz) {
                        suma += convertirOzAPuntos(oz || 0, product.capacidadMl, product.pesoBotellaLlenaOz);
                    });
                    suma = Math.round(suma * 10000) / 10000;
                } else {
                    suma = abiertasArr.reduce(function(s, v) { return s + (v || 0); }, 0);
                }
                var hayValor = enteras > 0 || abiertasArr.some(function(v) { return v > 0; });

                if (hayValor) {
                    result[area]     = { enteras: enteras, numAbiertas: abiertasArr.length, sumaAbiertas: suma };
                    result._hayDatos = true;
                } else {
                    result[area] = null;
                }
            });

            return result;
        }

        // FASE 6 — región de resultados de Inicio. La llama renderInicioTab()
        // y, sin reconstruir la pestaña, BusquedaUI al buscar o filtrar.
        function _renderInicioResultados() {
            const r   = _buscarCatalogo();
            const filteredProducts = r.items;
            const lim = BusquedaUI.limite('catalogo');
            let html = '';
            // ── Tarjetas de productos ─────────────────────────────────────────
            if (products.length === 0) {
                html += '<div class="inicio-vacio">'
                      + '<i class="fa-solid fa-box inicio-vacio__ico" aria-hidden="true"></i>'
                      + '<p class="inicio-vacio__txt">No hay productos en el catálogo</p></div>';
            } else if (filteredProducts.length === 0) {
                html += BusquedaUI.vacio('catalogo', 'productos');
            } else {
                html += BusquedaUI.resumen('catalogo', r.coincidencias, r.total, 'producto', 'productos');
                filteredProducts.slice(0, lim).forEach((product, idx) => {
                    // FIX: sba (stockByArea) eliminada — ya no se usa en los chips.
                    // hasData ahora refleja si hay datos de auditoría, que es lo que
                    // muestran los chips (antes usaba getTotalStock/stockByArea, inconsistente).
                    //
                    // FASE 11B (parte 2) — la línea "Total:" también dejó de usar
                    // getTotalStock() (el caché stockByArea, que se queda rancio:
                    // ver claude/analisis-stock-teorico-2026-09-18.md §6-9 y
                    // claude/estado-y-premium-1-2026-09-22.md §4). Ahora usa
                    // existenciaMostrada(), la MISMA cifra que ya decide "Bajo
                    // mínimo", "Pedido sugerido" y los niveles de alerta — para
                    // que la tarjeta nunca se contradiga a sí misma. Mientras no
                    // se cierre/contabilice el inventario en curso, esa cifra
                    // sigue siendo el respaldo operativo (idéntica a como se veía
                    // antes); el día que se contabilice, las cuatro cifras
                    // avanzan juntas sin tocar una sola línea de este archivo.
                    const total   = existenciaMostrada(product);
                    const adCheck = _getAuditConteoParaProducto(product.id);
                    const hasData = adCheck._hayDatos || total > 0;
                    const delay   = Math.min(idx * 30, 400);
                    const nivel   = (typeof nivelAlertaProducto === 'function') ? nivelAlertaProducto(product) : null;
                    const pedido  = (typeof pedidoSugeridoProducto === 'function') ? pedidoSugeridoProducto(product) : null;

                    // ══════════════════════════════════════════════════════
                    //  REDISEÑO R3 — la tarjeta de producto
                    //  ────────────────────────────────────────────────────
                    //  Misma información que antes, reordenada para que se
                    //  lea de un vistazo en una lista de 431:
                    //    · monograma a la izquierda (sustituye a cualquier
                    //      imagen: tres letras y un tinte por grupo);
                    //    · nombre y meta en el centro;
                    //    · la EXISTENCIA a la derecha, en mono tabular, de
                    //      modo que la columna de cifras se escanee en
                    //      vertical sin leer los nombres;
                    //    · los badges de nivel salen de UI.badge(), el mismo
                    //      diccionario que usa el resto de la app, en vez de
                    //      tres spans con emoji propios de esta pantalla.
                    //  Se conservan intactos los atributos funcionales
                    //  (data-sbx-item, data-sbx-principal, data-pm-ficha) y
                    //  las clases que el buscador y las pruebas usan.
                    // ══════════════════════════════════════════════════════
                    var monograma = (typeof UI !== 'undefined' && UI.mono)
                                    ? UI.mono(product.name, product.group) : '';
                    html += '<div class="prd-card' + (hasData ? ' has-data' : '') + '" data-sbx-item style="animation-delay:' + delay + 'ms">';

                    html += '<div class="prd-card__top">';
                    html += monograma;
                    html += '<div class="prd-card__ident">';
                    // PREMIUM — el nombre abre la ficha del producto (existencia,
                    // compras, costo, inicial de la semana). Delegado en 83-panel.js.
                    html += '<button type="button" class="prd-card__name pm-nombre-btn" data-pm-ficha="' + escapeHtml(product.id) + '" title="Ver ficha del producto">' + resaltarBusqueda(product.name, searchTerm) + '</button>';
                    html += '<div class="prd-card__meta">'
                          + '<span class="prd-card__grupo">' + escapeHtml(product.group || 'General') + '</span>'
                          + '<span class="prd-card__sep">·</span>' + escapeHtml(product.unit || '')
                          + '<span class="prd-card__sep">·</span>' + resaltarBusqueda(product.id, searchTerm)
                          + '</div>';
                    html += '</div>';
                    // La existencia, a la derecha y en mono. Es la MISMA cifra que
                    // decide los badges y el pedido sugerido (existenciaMostrada),
                    // así que la tarjeta no se puede contradecir a sí misma.
                    html += '<div class="prd-card__cifra">'
                          + '<span class="num bi-cifra' + (nivel === 'limitado' ? ' bi-cifra--danger' : (nivel === 'advertencia' ? ' bi-cifra--warn' : '')) + '">Total: ' + total.toFixed(2) + '</span>'
                          + '</div>';
                    html += '</div>';

                    // FASE 11B (parte 2) — un solo badge, el nivel MÁS severo que
                    // aplique (nivelAlertaProducto ya resuelve la jerarquía:
                    // limitado ⊂ advertencia ⊂ bajo). _bajoMinimo() sigue siendo
                    // el criterio de los chips/contadores — esto solo decide qué
                    // etiqueta mostrar dentro de ese mismo conjunto.
                    if (nivel) {
                        var textoNivel = (nivel === 'bajo')
                                         ? 'Bajo mínimo (' + product.stockMinimo + ')'
                                         : (nivel === 'advertencia' ? 'Advertencia producto bajo' : 'Limitado');
                        var tonoNivel  = (nivel === 'limitado') ? 'danger'
                                       : (nivel === 'advertencia' ? 'warn' : 'neutral');
                        html += '<div class="prd-card__estado">';
                        html += (typeof UI !== 'undefined' && UI.badge)
                                ? UI.badge({ texto: textoNivel, tono: tonoNivel, vivo: false })
                                : '<span class="bi-badge bi-badge--' + tonoNivel + '">' + escapeHtml(textoNivel) + '</span>';
                        html += '</div>';
                    }

                    // FASE 11B (parte 2) — pedido sugerido, solo cuando hay algo
                    // honesto que mostrar: con cantidad (>0), o explícitamente
                    // sin poder calcularla (falta `conversion`) para un producto
                    // que sí está por debajo del mínimo. Nunca un número inventado.
                    if (typeof pedido === 'number' && pedido > 0) {
                        html += '<div class="prd-card__pedido">'
                              + '<span class="prd-card__pedido-txt">Pedido sugerido <b class="num">' + pedido + '</b></span>'
                              + '<button type="button" class="prd-card__pedido-btn" onclick="agregarPedidoSugerido(\'' + jsArg(product.id) + '\')" title="Agregar la cantidad sugerida al carrito">Al carrito</button>'
                              + '</div>';
                    } else if (pedido === null && nivel) {
                        html += '<div class="prd-card__pedido prd-card__pedido--sin-datos">Sin dato de conversión para sugerir cantidad</div>';
                    }

                    // Chips por área — lo contado en el conteo operativo en vivo
                    // (auditoriaConteo), que es distinto de la existencia de
                    // arriba: ver claude/fase11b-parte2-pedido-sugerido §2.
                    var ad          = adCheck;   // reutilizar el resultado ya calculado arriba
                    var CHIP_LABELS = areas;     // R6: las etiquetas salen de la configuracion
                    html += '<div class="prd-card__areas">';
                    AREAS_CONTEO.forEach(function(area) {
                        var d          = ad[area];
                        var totalAudit = d ? (d.enteras + d.sumaAbiertas) : null;
                        html += '<div class="prd-area-chip' + (totalAudit === null ? ' prd-area-chip--vacio' : '') + '">';
                        html += '<span class="prd-area-chip__label">' + escapeHtml(CHIP_LABELS[area]) + '</span>';
                        html += '<span class="prd-area-chip__val num">'
                              + (totalAudit !== null ? totalAudit.toFixed(2) : '—')
                              + '</span>';
                        html += '</div>';
                    });
                    html += '</div>';

                    // Acciones, al pie: así el nombre del producto se queda con
                    // todo el ancho de arriba (los nombres reales son largos:
                    // "ACEITUNA SIN HUESO", "LIMON CON SEMILLA").
                    html += '<div class="prd-card__actions">';
                    html += '<button class="prd-action-btn cart" data-sbx-principal onclick="addToCart(\'' + jsArg(product.id) + '\')" title="Agregar al carrito" aria-label="Agregar al carrito">'
                          + '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg></button>';
                    if (isAdmin()) {
                        html += '<button class="prd-action-btn edit" onclick="editProduct(\'' + jsArg(product.id) + '\')" title="Editar producto" aria-label="Editar producto">'
                              + '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg></button>';
                        html += '<button class="prd-action-btn del" onclick="deleteProduct(\'' + jsArg(product.id) + '\')" title="Eliminar producto" aria-label="Eliminar producto">'
                              + '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg></button>';
                    }
                    html += '</div>';

                    html += '</div>';
                });
            }
            html += BusquedaUI.centinela('catalogo', filteredProducts.length - lim);
            return { html: html, coincidencias: r.coincidencias, total: r.total };
        }

        function renderInicioTab() {
            const totalProducts    = products.length;
            const totalStockAll    = products.reduce((s, p) => s + getTotalStock(p), 0);
            const cartCount        = cart.reduce((s, c) => s + (c.quantity || 1), 0); // FIX: era c.qty (undefined), debe ser c.quantity
            const ordersCount      = orders.length;
            const syncOn           = typeof _syncEnabled !== 'undefined' ? _syncEnabled : true;

            // ── PREMIUM — panel de indicadores y gráficas (js/83-panel.js).
            // Sustituye la rejilla 2×2: conserva Productos, Carrito y Pedidos
            // (mismas acciones) y suma bajo mínimo, valor, compras de la
            // semana, estado del inventario y existencia de la semana.
            // v5.23 — el tablero de arranque (saludo, inventario, alertas, pedido
            // sugerido y módulos) va primero; el panel de indicadores sigue debajo
            // sin su tarjeta de inventario, que el tablero ya muestra.
            let html = (typeof renderInicioTablero === 'function') ? renderInicioTablero() : '';
            html += (typeof renderPanelInicio === 'function')
                ? renderPanelInicio({ sinInventario: typeof renderInicioTablero === 'function' }) : '';

            // ── Búsqueda (FASE 6: barra unificada, comparte estado con Productos) ──
            html += BusquedaUI.barra('catalogo', {
                placeholder: 'Buscar por nombre, código, PV o grupo…',
                etiqueta: 'Buscar productos del catálogo',
                sticky: true
            });

            // ── Pill-rail de grupos (horizontal, sin select) ───────────────────
            html += '<div class="grp-rail-wrap"><div class="grp-rail">';
            getAvailableGroups().forEach(function(g) {
                var isActive = selectedGroup === g;
                html += '<button type="button" class="grp-pill' + (isActive ? ' grp-pill--active' : '') + '"'
                      + ' onclick="updateSelectedGroup(\'' + jsArg(g) + '\')">'
                      + escapeHtml(g)
                      + '</button>';
            });
            html += '</div></div>';
            html += BusquedaUI.chips('catalogo', _chipsCatalogo(false));

            // v5.28 (pedido de Eduardo, 15-oct-2026) — sin "+ Producto" ni
            // "Eliminar todos los productos" en Inicio: agregar, importar,
            // publicar y eliminar viven en la barra de acciones de Productos.

            // ── Tarjetas de productos (región que refresca la búsqueda) ──────
            html += BusquedaUI.region('catalogo', _renderInicioResultados().html);

            // ── Sincronización ─────────────────────────────────────────────────
            html += '<div class="sync-card" style="margin-top:14px;">';
            html += '<h3><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Sincronización</h3>';
            html += '<div class="sync-card__row">';
            html += '<div><div class="sync-status-text">'
                  + (typeof UI !== 'undefined' && UI.badge
                     ? UI.badge(syncOn ? 'sincronizado' : 'pendiente', { texto: syncOn ? 'Activa' : 'Pausada' })
                     : (syncOn ? 'Activa' : 'Pausada'))
                  + '</div>'
                  + '<div class="sync-status-sub">' + (syncOn ? 'Datos subiéndose automáticamente a la nube.' : 'Sincronización en pausa.') + '</div></div>';
            html += '<button class="sync-pause-btn" onclick="toggleSyncEnabled(); renderTab();">'
                  + '<svg width="13" height="13" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="' + (syncOn ? 'M10 9v6m4-6v6' : 'M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z') + 'M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>'
                  + (syncOn ? 'Pausar' : 'Reanudar') + '</button>';
            html += '</div></div>';

            // v5.28 — la tarjeta "Reportes publicados" salió de Inicio. Generar,
            // descargar y eliminar reportes sigue en Administración, y los
            // publicados se ven en Historia (js/50-roles-permisos.js).

            return html;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  CATÁLOGO DE PRODUCTOS — R5
        //  ────────────────────────────────────────────────────────────────────
        //  Antes esta pantalla mostraba tres columnas: nombre, grupo y unidad.
        //  El catálogo guarda mucho más —precio, mínimo, proveedor, PV, modo de
        //  conteo— y no había forma de verlo sin abrir producto por producto.
        //
        //  Se usan los tokens del tema (var(--surface), var(--txt-primary)…) en
        //  vez de colores fijos: la tabla anterior forzaba fondo blanco y en
        //  modo oscuro quedaba ilegible.
        // ══════════════════════════════════════════════════════════════════════

        function _celdaNum(v, sufijo) {
            if (typeof v !== 'number' || !isFinite(v)) return '<span style="color:var(--txt-muted)">—</span>';
            return escapeHtml(v.toLocaleString('es-MX', { maximumFractionDigits: 3 })) + (sufijo || '');
        }

        // ══════════════════════════════════════════════════════════════════
        //  ACCIONES DEL CATÁLOGO — historia: v5.28 barra propia (Agregar ·
        //  Importar · Publicar · Eliminar); v5.70 todo pasa al ⋮ del encabezado.
        // ══════════════════════════════════════════════════════════════════
        // v5.70 — pedido de Eduardo (5-dic-2026): TODAS las acciones del catálogo dentro de un solo ⋮ en el
        // encabezado de Productos (mismo lugar que el ⋮ de Compras y Conteo); la pantalla queda para el catálogo.
        //   Agregar producto · Importar desde Excel · Publicar catálogo · Exportar existencias · Eliminar todos
        // Mismas funciones, mismos eventos y mismos permisos que antes: openProductModal, importarElegirArchivo,
        // publicarCatalogoFirestore, exportarExistenciasExcel (js/97, inventory.export, también sin ser
        // administrador; conserva el id #exExistenciasBtn) y deleteAllProducts (doble confirmación). Con cambios
        // sin publicar, el ⋮ lleva un punto verde y la opción dice «Publicar cambios pendientes».
        // Sin manejadores en línea: delegación por data-pa-*.
        var _paMenuAbierto = false;
        function _productosMenuHtml(admin) {
            var exportar = (typeof existenciasExportBotonHtml === 'function') ? existenciasExportBotonHtml() : '';
            if (!admin && !exportar) return '';
            var pendiente = admin && (typeof catalogoTieneCambiosSinPublicar === 'function') && catalogoTieneCambiosSinPublicar();
            _paMenuAbierto = false;   // cada pintado de la pantalla arranca con el menú cerrado
            var h = '<div class="rec-menu pa-menu" data-pa-menu-wrap>'
                  + '<button type="button" class="rec-menu__btn" id="paMenuBtn" data-pa-menu aria-haspopup="menu" aria-controls="paMenuLista"'
                  + ' aria-expanded="false" aria-label="Acciones del catálogo' + (pendiente ? ' — hay cambios sin publicar' : '') + '" title="Acciones del catálogo">'
                  + '<i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>'
                  + (pendiente ? '<span class="pa-menu__punto" aria-hidden="true"></span>' : '') + '</button>'
                  + '<div class="rec-menu__lista" id="paMenuLista" role="menu" aria-label="Catálogo" hidden>';
            if (admin) {
                h += '<button type="button" role="menuitem" class="rec-menu__item" data-pa-accion="agregar">'
                   + '<i class="fa-solid fa-plus" aria-hidden="true"></i><span>Agregar producto</span></button>'
                   + '<button type="button" role="menuitem" class="rec-menu__item" data-pa-accion="importar" aria-label="Importar catálogo desde Excel">'
                   + '<i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i><span>Importar desde Excel</span></button>'
                   + '<button type="button" role="menuitem" class="rec-menu__item" data-pa-accion="publicar"'
                   + ' aria-label="Publicar catálogo — ' + (pendiente ? 'hay cambios sin publicar' : 'sin cambios pendientes') + '">'
                   + '<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i><span>' + (pendiente ? 'Publicar cambios pendientes' : 'Publicar catálogo') + '</span></button>';
            }
            h += exportar;
            if (admin) {
                h += '<button type="button" role="menuitem" class="rec-menu__item rec-menu__item--peligro" data-pa-accion="eliminar"'
                   + ' aria-label="Eliminar todos los productos"' + (products.length ? '' : ' disabled') + '>'
                   + '<i class="fa-solid fa-trash" aria-hidden="true"></i><span>Eliminar todos los productos</span></button>';
            }
            return h + '</div></div>';
        }

        function _paMenuPintar(enfocar) {
            var w = document.querySelector('[data-pa-menu-wrap]');
            if (!w) return;
            var l = w.querySelector('.rec-menu__lista'), b = w.querySelector('[data-pa-menu]');
            if (l) l.hidden = !_paMenuAbierto;
            if (b) b.setAttribute('aria-expanded', _paMenuAbierto ? 'true' : 'false');
            if (_paMenuAbierto && l) { var it = l.querySelector('[role="menuitem"]:not([disabled])'); if (it && it.focus) it.focus(); }
            else if (enfocar && b && b.focus) b.focus();
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var t = e.target && e.target.closest ? e.target : null;
                if (!t) return;
                if (t.closest('[data-pa-menu]')) { _paMenuAbierto = !_paMenuAbierto; _paMenuPintar(false); return; }
                var item = t.closest('[data-pa-accion]');
                if (item) {
                    _paMenuAbierto = false; _paMenuPintar(false);
                    if (item.disabled) return;
                    var acc = item.getAttribute('data-pa-accion');
                    if (acc === 'agregar') openProductModal();
                    else if (acc === 'importar') importarElegirArchivo('catalogo');
                    else if (acc === 'publicar') publicarCatalogoFirestore();
                    else if (acc === 'exportar') exportarExistenciasExcel();
                    else if (acc === 'eliminar') deleteAllProducts();
                    return;
                }
                if (_paMenuAbierto && !t.closest('[data-pa-menu-wrap]')) { _paMenuAbierto = false; _paMenuPintar(false); }
            });
            document.addEventListener('keydown', function(e) {
                if (!_paMenuAbierto) return;
                if (e.key === 'Escape') { _paMenuAbierto = false; _paMenuPintar(true); return; }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    var items = Array.prototype.slice.call(document.querySelectorAll('#paMenuLista [role="menuitem"]:not([disabled])'));
                    if (!items.length) return;
                    e.preventDefault();
                    var k = items.indexOf(document.activeElement);
                    k = e.key === 'ArrowDown' ? (k + 1) % items.length : (k - 1 + items.length) % items.length;
                    items[k].focus();
                }
            });
        }

        function renderProductosTab() {
            const admin = isAdmin();
            // v5.70 — todas las acciones (y «Exportar existencias», que ve quien tiene inventory.export) van en
            // el ⋮ del encabezado; quedan fuera de la región de búsqueda: actúan sobre el catálogo completo.
            let html = UI.cabecera('Productos', 'Catálogo del bar: existencias, precios y datos de cada producto.')
                .replace(/<\/header>$/, _productosMenuHtml(admin) + '</header>');

            // ── Buscador ──────────────────────────────────────────────────────
            // Mismo buscador y mismo estado que Inicio (clave 'catalogo'): filtrar
            // aquí y allá no puede dar resultados distintos.
            html += BusquedaUI.barra('catalogo', {
                placeholder: 'Buscar por nombre, código, PV o proveedor…',
                etiqueta: 'Buscar en el catálogo de productos',
                sticky: true
            });

            // ── Pill-rail de grupos ───────────────────────────────────────────
            html += '<div class="grp-rail-wrap"><div class="grp-rail">';
            getAvailableGroups().forEach(function(group) {
                var isActive = selectedGroup === group;
                html += '<button type="button" class="grp-pill' + (isActive ? ' grp-pill--active' : '') + '"'
                      + ' onclick="updateSelectedGroup(\'' + jsArg(group) + '\')">'
                      + escapeHtml(group)
                      + '</button>';
            });
            html += '</div></div>';

            html += BusquedaUI.chips('catalogo', _chipsCatalogo(admin));

            if (!admin) {
                html += '<div style="background:var(--accent-dim);border:1px solid var(--accent-dim2);border-radius:var(--r-md);padding:8px 12px;margin-bottom:12px;font-size:.78rem;color:var(--accent);"><i class="fa-solid fa-clipboard-list" aria-hidden="true"></i> Catálogo de solo lectura — solo el administrador puede modificar productos</div>';
            }

            // ── Catálogo vacío ────────────────────────────────────────────────
            if (products.length === 0) {
                html += '<div style="text-align:center;padding:42px 18px;background:var(--surface);'
                     + 'border:1px solid var(--border-mid);border-radius:12px">'
                     + '<i class="fa-solid fa-box inicio-vacio__ico" aria-hidden="true"></i>'
                     + '<div style="font-weight:600;margin-bottom:6px">El catálogo está vacío</div>'
                     + '<div style="color:var(--txt-secondary);font-size:.88rem;max-width:420px;margin:0 auto;line-height:1.55">'
                     + (admin
                        ? 'Importa el Excel del catálogo con el botón de arriba, o agrega un producto a mano. '
                          + 'Al reimportar, los productos que ya existan se actualizan en vez de duplicarse.'
                        : 'Todavía no hay productos cargados. El administrador los importa desde Excel.')
                     + '</div></div>';
                return html;
            }

            // ── Resultados (región que refresca la búsqueda) ─────────────────
            html += BusquedaUI.region('catalogo', _renderProductosResultados(admin).html);
            return html;
        }

        // FASE 6 — región de resultados del catálogo. Queda entre
        // renderProductosTab y renderPedidosTab a propósito: es parte de la
        // misma pantalla y así la aísla pruebas/prueba-r5.js.
        /**
         * D5-B (rediseño 2026-11) — «Más datos» del catálogo en el teléfono.
         * Por debajo de 768 px la tabla oculta Grupo, Unidad, Precio, Mínimo,
         * PV y Proveedor (.cat-col-sec); este desplegable los deja consultables
         * en la misma fila, sin desplazamiento horizontal. En escritorio no se
         * muestra (las columnas están visibles). Solo presentación: lee el
         * producto y no cambia nada. <details> no es un <button>: no agranda
         * la fila cerrada ni compite con Editar/Eliminar.
         */
        function _catMasDatos(product) {
            var vacio = '<span class="cat-mas__nd">—</span>';
            var dato = function(etq, val) { return '<div><dt>' + etq + '</dt><dd>' + val + '</dd></div>'; };
            var pv = precioProducto(product);   // v5.47 — precio vigente: última compra o, si no hay, el del catálogo
            var precio = typeof pv === 'number'
                ? escapeHtml(typeof biDinero === 'function' ? biDinero(pv) : '$' + pv.toFixed(2)) : vacio;
            return '<details class="cat-mas"><summary>Más<span class="cat-mas__mas"> datos</span></summary><dl class="cat-mas__dl">'
                 + dato('Grupo', escapeHtml(product.group || 'General'))
                 + dato('Unidad', escapeHtml(product.unit || '—'))
                 + dato('Precio', precio)
                 + dato('Mínimo', _celdaNum(product.stockMinimo))
                 + dato('PV', product.pv ? '<span class="num">' + escapeHtml(product.pv) + '</span>' : vacio)
                 + dato('Proveedor', product.proveedor ? escapeHtml(product.proveedor) : vacio)
                 + '</dl></details>';
        }

        function _renderProductosResultados(admin) {
            if (typeof admin === 'undefined') admin = isAdmin();
            const r   = _buscarCatalogo();
            const filteredProducts = r.items;
            const lim = BusquedaUI.limite('catalogo');
            let html = '';

            // ── Resumen ───────────────────────────────────────────────────────
            // Los dos contadores de la derecha no son decoración: un producto sin
            // precio no se puede costear y uno sin PV no cruza con las ventas de
            // Parrot. Verlos aquí evita descubrirlo al final, cuando ya estorba.
            var sinPrecio = 0, sinPV = 0;
            products.forEach(function(p) {
                if (typeof precioProducto(p) !== 'number') sinPrecio++;
                if (!p.pv) sinPV++;
            });
            // v5.28 — microcopy "123 productos • 9 visibles".
            html += '<div class="pa-micro">';
            html += '<span>' + products.length + ' producto' + (products.length === 1 ? '' : 's')
                 + ' • ' + filteredProducts.length + ' visible' + (filteredProducts.length === 1 ? '' : 's') + '</span>';
            if (sinPrecio || sinPV) {
                html += '<span class="pa-micro__der">'
                     + (sinPrecio ? sinPrecio + ' sin precio' : '')
                     + (sinPrecio && sinPV ? ' · ' : '')
                     + (sinPV ? sinPV + ' sin PV' : '') + '</span>';
            }
            html += '</div>';

            // ── Filtro sin resultados ─────────────────────────────────────────
            if (filteredProducts.length === 0) {
                // Ningún producto coincide: estado vacío común, con botones
                // para limpiar la búsqueda o quitar filtros.
                html += BusquedaUI.vacio('catalogo', 'productos');
                return { html: html, coincidencias: 0, total: r.total };
            }

            // ── Tabla ─────────────────────────────────────────────────────────
            // Las columnas secundarias se ocultan en móvil con .cat-col-sec y
            // siguen alcanzables con el scroll lateral del contenedor.
            var th = 'padding:9px 10px;text-align:left;font-size:.68rem;font-weight:700;'
                   + 'text-transform:uppercase;letter-spacing:.05em;color:var(--txt-secondary);'
                   + 'white-space:nowrap;border-bottom:1px solid var(--border-mid)';
            var thNum = th + ';text-align:right';
            var td = 'padding:9px 10px;font-size:.84rem;border-bottom:1px solid var(--border-mid)';
            var tdNum = td + ';text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap';

            html += '<div style="background:var(--surface);border:1px solid var(--border-mid);'
                 + 'border-radius:12px;overflow:hidden"><div style="overflow-x:auto;-webkit-overflow-scrolling:touch">';
            html += '<table class="cat-tabla" style="width:100%;border-collapse:collapse">';
            html += '<thead><tr>';
            html += '<th style="' + th + '">Producto</th>';
            html += '<th style="' + th + '" class="cat-col-sec">Grupo</th>';
            html += '<th style="' + th + '" class="cat-col-sec">Unidad</th>';
            html += '<th style="' + thNum + '">Stock</th>';
            html += '<th style="' + thNum + '" class="cat-col-sec">Precio</th>';
            html += '<th style="' + thNum + '" class="cat-col-sec">Mínimo</th>';
            html += '<th style="' + th + '" class="cat-col-sec">PV</th>';
            html += '<th style="' + th + '" class="cat-col-sec">Proveedor</th>';
            if (admin) html += '<th style="' + th + ';text-align:center">Acciones</th>';
            html += '</tr></thead><tbody>';

            filteredProducts.slice(0, lim).forEach(function(product) {
                // FASE 8 — misma cifra que el resto de la app (ver 47-existencia).
                var total    = (typeof existenciaMostrada === 'function') ? existenciaMostrada(product)
                             : ((typeof getTotalStock === 'function') ? getTotalStock(product) : null);
                var bajoMin  = (typeof product.stockMinimo === 'number' && product.stockMinimo > 0 &&
                                typeof total === 'number' && total < product.stockMinimo);
                var usaOz    = tieneConversion(product);

                html += '<tr data-sbx-item>';

                // Producto: el ID va debajo del nombre, en pequeño. Es lo que
                // identifica la fila al importar, así que tiene que verse.
                // v5.28 — en el teléfono, una sola línea: código 10 px gris +
                // nombre 14 px en negritas + la unidad como pastilla. Tocar la
                // fila abre la ficha con precio, mínimo, PV y proveedor.
                html += '<td style="' + td + '" class="cat-prod" onclick="abrirFichaDesdeFila(event, \'' + jsArg(product.id) + '\')">'
                     + '<div class="cat-prod__linea">'
                     + '<span class="cat-prod__cod">' + escapeHtml(product.id) + '</span>'
                     + '<span class="cat-prod__nom">' + (product.name ? resaltarBusqueda(product.name, searchTerm) : '(sin nombre)') + '</span>'
                     + (product.unit ? '<span class="cat-prod__uom">' + escapeHtml(product.unit) + '</span>' : '')
                     + (usaOz ? ' · <span style="color:var(--accent)">oz</span>' : '')
                     + _catMasDatos(product)
                     + '</div></td>';

                html += '<td style="' + td + ';color:var(--txt-secondary)" class="cat-col-sec">'
                     + escapeHtml(product.group || 'General') + '</td>';
                html += '<td style="' + td + ';color:var(--txt-secondary)" class="cat-col-sec">'
                     + escapeHtml(product.unit || '—') + '</td>';

                // Stock bajo el mínimo se marca. Es la señal que dispara una compra.
                html += '<td style="' + tdNum + (bajoMin ? ';color:var(--danger);font-weight:700' : '') + '">'
                     + _celdaNum(total) + '</td>';

                html += '<td style="' + tdNum + '" class="cat-col-sec">'
                     + (typeof precioProducto(product) === 'number'
                        ? '$' + escapeHtml(precioProducto(product).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
                        : '<span style="color:var(--txt-muted)">—</span>') + '</td>';
                html += '<td style="' + tdNum + '" class="cat-col-sec">'
                     + _celdaNum(product.stockMinimo) + '</td>';

                html += '<td style="' + td + ';font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.76rem" class="cat-col-sec">'
                     + (product.pv ? escapeHtml(product.pv) : '<span style="color:var(--txt-muted)">—</span>') + '</td>';
                html += '<td style="' + td + ';color:var(--txt-secondary);font-size:.78rem" class="cat-col-sec">'
                     + (product.proveedor ? escapeHtml(product.proveedor) : '<span style="color:var(--txt-muted)">—</span>') + '</td>';

                if (admin) {
                    html += '<td style="' + td + '"><div style="display:flex;gap:6px;justify-content:center">';
                    html += '<button type="button" data-sbx-principal onclick="editProduct(\'' + jsArg(product.id) + '\')" '
                         + 'title="Editar" aria-label="Editar ' + escapeHtml(product.name || product.id) + '" '
                         + 'style="min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;'
                         + 'border-radius:10px;border:1px solid var(--border-mid);background:var(--surface);'
                         + 'color:var(--txt-primary);cursor:pointer">'
                         + '<svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg></button>';
                    html += '<button type="button" onclick="deleteProduct(\'' + jsArg(product.id) + '\')" '
                         + 'title="Eliminar" aria-label="Eliminar ' + escapeHtml(product.name || product.id) + '" '
                         + 'style="min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;'
                         + 'border-radius:10px;border:1px solid var(--danger);background:var(--danger-dim);'
                         + 'color:var(--danger);cursor:pointer">'
                         + '<svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg></button>';
                    html += '</div></td>';
                }
                html += '</tr>';
            });

            html += '</tbody></table></div></div>';
            html += BusquedaUI.centinela('catalogo', filteredProducts.length - lim);
            return { html: html, coincidencias: r.coincidencias, total: r.total };
        }

        // v5.47 — La pestaña PEDIDOS es el Pedido sugerido (js/73): lo que hay que pedir hoy. Los pedidos ya
        // generados (los que se compartieron por WhatsApp) viven en Historia → Pedidos (renderHistorialPedidos).
        function renderPedidosTab() {
            return (typeof renderPedidoSugeridoTab === 'function') ? renderPedidoSugeridoTab() : renderInicioTab();
        }

        // Pedido abierto (tarjeta desplegada) en Historia → Pedidos. Solo en memoria.
        var _pedidoAbiertoId = null;

        /** Va a Historia → Pedidos (y, si se da un id, deja ese pedido abierto). */
        function abrirHistorialPedidos(idAbrir) {
            _historiaVista = 'pedidos';
            if (idAbrir) _pedidoAbiertoId = String(idAbrir);
            switchTab('historia');
        }

        function pedidoAlternar(id) {
            id = String(id);
            _pedidoAbiertoId = (_pedidoAbiertoId === id) ? null : id;
            if (typeof BusquedaUI !== 'undefined' && document.getElementById('sbx-res-pedidos')) BusquedaUI.refrescar('pedidos', { sinAnimacion: true });
            else renderTab();
        }

        /** Historia → Pedidos: los pedidos generados, en tarjetas compactas. */
        function renderHistorialPedidos() {
            // v5.26 (hallazgo del paquete de textos) — 'orders' se sincroniza a Firestore vía ordersChunks
            // (ver eliminarPedido más abajo): el texto dice «Sincronizado», que es lo que de verdad pasa.
            let html = '<p class="pg-ayuda" style="margin:0 0 10px;">Pedidos para compartir por WhatsApp. Sincronizado entre dispositivos.</p>';
            if (orders.length === 0) {
                return html
                     + '<div class="bi-card inicio-vacio" style="padding:40px 20px;">'
                     + '<i class="fa-solid fa-clipboard-list inicio-vacio__ico" aria-hidden="true"></i>'
                     + '<p style="font-size:.95rem;font-weight:600;color:var(--txt-secondary);margin-bottom:6px;">No hay pedidos todavía</p>'
                     + '<p style="font-size:.78rem;color:var(--txt-muted);">Ve a Pedidos, marca lo que hace falta y genera uno</p></div>';
            }
            // FASE 6 — barra unificada sobre folio, proveedor, nota y productos.
            html += BusquedaUI.barra('pedidos', {
                placeholder: 'Buscar por folio, proveedor o producto…',
                etiqueta: 'Buscar pedidos',
                sticky: true
            });
            // v5.71 — «Eliminar todos los pedidos» se movió al ⋮ del encabezado de Historial (historialPedidosMenuHtml, js/73).
            html += BusquedaUI.region('pedidos', _renderPedidosResultados().html);
            return html;
        }

        // v5.71 — cantidad sin ceros de relleno: 5 → «5», 2.5 → «2.5», 1234 → «1,234».
        function _pedFmtCant(n) {
            var v = Number(n); if (!isFinite(v)) v = 0;
            return v.toLocaleString('en-US', { maximumFractionDigits: 3 });
        }

        // FASE 6 — región de resultados de Pedidos.
        function _renderPedidosResultados() {
            const r = _buscarPedidos();
            const filteredOrders = r.items;
            const lim = BusquedaUI.limite('pedidos');
            let html = '';
            if (filteredOrders.length === 0) {
                return { html: BusquedaUI.vacio('pedidos', 'pedidos'), coincidencias: 0, total: r.total };
            }
            html += BusquedaUI.resumen('pedidos', r.coincidencias, r.total, 'pedido', 'pedidos');
            html += '<div class="ped-lista">';
            // v5.47 — tarjeta COMPACTA: folio, proveedor, fecha, nº de productos y total en una sola vista;
            // al tocarla se despliega el pedido completo (productos, nota y acciones).
            filteredOrders.slice(0, lim).forEach((order) => {
                const idTxt = String(order.id);
                const abierto = _pedidoAbiertoId === idTxt;
                const prods = order.products || [];
                const detId = 'ped-det-' + idTxt.replace(/[^A-Za-z0-9_-]/g, '-');
                // v5.71 — una sola fecha (con hora) en la tarjeta; el detalle ya no la repite.
                const fechaCorta = String(order.date || '').replace(/,\s*/, ' ').replace(/(\d{1,2}:\d{2}):\d{2}/, '$1');
                // order.total es la SUMA DE CANTIDADES del pedido (js/85, confirmOrder), no un importe: se
                // muestra como cantidad, sin signo de pesos.
                const cantTotal = _pedFmtCant(order.total);
                html += '<article class="ped-c' + (abierto ? ' ped-c--abierto' : '') + '" data-sbx-item>'
                      + '<button type="button" class="ped-c__cab" data-sbx-principal data-ped-accion="abrir" data-ped-id="' + escapeHtml(idTxt) + '"'
                      + ' aria-expanded="' + (abierto ? 'true' : 'false') + '" aria-controls="' + detId + '">'
                      + '<span class="ped-c__txt"><span class="ped-c__id num">' + resaltarBusqueda(idTxt, _pedidosSearchTerm) + '</span>'
                      + '<span class="ped-c__prov">' + resaltarBusqueda(order.supplier, _pedidosSearchTerm) + '</span>'
                      + '<span class="ped-c__meta">' + escapeHtml(fechaCorta) + ' · ' + prods.length + ' producto' + (prods.length === 1 ? '' : 's') + '</span></span>'
                      + '<span class="ped-c__tot"><b class="num">' + cantTotal + '</b><small>cant. total</small></span>'
                      + '<i class="fa-solid fa-chevron-down ped-c__flecha" aria-hidden="true"></i></button>';
                if (abierto) {
                    html += '<div class="ped-c__det" id="' + detId + '">'
                          + (order.deliveryDate ? '<p class="ped-c__fecha">Entrega: ' + escapeHtml(order.deliveryDate) + '</p>' : '')
                          + '<table class="ped-tabla"><thead><tr>'
                          + '<th>Producto</th><th class="ped-tabla__c">Unidad</th><th class="ped-tabla__n">Cant.</th></tr></thead><tbody>';
                    prods.forEach(p => {
                        html += '<tr><td>' + escapeHtml(p.name) + '</td>'
                              + '<td class="ped-tabla__c">' + escapeHtml(p.unit) + '</td>'
                              + '<td class="ped-tabla__n num">' + p.quantity + '</td></tr>';
                    });
                    html += '</tbody></table>'
                          + '<div class="ped-card__pie">Cantidad total: <b class="num">' + cantTotal + '</b></div>';
                    if (order.note) html += '<div class="ped-card__nota"><b>Nota:</b> ' + escapeHtml(order.note) + '</div>';
                    html += '<div class="ped-c__acc">'
                          + '<button type="button" class="bt bt--primario" onclick="shareOrderWhatsApp(\'' + jsArg(idTxt) + '\')" aria-label="Compartir pedido ' + escapeHtml(idTxt) + ' por WhatsApp">'
                          + '<i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Compartir por WhatsApp</button>'
                          + '<button type="button" onclick="deleteOrder(\'' + jsArg(idTxt) + '\')" class="ui-icono-btn ui-icono-btn--peligro" aria-label="Eliminar pedido ' + escapeHtml(idTxt) + '" title="Eliminar pedido">'
                          + '<i class="fa-solid fa-trash" aria-hidden="true"></i></button>'
                          + '</div></div>';
                }
                html += '</article>';
            });
            html += '</div>';
            html += BusquedaUI.centinela('pedidos', filteredOrders.length - lim);
            return { html: html, coincidencias: r.coincidencias, total: r.total };
        }

        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var el = e.target && e.target.closest ? e.target.closest('[data-ped-accion="abrir"]') : null;
                if (el) pedidoAlternar(el.getAttribute('data-ped-id'));
            });
        }

        // Bug #11 fix: modal de confirmación propio — reemplaza confirm() nativo que
        // puede bloquearse silenciosamente en Safari PWA y algunos navegadores en fullscreen.
        // v5.83 — showConfirm rediseñado. MISMA firma y mismos ids (#_confirmOverlay, #_cfmCancel, #_cfmOk); tercer
        // parámetro opcional: { tipo: 'peligro' | 'normal', textoOk, soloInformar }.
        //  · El botón rojo es solo para lo destructivo (se deduce del texto si no se indica el tipo).
        //  · alertdialog accesible: título + cuerpo, foco atrapado y devuelto, Escape o tocar fuera = cancelar.
        //  · Sin estilos en línea: clases cf-* (densidad.css) con los tokens del tema.
        var _CF_PELIGRO = /eliminar|borrar|vaciar|descartar|reemplaz|definitiv|se pierde|no se puede deshacer|quitar/i;
        function showConfirm(message, onConfirm, opciones) {
            // ═══ FIX #5: Prevenir modales de confirmación duplicados ═══
            var existing = document.getElementById('_confirmOverlay');
            if (existing) existing.remove();
            const op = opciones || {};
            const msg = String(message == null ? '' : message);
            const peligro = op.tipo ? (op.tipo === 'peligro') : _CF_PELIGRO.test(msg);
            // Título = primer párrafo si hay más texto; un mensaje corto de una sola frase es el propio título.
            const partes = msg.split(/\n\s*\n/);
            let titulo = '', cuerpo = msg;
            if (partes.length > 1) { titulo = partes[0]; cuerpo = partes.slice(1).join('\n\n'); }
            else if (msg.length <= 90 && msg.indexOf('\n') === -1) { titulo = msg; cuerpo = ''; }
            titulo = titulo.replace(/^[\s\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\uFE0F\u200D]+/u, '');
            const esc = function(t) { return String(t).replace(/</g, '&lt;'); };
            const overlay = document.createElement('div');
            overlay.id = '_confirmOverlay';
            overlay.className = 'cf-overlay';
            overlay.innerHTML =
                '<div class="cf-caja" role="alertdialog" aria-modal="true"' + (titulo ? ' aria-labelledby="_cfmTit"' : '') + (cuerpo ? ' aria-describedby="_cfmTxt"' : '') + '>' +
                (titulo ? '<h2 class="cf-tit" id="_cfmTit">' + esc(titulo) + '</h2>' : '') +
                (cuerpo ? '<p class="cf-txt" id="_cfmTxt">' + esc(cuerpo) + '</p>' : '') +
                '<div class="cf-acc">' +
                (op.soloInformar ? '' : '<button type="button" id="_cfmCancel" class="cf-btn cf-btn--cancel">' + esc(op.textoCancelar || 'Cancelar') + '</button>') +
                '<button type="button" id="_cfmOk" class="cf-btn ' + (peligro ? 'bt--peligro' : 'cf-btn--ok') + '">' + esc(op.textoOk || (op.soloInformar ? 'Entendido' : 'Confirmar')) + '</button>' +
                '</div></div>';
            const abridor = document.activeElement;
            document.body.appendChild(overlay);
            // FIX-3: el manejador de teclado se limpia en close() para TODOS los caminos (ESC, Cancelar, OK, fondo)
            const teclado = function(e) {
                if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
                if (e.key !== 'Tab') return;
                const f = [].slice.call(overlay.querySelectorAll('button')).filter(function(b) { return !b.disabled; });
                if (!f.length) return;
                const primero = f[0], ultimo = f[f.length - 1];
                if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
                else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
                else if (!overlay.contains(document.activeElement)) { e.preventDefault(); primero.focus(); }
            };
            const close = () => {
                document.removeEventListener('keydown', teclado, true);
                if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
                if (abridor && abridor.focus && document.body.contains(abridor)) { try { abridor.focus(); } catch (_) {} }
            };
            const cancelar = overlay.querySelector('#_cfmCancel');
            if (cancelar) cancelar.onclick = close;
            overlay.querySelector('#_cfmOk').onclick = function() { close(); if (!op.soloInformar && typeof onConfirm === 'function') onConfirm(); };
            overlay.addEventListener('click', function(e) { if (e.target === overlay) close(); });   // tocar fuera = cancelar
            document.addEventListener('keydown', teclado, true);
            // Foco inicial: lo más seguro (Cancelar); en un aviso informativo, el único botón.
            setTimeout(() => { const btn = overlay.querySelector(cancelar ? '#_cfmCancel' : '#_cfmOk'); if (btn) btn.focus(); }, 30);
        }

        function resetAllInventario() {
            showConfirm('⚠️ ¿Estás seguro de que quieres borrar TODAS las cantidades de Almacén, Barra 1 y Barra 2?\n\nEsta acción no se puede deshacer.', function() {
                products.forEach(p => {
                    if (!p.stockByArea) p.stockByArea = { almacen: 0, barra1: 0, barra2: 0 };
                    p.stockByArea.almacen = 0;
                    p.stockByArea.barra1 = 0;
                    p.stockByArea.barra2 = 0;
                });
                inventarioConteo = {};
                saveToLocalStorage();
                showNotification('Todas las cantidades han sido borradas');
                renderTab();
            });
        }

        function disableAreaButtons(disable) {
            const areaBtns = document.querySelectorAll('.area-btn');
            areaBtns.forEach(btn => {
                if (disable) btn.classList.add('disabled');
                else btn.classList.remove('disabled');
            });
        }

        function openInventarioModal(productId, opciones) {
            const product = products.find(p => p.id === productId);
            if (!product) return;
            inventarioModalProductId = productId;
            // RECONTEO — el modal es el mismo; solo cambia de dónde sale el
            // valor inicial y a dónde va al guardar (ver saveInventarioModal).
            const _rc = (opciones && opciones.reconteo) ? opciones.reconteo : null;
            _reconteoEdicion = _rc ? { prodId: productId, area: _rc.area } : null;
            // v5.27 — Físico vs Sistema: mismo modal, corrección DIRECTA de un
            // almacén (ver fvsAplicarCorreccion en js/85).
            const _fv = (!_rc && opciones && opciones.fvs) ? opciones.fvs : null;
            // v5.46 — usuario: true = reconteo desde la lista de muestreo (su propio conteo).
            _fvsEdicion = _fv ? { prodId: productId, area: _fv.area, usuario: !!_fv.usuario } : null;

            // ── Seleccionar fuente de datos (auditoría o conteo regular) ──
            let areaKey, areaLabel, conteoSource;
            if (_rc) {
                areaKey      = _rc.area;
                areaLabel    = ((typeof areasAuditoria !== 'undefined' && areasAuditoria[areaKey]) || areas[areaKey] || areaKey) + ' · Reconteo';
                conteoSource = { enteras: (_rc.valor && _rc.valor.enteras) || 0,
                                 abiertas: (_rc.valor && Array.isArray(_rc.valor.abiertas)) ? _rc.valor.abiertas.slice() : [] };
            } else if (_fv) {
                areaKey      = _fv.area;
                areaLabel    = ((typeof areasAuditoria !== 'undefined' && areasAuditoria[areaKey]) || areas[areaKey] || areaKey) + (_fv.usuario ? ' · Reconteo' : ' · Corrección');
                conteoSource = { enteras: (_fv.valor && _fv.valor.enteras) || 0,
                                 abiertas: (_fv.valor && Array.isArray(_fv.valor.abiertas)) ? _fv.valor.abiertas.slice() : [] };
            } else if (isAuditoriaMode && auditoriaAreaActiva) {
                areaKey   = auditoriaAreaActiva;
                areaLabel = areasAuditoria[areaKey] || areaKey;
                if (!myAuditoriaConteo[productId]) myAuditoriaConteo[productId] = {};

                const yaConteoPropioAdmin = myAuditoriaConteo[productId][areaKey];

                if (isAdmin() && !yaConteoPropioAdmin) {
                    // ─────────────────────────────────────────────────────────
                    // FIX ADMIN-MERGE: El admin NO tiene conteo propio aún para
                    // este producto/área. Pre-cargar el conteo AGREGADO (ya suma
                    // lo que contaron todos los usuarios) para que el admin:
                    //   1. Vea lo que el usuario ya contó (no empiece desde 0)
                    //   2. Solo agregue lo que faltó (e.g. la botella abierta)
                    //   3. Al guardar, su conteo incluya TODO → no se pierde nada
                    //
                    // Si el admin ya contó antes (yaConteoPropioAdmin es truthy),
                    // se usa su propio conteo para que pueda seguir editando sin
                    // regresar al estado del usuario.
                    // ─────────────────────────────────────────────────────────
                    const agregado = auditoriaConteo[productId] && auditoriaConteo[productId][areaKey];
                    conteoSource = agregado
                        ? { enteras: agregado.enteras || 0, abiertas: (agregado.abiertas || []).slice() }
                        : { enteras: 0, abiertas: [] };
                } else {
                    // Usuario regular o admin que ya contó → usar su propio conteo
                    conteoSource = yaConteoPropioAdmin || { enteras: 0, abiertas: [] };
                }
            } else {
                areaKey = selectedArea;
                areaLabel = areas[areaKey] || areaKey;
                if (!inventarioConteo[productId]) inventarioConteo[productId] = {};
                conteoSource = inventarioConteo[productId][areaKey] || { enteras: 0, abiertas: [] };
            }

            document.getElementById('inventarioModalTitle').textContent = product.name;
            // v5.23 — el mismo monograma que la tarjeta de la lista.
            const _monoEl = document.getElementById('inventarioModalMono');
            if (_monoEl) _monoEl.innerHTML = (typeof UI !== 'undefined' && UI.mono) ? UI.mono(product.name, product.group) : '';
            _guardarYSiguiente = false;
            document.getElementById('inventarioModalSubtitle').textContent = (product.group || 'General') + ' · ' + (product.unit || '') + ' — ' + areaLabel;

            // Mostrar hint de unidad en botellas abiertas
            const hintEl = document.getElementById('inv_abiertasUnidadHint');
            if (hintEl) {
                hintEl.textContent = tieneConversion(product) ? '— ingresa el peso en oz' : '';
            }

            // ── R1 (regla 14): elegir el modo de captura ──────────────────────
            // El modo lo decide el producto, no el usuario. Mostrar los dos bloques
            // a la vez permitiría capturar la misma cantidad por dos caminos.
            const usaBotella   = tieneConversion(product);
            const bloqueBot    = document.getElementById('inv_bloqueBotella');
            const bloqueCant   = document.getElementById('inv_bloqueCantidad');
            if (bloqueBot)  bloqueBot.style.display  = usaBotella ? '' : 'none';
            if (bloqueCant) bloqueCant.style.display = usaBotella ? 'none' : '';

            if (usaBotella) {
                document.getElementById('inv_enteras').value = conteoSource.enteras || 0;
                const container = document.getElementById('inv_abiertasContainer');
                container.innerHTML = '';
                const abiertas = (conteoSource.abiertas && conteoSource.abiertas.length > 0) ? conteoSource.abiertas : [0];
                abiertas.forEach((val, idx) => renderAbiertaInput(val, idx, true));
            } else {
                // Modo cantidad: un solo número. Si el producto venía con abiertas
                // (porque el administrador acaba de desmarcar la casilla), se muestra
                // el total ya convertido en vez de perder la fracción.
                let total = conteoSource.enteras || 0;
                (conteoSource.abiertas || []).forEach(function(v) { total += (v || 0); });
                const inputCant = document.getElementById('inv_cantidadTotal');
                if (inputCant) inputCant.value = Math.round(total * 1000) / 1000;
                const unidadEl = document.getElementById('inv_cantidadUnidad');
                if (unidadEl) unidadEl.textContent = product.unit ? '(' + product.unit + ')' : '';
            }

            // R1 (regla 16): ya no hay selector de motivo. El historial lo registra
            // solo; al bartender no se le pide que justifique un conteo.

            isInventarioModalOpen = true;
            disableAreaButtons(true);
            const modal = document.getElementById('inventarioModal');
            inventarioModalTotalVivo();
            modal.classList.remove('hidden');
            document.body.classList.add('modal-open');
            _invPiePintar(); _invEnterHints(); _invAjustarTeclado();   // v5.62 (A1)
            setTimeout(() => {
                // ETAPA 0/4 (auditoría UX) — "modal.querySelector('input, button')"
                // encontraba SIEMPRE el primer <input> del DOM (inv_enteras),
                // aunque esté dentro de #inv_bloqueBotella con display:none
                // cuando el producto es modo CANTIDAD (usaBotella=false).
                // .focus() sobre un elemento oculto no hace nada: en modo
                // cantidad el campo visible (inv_cantidadTotal) se quedaba
                // sin foco y sin el autoselect de abajo. usaBotella ya se
                // calculó arriba en esta misma función — se usa para apuntar
                // directo al campo que SÍ está visible.
                const firstInput = usaBotella
                    ? document.getElementById('inv_enteras')
                    : document.getElementById('inv_cantidadTotal');
                if (firstInput) firstInput.focus();
            }, 50);
            modal._trapHandler = function(e) {
                if (e.key !== 'Tab') return;
                const focusable = Array.from(modal.querySelectorAll('input, select, textarea, button'));
                const first = focusable[0], last = focusable[focusable.length - 1];
                if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus(); } }
                else { if (document.activeElement === last) { e.preventDefault(); first.focus(); } }
            };
            modal.addEventListener('keydown', modal._trapHandler);

            // ETAPA 0/4 (auditoría UX) — los campos de cantidad siempre abren
            // en "0": sin esto, cada toque empezaba borrando el cero a mano
            // antes de poder escribir. Delegado en el modal (no en cada
            // input) para cubrir también las "abiertas" que se agregan
            // dinámicamente con addAbiertaInModal(). Solo selecciona texto:
            // no toca el valor, el saneo (_sanearEntradaEntero/Decimal) ni
            // nada de lo que guarda saveInventarioModal().
            modal._selectOnFocusHandler = function(e) {
                if (e.target && e.target.classList && e.target.classList.contains('inv-modal__num')) {
                    e.target.select();
                }
            };
            modal.addEventListener('focusin', modal._selectOnFocusHandler);
        }

        function renderAbiertaInput(val, idx, usaOz) {
            const container = document.getElementById('inv_abiertasContainer');
            const div = document.createElement('div');
            // REDISEÑO R4 — la fila de una botella abierta. Mismos id, mismo
            // oninput, mismo onclick de quitar: solo cambia el aspecto. El campo
            // pasa a mono tabular (es un peso que se escribe y se relee) y el
            // borde naranja de la paleta anterior pasa a token.
            div.className = 'inv-abierta';
            div.id = 'abierta_row_' + idx;
            const unidadLabel = usaOz ? ' (oz)' : '';
            const placeholder = usaOz ? 'ej: 33.45' : '0.0';
            div.innerHTML = '<span class="inv-abierta__etq">Abierta ' + (idx + 1) + unidadLabel + '</span>' +
                '<input type="text" id="inv_abierta_' + idx + '" inputmode="decimal" min="0" step="0.01" value="' + val + '" ' +
                'oninput="_sanearEntradaDecimal(this)" ' +
                'class="inv-modal__num inv-abierta__num" ' +
                'placeholder="' + placeholder + '">' +
                (idx > 0
                    ? '<button type="button" onclick="removeAbiertaInModal(' + idx + ')" class="inv-abierta__quitar" aria-label="Quitar abierta ' + (idx + 1) + '" title="Quitar esta botella abierta"><svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg></button>'
                    : '<span class="inv-abierta__hueco" aria-hidden="true"></span>');
            container.appendChild(div);
        }

        function addAbiertaInModal() {
            const container = document.getElementById('inv_abiertasContainer');
            if (container.children.length >= 10) {
                showNotification('Máximo 10 botellas abiertas permitidas');
                return;
            }
            const idx = container.children.length;
            const product = products.find(p => p.id === inventarioModalProductId);
            renderAbiertaInput(0, idx, tieneConversion(product));
            inventarioModalTotalVivo();
            _invEnterHints(); _invPieAlto();   // v5.62 (A1)
        }

        function removeAbiertaInModal(idx) {
            const container = document.getElementById('inv_abiertasContainer');
            const vals = [];
            for (let i = 0; i < container.children.length; i++) {
                const input = document.getElementById('inv_abierta_' + i);
                if (input && i !== idx) vals.push(parseFloat(input.value) || 0);
            }
            container.innerHTML = '';
            const product = products.find(p => p.id === inventarioModalProductId);
            vals.forEach((v, i) => renderAbiertaInput(v, i, tieneConversion(product)));
            inventarioModalTotalVivo();
            _invEnterHints(); _invPieAlto();   // v5.62 (A1)
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.23 (diseño Conteo) — hoja de captura: paso ± de enteras, total del
        //  área en vivo y "Guardar y siguiente".
        //  Es presentación: el total en vivo LEE los campos y usa la misma
        //  convertirOzAPuntos que la lista; no escribe nada. Guardar sigue siendo
        //  saveInventarioModal() con todas sus validaciones.
        // ══════════════════════════════════════════════════════════════════════
        var _guardarYSiguiente = false;

        /** Suma ±1 a las botellas enteras (nunca por debajo de 0 ni por encima del tope de 9999). */
        function inventarioModalPaso(delta) {
            const el = document.getElementById('inv_enteras');
            if (!el) return;
            const actual = parseInt(el.value, 10);
            const base = isNaN(actual) ? 0 : actual;
            el.value = Math.max(0, Math.min(9999, base + delta));
            inventarioModalTotalVivo();
        }

        /** Repinta la tarjeta "Total del área" con lo que hay escrito ahora mismo. */
        function inventarioModalTotalVivo() {
            const valorEl = document.getElementById('inv_totalValor');
            if (!valorEl) return;
            const detEl = document.getElementById('inv_totalDetalle');
            const uniEl = document.getElementById('inv_totalUnidad');
            const product = products.find(p => p.id === inventarioModalProductId);
            if (!product) return;
            try {
                if (tieneConversion(product)) {
                    const e = parseInt(document.getElementById('inv_enteras').value, 10) || 0;
                    const cont = document.getElementById('inv_abiertasContainer');
                    let fraccion = 0, nAb = 0;
                    for (let i = 0; cont && i < cont.children.length; i++) {
                        const inp = document.getElementById('inv_abierta_' + i);
                        const oz = inp ? parseFloat(String(inp.value).trim().replace(/,/g, '.')) : NaN;
                        if (!isNaN(oz) && oz > 0) { fraccion += convertirOzAPuntos(oz, product.capacidadMl, product.pesoBotellaLlenaOz); nAb++; }
                    }
                    valorEl.textContent = (e + fraccion).toFixed(2);
                    if (detEl) detEl.textContent = e + (e === 1 ? ' entera' : ' enteras') + ' + ' + fraccion.toFixed(2) + (nAb > 1 ? ' de las abiertas' : ' de la abierta');
                    if (uniEl) uniEl.textContent = 'botellas';
                } else {
                    const c = parseFloat(String((document.getElementById('inv_cantidadTotal') || {}).value || '').trim().replace(/,/g, '.'));
                    valorEl.textContent = String(isNaN(c) ? 0 : Math.round(c * 1000) / 1000);
                    if (detEl) detEl.textContent = 'Cantidad total contada';
                    if (uniEl) uniEl.textContent = product.unit || '';
                }
            } catch (_) { /* el total en vivo nunca interrumpe la captura */ }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.62 (A1) — pie de captura fijo: «Siguiente: …», texto del botón según haya siguiente, el teclado
        //  en pantalla y Enter para pasar de campo. SOLO presentación y foco: no cambia qué se guarda, ni el orden,
        //  ni _siguienteProductoConteo, ni las validaciones de saveInventarioModal.
        // ══════════════════════════════════════════════════════════════════════
        function _invPiePintar() {
            const sigEl = document.getElementById('inv_siguiente');
            const txtEl = document.getElementById('inv_guardarTxt');
            const sigId = inventarioModalProductId ? _siguienteProductoConteo(inventarioModalProductId) : null;
            const prod = sigId ? products.find(p => p.id === sigId) : null;
            const enConteo = !_reconteoEdicion && !_fvsEdicion && isAuditoriaMode && !!auditoriaAreaActiva;
            if (sigEl) {
                if (prod) sigEl.innerHTML = 'Siguiente: <b>' + escapeHtml(prod.name) + '</b>';
                else sigEl.textContent = enConteo ? 'Es el último de la lista: al guardar se cierra.' : '';
            }
            // Sin siguiente (último de la lista, reconteo o corrección) el botón solo guarda: decir «y siguiente» engañaba.
            if (txtEl) txtEl.textContent = prod ? 'Guardar y siguiente' : 'Guardar';
            _invPieAlto();
        }
        /** Alto del pie → scroll-margin de los campos: al enfocar uno, queda por encima del pie y no detrás. */
        function _invPieAlto() {
            const caja = document.querySelector('#inventarioModal .inv-modal'), pie = document.getElementById('inv_pie');
            if (caja && pie) caja.style.setProperty('--inv-pie-alto', (pie.offsetHeight + 12) + 'px');
        }
        /** enterkeyhint: «siguiente» en todos los campos visibles salvo el último («listo»). */
        function _invEnterHints() {
            const visibles = Array.from(document.querySelectorAll('#inventarioModal input.inv-modal__num'))
                .filter(x => { const b = x.closest('#inv_bloqueBotella, #inv_bloqueCantidad'); return !b || b.style.display !== 'none'; });
            visibles.forEach((x, i) => x.setAttribute('enterkeyhint', i + 1 < visibles.length ? 'next' : 'done'));
        }
        // Teclado en pantalla: en Android/iOS el teclado encoge el viewport VISUAL, no el del diseño, así que la hoja
        // centrada en 100dvh quedaba detrás del teclado. Con el teclado abierto, la hoja se ajusta al área visible.
        var _invOriginal = null;
        function _invAjustarTeclado(vvPrueba) {
            const modal = document.getElementById('inventarioModal');
            const caja = modal && modal.querySelector('.inv-modal');
            if (!modal || !caja) return false;
            if (_invOriginal === null) _invOriginal = { mh: caja.style.maxHeight || '', pad: modal.style.padding || '' };
            const vv = vvPrueba || window.visualViewport;
            const abierto = !modal.classList.contains('hidden');
            const teclado = !!(abierto && vv && (window.innerHeight - vv.height) > 120);
            modal.classList.toggle('inv-modal--teclado', teclado);
            if (teclado) {
                modal.style.top = Math.max(0, vv.offsetTop || 0) + 'px';
                modal.style.bottom = 'auto';
                modal.style.height = vv.height + 'px';
                modal.style.padding = '8px';
                caja.style.maxHeight = Math.max(200, vv.height - 16) + 'px';
            } else {
                modal.style.top = ''; modal.style.bottom = ''; modal.style.height = '';
                modal.style.padding = _invOriginal.pad;
                caja.style.maxHeight = _invOriginal.mh;
            }
            if (abierto) _invPieAlto();
            const a = document.activeElement;
            if (teclado && a && caja.contains(a) && a.tagName === 'INPUT' && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
            return teclado;
        }
        (function() {
            let pendiente = false;
            const programar = function() { if (pendiente) return; pendiente = true; requestAnimationFrame(function() { pendiente = false; _invAjustarTeclado(); }); };
            if (window.visualViewport) { window.visualViewport.addEventListener('resize', programar); window.visualViewport.addEventListener('scroll', programar); }
            // Al enfocar un campo (después de que el teclado termina de abrir) se asegura que quede a la vista.
            document.addEventListener('focusin', function(e) {
                const t = e.target;
                if (!t || t.tagName !== 'INPUT' || !t.closest || !t.closest('#inventarioModal')) return;
                setTimeout(function() { if (document.activeElement === t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest' }); }, 320);
            });
            // Enter pasa al siguiente campo; en el último cierra el teclado. NUNCA guarda: guardar sigue siendo un toque
            // deliberado (con varias botellas abiertas, un Enter de más guardaría un conteo incompleto).
            document.addEventListener('keydown', function(e) {
                const t = e.target;
                if (e.key !== 'Enter' || !t || t.tagName !== 'INPUT' || !t.closest || !t.closest('#inventarioModal')) return;
                const campos = Array.from(document.querySelectorAll('#inventarioModal input.inv-modal__num')).filter(x => x.offsetParent !== null);
                const i = campos.indexOf(t);
                if (i === -1) return;
                e.preventDefault();
                if (i + 1 < campos.length) campos[i + 1].focus(); else t.blur();
            });
        })();

        /** Siguiente producto de la lista que se está contando (respeta búsqueda y filtros). */
        function _siguienteProductoConteo(idActual) {
            if (!idActual || _reconteoEdicion || !isAuditoriaMode || !auditoriaAreaActiva || _fvsEdicion) return null;
            try {
                const conteoRef = puedeVerConteosAjenos() ? auditoriaConteo : myAuditoriaConteo;
                const items = _buscarConteo(auditoriaAreaActiva, conteoRef).items;
                const i = items.findIndex(p => p.id === idActual);
                return (i >= 0 && i + 1 < items.length) ? items[i + 1].id : null;
            } catch (_) { return null; }
        }

        /** "Guardar y siguiente": guarda (con TODAS las validaciones de siempre) y abre el siguiente producto. */
        function inventarioGuardarYSiguiente() {
            _guardarYSiguiente = true;
            saveInventarioModal();
        }

        // El total se recalcula con cada tecla en cualquiera de los campos del modal.
        document.addEventListener('input', function(e) {
            if (e.target && e.target.closest && e.target.closest('#inventarioModal')) inventarioModalTotalVivo();
        });

        // v5.27 — { prodId, area } mientras el modal corrige desde Físico vs Sistema.
        var _fvsEdicion = null;

        saveInventarioModal._auditSyncTimer = null; // timer de debounce para sync parcial de auditoría

        function closeInventarioModal() {
            const modal = document.getElementById('inventarioModal');
            if (modal._trapHandler) { modal.removeEventListener('keydown', modal._trapHandler); modal._trapHandler = null; }
            if (modal._selectOnFocusHandler) { modal.removeEventListener('focusin', modal._selectOnFocusHandler); modal._selectOnFocusHandler = null; }
            modal.classList.add('hidden');
            document.body.classList.remove('modal-open');
            inventarioModalProductId = null;
            isInventarioModalOpen = false;
            _reconteoEdicion = null;
            _guardarYSiguiente = false;
            _fvsEdicion = null;
            disableAreaButtons(false);
            _invAjustarTeclado();   // v5.62 (A1): devuelve la hoja a su sitio si se cerró con el teclado abierto
        }

        function saveInventarioModal() {
            if (!inventarioModalProductId) return;
            // v5.23 — "Guardar y siguiente": el siguiente se fija ANTES de guardar,
            // para que un filtro como "Sin contar" no lo mueva al marcar este.
            const _sigId = _guardarYSiguiente ? _siguienteProductoConteo(inventarioModalProductId) : null;

            // ── CICLO CERRADO: bloquear cualquier modificación ───────────────
            // El administrador cierra el ciclo cuando el inventario está listo;
            // después de eso nadie puede modificar conteos hasta que se reabra.
            // D6 — el mensaje decía "el inventario está CERRADO", lo que hacía
            // pensar en el Inventario Físico de Firestore. No es eso: es el
            // candado LOCAL de captura de este dispositivo, un mecanismo de una
            // etapa anterior del producto que vive en localStorage. Confundir
            // los dos llevaba a buscar la solución donde no estaba.
            if (isCicloBloqueado()) {
                showNotification('🔒 La captura está bloqueada en ESTE dispositivo '
                    + '(candado local). Un administrador puede desbloquearla desde '
                    + 'Administración → Candado local de captura.');
                closeInventarioModal();
                return;
            }

            // R1 (regla 16): el motivo del cambio ya no se le pide al usuario.
            // El historial de auditoría lo sigue registrando con una etiqueta
            // automática, para no perder la trazabilidad que ya existía.
            const motivoFinal = 'Conteo';

            // ── R1 (regla 14): el producto decide cómo se leyó el conteo ──────
            const _prodModal = products.find(p => p.id === inventarioModalProductId);
            const usaBotella = tieneConversion(_prodModal);

            let enteras;
            const abiertas = [];

            if (!usaBotella) {
                // ── MODO CANTIDAD (regla 13): un solo número, con decimales ───
                const inputCant = document.getElementById('inv_cantidadTotal');
                const rawCant   = inputCant ? inputCant.value.trim().replace(/,/g, '.') : '';
                // Rechazar notación científica, que parseFloat acepta (1e5 = 100000)
                if (/e/i.test(rawCant)) {
                    showNotification('⚠️ Cantidad no válida. Escribe el número completo, por ejemplo 1.245');
                    if (inputCant) inputCant.focus();
                    return;
                }
                const cant = parseFloat(rawCant);
                if (isNaN(cant) || cant < 0) {
                    showNotification('⚠️ La cantidad debe ser un número mayor o igual a 0');
                    if (inputCant) inputCant.focus();
                    return;
                }
                if (cant > 9999) {
                    showNotification('⚠️ Cantidad muy alta (' + cant + '). Verifica el valor antes de guardar.');
                    if (inputCant) inputCant.focus();
                    return;
                }
                // 3 decimales: es lo que pide la operación (golos 0.490 KG) y evita
                // que un 0.1 + 0.2 de punto flotante se guarde como 0.30000000000000004.
                enteras = Math.round(cant * 1000) / 1000;
            } else {
                // ── MODO BOTELLA: enteras (entero) + abiertas en oz ───────────
                const enterasRaw = parseFloat(document.getElementById('inv_enteras').value);
                if (isNaN(enterasRaw) || enterasRaw < 0) {
                    showNotification('⚠️ Las botellas enteras deben ser un número mayor o igual a 0');
                    document.getElementById('inv_enteras').focus();
                    return;
                }
                // Las enteras son botellas cerradas: no existe media botella cerrada.
                // La fracción va en "Abiertas", que es lo que la báscula mide.
                if (!Number.isInteger(enterasRaw)) {
                    showNotification('⚠️ Las botellas enteras deben ser número entero. Usa la sección "Abiertas" para fracciones.');
                    document.getElementById('inv_enteras').focus();
                    return;
                }
                // FIX-UPPER-BOUND: límite razonable para atrapar errores de tipeo (99 → 9999)
                if (enterasRaw > 9999) {
                    showNotification('⚠️ Cantidad muy alta (' + enterasRaw + '). Verifica el valor antes de guardar.');
                    document.getElementById('inv_enteras').focus();
                    return;
                }
                enteras = Math.max(0, enterasRaw);

                const container = document.getElementById('inv_abiertasContainer');
                let invalidAbierta = false;
                for (let i = 0; i < container.children.length; i++) {
                    const input = document.getElementById('inv_abierta_' + i);
                    if (input) {
                        const raw = input.value.trim().replace(/,/g, '.');
                        // FIX-SCIENTIFIC: rechazar notación científica (ej. 1e5 = 100000)
                        if (/e/i.test(raw)) { invalidAbierta = true; break; }
                        const v = parseFloat(raw);
                        if (isNaN(v) || v < 0 || v > 9999) { invalidAbierta = true; break; }
                        abiertas.push(v);
                    }
                }
                if (invalidAbierta) {
                    showNotification('⚠️ Los valores de botellas abiertas deben ser números positivos (máx. 9999)');
                    return;
                }
            }

            // ── RECONTEO — la corrección se ANOTA en el borrador del reconteo;
            // no toca el conteo hasta "Finalizar reconteo". Los valores ya
            // pasaron exactamente la misma validación que un conteo normal.
            if (_reconteoEdicion) {
                const _ctxRc = _reconteoEdicion;
                closeInventarioModal();
                _rcAplicarEdicion(_ctxRc.prodId, _ctxRc.area, enteras, abiertas);
                return;
            }

            // ── v5.27 — FÍSICO VS SISTEMA: corrección directa de un almacén,
            // con los valores ya validados exactamente igual que un conteo.
            if (_fvsEdicion) {
                const _ctxFv = _fvsEdicion;
                closeInventarioModal();
                if (_ctxFv.usuario) muestreoAplicarConteoUsuario(_ctxFv.prodId, _ctxFv.area, enteras, abiertas);
                else fvsAplicarCorreccion(_ctxFv.prodId, _ctxFv.area, enteras, abiertas);
                return;
            }

            // ── CORRECCIÓN 8: Detección de cambios anómalos ─────────────────
            // Se avisa cuando el nuevo valor difiere > 50% del anterior
            // (protege de errores de tipeo: 10 → 100, 15 → 5, etc.)
            (function checkAnomaly() {
                const targetArea  = (isAuditoriaMode && auditoriaAreaActiva) ? auditoriaAreaActiva : selectedArea;
                const fuente      = isAuditoriaMode ? myAuditoriaConteo : inventarioConteo;
                const prevData    = fuente[inventarioModalProductId] && fuente[inventarioModalProductId][targetArea];
                const prevEnteras = prevData ? (prevData.enteras || 0) : 0;

                if (prevEnteras > 0 && enteras > 0) {
                    const cambio = Math.abs(enteras - prevEnteras) / prevEnteras;
                    if (enteras >= prevEnteras * 10) {
                        // Cambio muy grande (≥ 10×): bloquear y exigir confirmación
                        console.warn('[Anomalía] Cambio ≥10×:', prevEnteras, '→', enteras);
                        // Ya cubierto por el límite de 9999, pero registrar igualmente
                    } else if (cambio > 0.5 && Math.abs(enteras - prevEnteras) >= 3) {
                        // Cambio > 50% y diferencia absoluta ≥ 3 unidades → advertir
                        // (diferencia < 3 no se advierte para no interrumpir conteos normales)
                        _anomalyWarningPending = {
                            prevEnteras: prevEnteras,
                            newEnteras:  enteras,
                            cambio:      Math.round(cambio * 100)
                        };
                    }
                }
            })();

            // Si hay advertencia de anomalía, mostrar confirmación antes de guardar
            if (_anomalyWarningPending) {
                const aw = _anomalyWarningPending;
                _anomalyWarningPending = null;
                showConfirm(
                    '⚠️ CAMBIO INUSUAL DETECTADO\n\n' +
                    'Valor anterior: ' + aw.prevEnteras + '\n' +
                    'Valor nuevo:    ' + aw.newEnteras + '\n' +
                    'Diferencia:     ' + aw.cambio + '%\n\n' +
                    '¿Confirmar este cambio?',
                    function() {
                        // Usuario confirmó → guardar normalmente (llamar de nuevo sin anomalía)
                        saveInventarioModal();
                    }
                );
                return; // esperar confirmación del usuario
            }

            if (isAuditoriaMode && auditoriaAreaActiva) {
                // ── Guardar en objeto propio del usuario ──────────────────────────────
                if (!myAuditoriaConteo[inventarioModalProductId]) myAuditoriaConteo[inventarioModalProductId] = {};
                myAuditoriaConteo[inventarioModalProductId][auditoriaAreaActiva] = { enteras, abiertas, _ts: Date.now() }; // BUG-2 FIX: timestamp para last-write-wins

                // ── Guardar en estructura multiusuario (sin sobreescribir otros) ──
                // Cada usuario escribe SOLO su propia clave; los demás quedan intactos.
                const cuUser = auditCurrentUser || { userId: 'local-' + Date.now(), userName: 'Local' }; // FIX-07
                if (!auditoriaConteoPorUsuario[inventarioModalProductId])
                    auditoriaConteoPorUsuario[inventarioModalProductId] = {};
                if (!auditoriaConteoPorUsuario[inventarioModalProductId][auditoriaAreaActiva])
                    auditoriaConteoPorUsuario[inventarioModalProductId][auditoriaAreaActiva] = {};

                auditoriaConteoPorUsuario[inventarioModalProductId][auditoriaAreaActiva][cuUser.userId] = {
                    userId:   cuUser.userId,
                    userName: cuUser.userName,
                    enteras:  enteras,
                    abiertas: abiertas.slice(),  // copia defensiva del array
                    ts:       Date.now()         // timestamp exacto del guardado
                };

                saveToLocalStorage();
                // C1: mismo motivo que arriba. La subida de auditoria ocurre en el
                // debounce de 800 ms de abajo, no aqui.
                showNotification('Guardado en el dispositivo \u2014 subiendo\u2026');

                // FIX BUG 3: Sync parcial a Firestore → admin ve progreso en tiempo real.
                // Se usa un debounce ligero (800ms) para no saturar Firestore en conteos
                // rápidos de múltiples productos consecutivos.
                clearTimeout(saveInventarioModal._auditSyncTimer);
                saveInventarioModal._auditSyncTimer = setTimeout(function() {
                    if (_db && navigator.onLine) {
                        syncMyAuditoriaToFirestore().catch(function(e) {
                            console.warn('[AuditUser] Error en sync parcial al guardar producto:', e);
                        });
                    }
                }, 800);
            } else {
                // FIX-CHANGELOG: Registrar el cambio en el log de auditoría antes de sobreescribir.
                // Así siempre se puede saber quién cambió qué y cuándo.
                (function logChange() {
                    try {
                        const prevData    = inventarioConteo[inventarioModalProductId] &&
                                            inventarioConteo[inventarioModalProductId][selectedArea];
                        const prevEnteras = prevData ? (prevData.enteras || 0) : null;
                        // Solo registrar si el valor realmente cambió
                        if (prevEnteras === null && enteras === 0) return; // primer conteo en cero = no relevante
                        if (prevEnteras === enteras) return;
                        const product = products.find(function(p) { return p.id === inventarioModalProductId; });
                        const entry = {
                            ts:         Date.now(),
                            prodId:     inventarioModalProductId,
                            prodName:   product ? product.name : inventarioModalProductId,
                            area:       selectedArea,
                            valorAntes: prevEnteras,
                            valorDespues: enteras,
                            motivo:     motivoFinal,
                            usuario:    (auditCurrentUser ? auditCurrentUser.userName : null) ||
                                        (currentUserUid ? currentUserUid.slice(0,8) : 'local'),
                            uid:        currentUserUid || null,
                            deviceId:   _deviceId,
                            hora:       new Date().toLocaleTimeString('es-MX')
                        };
                        let log = [];
                        try {
                            const raw = localStorage.getItem('inventarioApp_changeLog');
                            if (raw) log = JSON.parse(raw);
                            if (!Array.isArray(log)) log = [];
                        } catch (_) { log = []; }
                        log.push(entry);
                        // Mantener solo las últimas 500 entradas para no crecer indefinidamente
                        if (log.length > 500) log = log.slice(-500);
                        localStorage.setItem('inventarioApp_changeLog', JSON.stringify(log));

                        // Registrar también en la cola de sincronización (incluye deviceId, motivo, uid)
                        _registrarEnSyncQueue({
                            tipo:         'inventario',
                            prodId:       inventarioModalProductId,
                            prodName:     product ? product.name : inventarioModalProductId,
                            area:         selectedArea,
                            valorAntes:   prevEnteras,
                            valorDespues: enteras,
                            motivo:       motivoFinal,
                            abiertas:     abiertas.slice()
                        });
                    } catch (_) { /* el log nunca interrumpe el flujo principal */ }
                })();

                // Guardar en el inventario operativo regular
                if (!inventarioConteo[inventarioModalProductId]) inventarioConteo[inventarioModalProductId] = {};
                inventarioConteo[inventarioModalProductId][selectedArea] = { enteras, abiertas };
                syncStockByAreaFromConteo();
                saveToLocalStorage();
                // C1 - EL AVISO DICE LA VERDAD.
                // Antes aqui decia 'Conteo guardado en <area>', 800 ms ANTES de
                // intentar siquiera hablar con el servidor, y el resultado de esa
                // subida se ignoraba. El bartender leia 'guardado' y se iba; si la
                // nube rechazaba la escritura, nadie se enteraba nunca.
                // Ahora este primer aviso afirma solo lo que es cierto en este
                // instante: el dato esta a salvo EN EL APARATO.
                showNotification('Guardado en el dispositivo \u2014 subiendo\u2026');

                // MIGRACIÓN MÍNIMA — sincronización atómica y versionada de
                // ESTE producto únicamente (nunca un snapshot del área
                // completa). Debounce corto por si el usuario ajusta el
                // mismo producto varias veces seguidas antes de cambiar de
                // ítem; el valor ya está seguro en local desde la línea
                // anterior, este envío solo confirma contra el servidor.
                (function(pid, area, ent, abi) {
                    const clave = pid + '|' + area;
                    clearTimeout(_conteoProductoSyncTimers[clave]);
                    _conteoProductoSyncTimers[clave] = setTimeout(function() {
                        // D — la clave se borra al dispararse. Antes se
                        // quedaba para siempre, así que al cerrar la pestaña
                        // se marcaba como pendiente TODO lo tocado en la
                        // sesión, ya subido o no, y al arrancar se reenviaba
                        // entero: versiones incrementadas sobre valores que
                        // podían ser más nuevos de otro aparato.
                        delete _conteoProductoSyncTimers[clave];
                        // C1: el resultado ya NO se descarta.
                        updateCloudSyncBadge('syncing');
                        syncConteoProductoAtomico(pid, area, ent, abi)
                            .then(function(res) {
                                _avisarResultadoConteo(res, pid, area);
                            })
                            .catch(function(err) {
                                _avisarResultadoConteo(
                                    { ok: false, motivo: 'excepcion', error: err }, pid, area);
                            });
                    }, 800);
                })(inventarioModalProductId, selectedArea, enteras, abiertas);
            }

            _guardarYSiguiente = false;
            closeInventarioModal();
            renderTab();
            if (_sigId) openInventarioModal(_sigId);
        }


        // Toggle expansión de tarjeta de inventario (botellas abiertas adicionales)

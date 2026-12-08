

        // ══════════════════════════════════════════════════════════════════════
        //  RECETARIO-1 (27/09/2026)
        //  ────────────────────────────────────────────────────────────────────
        //  Bill of materials PLANO (sin sub-recetas — decisión del propietario,
        //  ver claude/recetario-diseno-tecnico-2026-09-26.md y la verificación
        //  contra el Excel real en claude/verificacion-excel-formato-barra-2026-09-27.md).
        //
        //  Modelo (cada elemento del arreglo `recetas`, publicado como
        //  documento único en recetario/recetas — mismo patrón que catálogo,
        //  ver publicarRecetarioFirestore() en js/50-roles-permisos.js):
        //    { id, nombre, pv, categoria, activa, ingredientes:[{productoId,cantidad,uom}],
        //      metodo, cristaleria, hielo, decoracion, _v, creadoPor, creadoEn,
        //      actualizadoPor, actualizadoEn }
        //
        //  RECETARIO-2 (27/09/2026) — corrección de nomenclatura, antes de
        //  construir el importador: se verificó contra el Excel real que "PV"
        //  es un código único (ej. PVB1000001, igual significado que
        //  product.pv en el catálogo — el SKU de Parrot) y "Receta" es el
        //  nombre visible (ej. "1800 AÑEJO BOTELLA") — 1,326 de cada uno, sin
        //  cruces entre sí. El campo `pv` de este módulo originalmente hacía
        //  de nombre a mostrar, lo cual habría mostrado códigos en las
        //  tarjetas al importar. Se corrige: `nombre` es el nombre visible
        //  (obligatorio, lo llena el admin a mano o lo trae el importador) y
        //  `pv` vuelve a significar lo mismo que en el catálogo — el código,
        //  opcional, solo se llena vía importación (ver claude/recetario2-analisis-2026-09-27.md).
        //
        //  Decisiones confirmadas por el propietario (2026-09-27):
        //    - El nombre puede repetirse entre recetas creadas a mano (sin
        //      bloqueo de unicidad) — pero el importador SÍ usa `pv` (código
        //      único) como llave de coincidencia para actualizar en vez de
        //      duplicar (ver Recetario-2).
        //    - UoM es texto libre, sin lista cerrada — coincide con el Excel
        //      real (ml, oz, PZA, KGS, LTS mezclados sin una lista fija).
        //    - Sin sub-recetas por ahora. El Excel sí tiene la noción
        //      (columna Categoría = 'subreceta' en 45 códigos SUB-0XX), pero
        //      se verificó que esos códigos NUNCA aparecen como "Código
        //      insumo" de otra receta — no están conectados a ningún cálculo
        //      real, así que no se replica el anidamiento aquí.
        //    - El motor de consumo teórico (VENTA/CONSUMO del Excel, que
        //      cruza receta × ventas del POS) queda FUERA de esta fase — es
        //      la base de la futura FASE 11 (stock teórico y desviación),
        //      no de Recetario-1.
        // ══════════════════════════════════════════════════════════════════════

        // ── Motor de costeo ─────────────────────────────────────────────────
        /**
         * costoPorUnidadBase(producto)
         * Costo por UNA unidad base del producto (ej. 1 ml, 1 pza), o null si
         * no hay forma de calcularlo. Nunca inventa un número: null se
         * muestra como "sin costo" / "no disponible", nunca como $0.00.
         *
         * Orden (ver diseño técnico §2):
         *   1) producto.conversion > 0  → precio / conversion
         *   2) producto.capacidadMl > 0 → precio / capacidadMl (compatibilidad
         *      con el modelo de botellas ya existente)
         *   3) sin forma de calcularlo  → null
         */
        function costoPorUnidadBase(producto) {
            var precio = precioProducto(producto);   // v5.47: precio vigente (última compra)
            if (!producto || typeof precio !== 'number' || precio < 0) return null;
            if (typeof producto.conversion === 'number' && producto.conversion > 0) {
                return precio / producto.conversion;
            }
            if (typeof producto.capacidadMl === 'number' && producto.capacidadMl > 0) {
                return precio / producto.capacidadMl;
            }
            return null;
        }
        window.costoPorUnidadBase = costoPorUnidadBase;

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 11A — EL COSTEO DEPENDE DE LA UNIDAD DE LA LÍNEA
        //  ────────────────────────────────────────────────────────────────────
        //  Recetario-1 asumió que la cantidad de un ingrediente venía en
        //  MILILITROS (45 ml de tequila), porque así se teclea a mano. El Excel
        //  real no funciona así: verificadas las 1,416 líneas de barra, la UoM
        //  es siempre PZA (1,099), LTS (167) o KGS (150) — nunca ml — y la
        //  cantidad es una FRACCIÓN de la unidad del propio insumo: una copa de
        //  1800 Añejo es 0.06 PZA, el 6 % de la botella. En 1,351 de esas 1,416
        //  líneas la UoM coincide exactamente con la UoM maestra del insumo.
        //
        //  Con la fórmula vieja, esa copa costaba 0.06 × (350/700) = $0.03 en
        //  vez de 0.06 × 350 = $21. Todas las recetas importadas mostraban el
        //  costo dividido entre la conversión.
        //
        //  factorAUnidadProducto() responde "cuántas unidades de inventario del
        //  producto vale 1 <uom>", que es lo único que hace falta para costear
        //  y para el consumo teórico:
        //    · UoM de stock (PZA/KGS/LTS/botella/pieza…) o igual a la unidad
        //      del producto → 1. La cantidad YA está en unidades de producto.
        //    · Sub-unidad (ml, oz) → se convierte con la conversión del
        //      catálogo, que es el caso de una receta tecleada a mano.
        //    · Cualquier otra cosa → null, y la receta se marca "incompleto".
        //      Nunca se adivina un factor.
        // ══════════════════════════════════════════════════════════════════════
        var _UOM_DE_STOCK = ['pza', 'pz', 'pieza', 'piezas', 'botella', 'botellas',
                             'kgs', 'kg', 'kilo', 'kilos', 'lts', 'lt', 'litro', 'litros',
                             'unidad', 'unidades', 'c/u', 'pieza(s)'];
        var _ML_POR_OZ = 29.5735;

        function _normUom(v) {
            return String(v == null ? '' : v).trim().toLowerCase()
                   .normalize('NFD').replace(/[̀-ͯ]/g, '');
        }

        function factorAUnidadProducto(uom, producto) {
            var u = _normUom(uom);
            // Sin unidad declarada se asume la del producto — es lo que hace el
            // Excel, que no convierte nada: la cantidad vive en la unidad del insumo.
            if (!u) return 1;
            if (_UOM_DE_STOCK.indexOf(u) !== -1) return 1;
            if (producto && _normUom(producto.unit) === u) return 1;

            var conv = null;
            if (producto && typeof producto.conversion === 'number' && producto.conversion > 0) conv = producto.conversion;
            else if (producto && typeof producto.capacidadMl === 'number' && producto.capacidadMl > 0) conv = producto.capacidadMl;
            if (conv === null) return null;

            if (u === 'ml' || u === 'mililitro' || u === 'mililitros') return 1 / conv;
            if (u === 'oz' || u === 'onza' || u === 'onzas') return _ML_POR_OZ / conv;
            return null;   // unidad que no sabemos interpretar: no se inventa
        }
        window.factorAUnidadProducto = factorAUnidadProducto;

        /**
         * costoLineaReceta(ing, producto)
         * Costo de UNA línea, en pesos. null si no se puede calcular con
         * honestidad (sin precio, sin cantidad o sin poder interpretar la UoM).
         */
        function costoLineaReceta(ing, producto) {
            if (!ing || !producto) return null;
            var precio = precioProducto(producto);   // v5.47: precio vigente (última compra)
            if (typeof precio !== 'number' || precio < 0) return null;
            var cant = (typeof ing.cantidad === 'number' && isFinite(ing.cantidad)) ? ing.cantidad : null;
            if (cant === null) return null;
            var factor = factorAUnidadProducto(ing.uom, producto);
            if (factor === null) return null;
            return cant * factor * precio;
        }
        window.costoLineaReceta = costoLineaReceta;

        /**
         * costoReceta(receta)
         * Devuelve { costo, incompleto, faltantes }. `faltantes` lista los
         * insumos (nombre o id) que no se pudieron costear. Si `incompleto`
         * es true, `costo` es null: nunca se muestra un total parcial
         * disfrazado de total completo (mismo criterio que ya se aplicó al
         * reporte en FASE 8).
         */
        function costoReceta(receta) {
            var ingredientes = (receta && Array.isArray(receta.ingredientes)) ? receta.ingredientes : [];
            var total = 0;
            var faltantes = [];
            for (var i = 0; i < ingredientes.length; i++) {
                var ing = ingredientes[i];
                var producto = products.find(function(p) { return p.id === ing.productoId; });
                // FASE 11A — el costo depende de la unidad de la línea, no se
                // asume que la cantidad venga en mililitros.
                var costoLinea = producto ? costoLineaReceta(ing, producto) : null;
                if (costoLinea === null) {
                    // ing.descripcionExcel: solo la trae una línea importada (RECETARIO-2)
                    // cuyo código no existía en el catálogo al momento de importar — se
                    // preserva el nombre que traía el Excel en vez de mostrar solo el código.
                    faltantes.push((producto && producto.name) ? producto.name : (ing.descripcionExcel || ing.productoId || '(insumo desconocido)'));
                    continue;
                }
                total += costoLinea;
            }
            if (faltantes.length > 0) return { costo: null, incompleto: true, faltantes: faltantes };
            return { costo: total, incompleto: false, faltantes: [] };
        }
        window.costoReceta = costoReceta;

        // ── Utilidades ──────────────────────────────────────────────────────
        function _generarRecetaId() {
            return 'rec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        }

        function _recetaPorId(id) {
            return recetas.find(function(r) { return r.id === id; }) || null;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  MIGRACIÓN DEL ESQUEMA ANTERIOR (hotfix 4.14)
        //  ────────────────────────────────────────────────────────────────────
        //  RECETARIO-2 separó `pv` (código) de `nombre` (nombre visible), pero
        //  NO migró las recetas que ya existían. Una receta tecleada a mano con
        //  la versión 4.11 guardó el nombre en `pv` y no tiene `nombre`: tras
        //  actualizar, su tarjeta muestra "(sin nombre)" y su nombre aparece
        //  etiquetado como "Código". El dato nunca se perdió, pero se mostraba
        //  en el lugar equivocado — que es exactamente lo que reportó el
        //  propietario.
        //
        //  La migración es idempotente y se aplica en los TRES puntos por donde
        //  entran recetas a memoria (localStorage, IndexedDB y el documento
        //  publicado en Firestore), así que cada dispositivo se cura solo al
        //  abrir la app, sin depender de que alguien republique.
        //
        //  `pv` solo se borra cuando NO parece un código real: si una receta
        //  importada llegó sin nombre (columna "Receta" vacía), su `pv` sí es
        //  un código y debe conservarse además de copiarse al nombre.
        // ══════════════════════════════════════════════════════════════════════
        function _pareceCodigoPV(v) {
            return /^(PV[A-Z]?\d{3,}|SUB-\d+)$/i.test(String(v == null ? '' : v).trim());
        }
        window._pareceCodigoPV = _pareceCodigoPV;

        function _migrarRecetasNomenclatura(lista) {
            if (!Array.isArray(lista)) return 0;
            var migradas = 0;
            lista.forEach(function(r) {
                if (!r || typeof r !== 'object') return;
                if (r.nombre && String(r.nombre).trim()) return;   // ya está migrada
                var pv = (r.pv === undefined || r.pv === null) ? '' : String(r.pv).trim();
                if (!pv) return;                                    // nada que recuperar
                r.nombre = pv;
                if (!_pareceCodigoPV(pv)) delete r.pv;              // era un nombre tecleado, no un código
                migradas++;
            });
            if (migradas) {
                console.info('[Recetario] Migradas ' + migradas + ' receta(s) del esquema anterior (pv → nombre).');
            }
            return migradas;
        }
        window._migrarRecetasNomenclatura = _migrarRecetasNomenclatura;

        // ══════════════════════════════════════════════════════════════════════
        //  v5.66 — RECETAS DUPLICADAS (misma receta con dos o tres ids)
        //  ────────────────────────────────────────────────────────────────────
        //  Causa: la identidad de una receta en la sincronización es su `id`, pero
        //  su identidad real es el PV (código único del punto de venta, el que usa
        //  el importador y el consumo teórico). Si se importaba el Excel en un
        //  dispositivo que todavía no tenía el recetario de la nube, cada receta
        //  salía como «Nueva» con un id nuevo; al llegar la nube,
        //  _mergeArrayByIdPreferCloud() conservaba las dos (ids distintos) y la
        //  siguiente publicación subía la lista duplicada a todos. Medido en la
        //  copia de la PC (30-nov-2026): 2,306 = 1,344 PV únicos + 962 copias, todas
        //  con el mismo contenido; 950 se crearon juntas el 23-nov.
        //
        //  Se unifica SOLO lo que es la misma receta: mismo PV y contenido idéntico
        //  (nombre, categoría, activa, ingredientes con cantidad y unidad, método,
        //  cristalería, hielo y decoración). Nunca por nombre. Si dos recetas con
        //  el mismo PV difieren, se conservan las dos y se avisa (las revisa una
        //  persona). Se queda la más antigua (criterio igual en todos los
        //  dispositivos); las copias retiradas se guardan completas en IndexedDB
        //  (`recetasRetiradas`) para poder revertir.
        // ══════════════════════════════════════════════════════════════════════
        function _recetaClavePV(r) {
            var pv = (r && r.pv !== undefined && r.pv !== null) ? String(r.pv).trim().toUpperCase() : '';
            return pv || null;
        }
        function _recetaFirma(r) {
            var ing = (Array.isArray(r.ingredientes) ? r.ingredientes : []).map(function(i) {
                i = i || {};
                return [String(i.productoId == null ? '' : i.productoId), String(Number(i.cantidad)), String(i.uom || '').trim().toLowerCase()].join('|');
            }).sort();
            return JSON.stringify([String(r.nombre || '').trim().toLowerCase(), String(r.categoria || '').trim(), r.activa !== false, ing,
                String(r.metodo || ''), String(r.cristaleria || ''), String(r.hielo || ''), String(r.decoracion || '')]);
        }
        function _recetaMasAntigua(a, b) {
            var ca = Number(a.creadoEn) || Infinity, cb = Number(b.creadoEn) || Infinity;
            if (ca !== cb) return ca < cb ? a : b;
            return String(a.id) <= String(b.id) ? a : b;
        }
        var _recetasConflictoPV = 0;   // PV repetidos con contenido distinto (no se tocan)

        function _consolidarRecetasDuplicadas(lista, origen) {
            if (!Array.isArray(lista) || lista.length < 2) { _recetasConflictoPV = 0; return 0; }
            var grupos = new Map();
            lista.forEach(function(r) {
                var k = _recetaClavePV(r);
                if (!k) return;
                if (!grupos.has(k)) grupos.set(k, []);
                grupos.get(k).push(r);
            });
            var retirar = new Map();   // id retirado → id que se conserva
            var conflictos = 0;
            grupos.forEach(function(g) {
                if (g.length < 2) return;
                var porFirma = new Map();
                g.forEach(function(r) {
                    var f = _recetaFirma(r);
                    if (!porFirma.has(f)) porFirma.set(f, []);
                    porFirma.get(f).push(r);
                });
                if (porFirma.size > 1) conflictos++;
                porFirma.forEach(function(iguales) {
                    if (iguales.length < 2) return;
                    var queda = iguales.reduce(_recetaMasAntigua);
                    iguales.forEach(function(r) { if (r !== queda) retirar.set(r, queda.id); });
                });
            });
            _recetasConflictoPV = conflictos;
            if (!retirar.size) return 0;
            var retiradas = [];
            var quedan = lista.filter(function(r) {
                if (!retirar.has(r)) return true;
                retiradas.push({ receta: r, conservadaId: retirar.get(r) });
                return false;
            });
            lista.length = 0;
            Array.prototype.push.apply(lista, quedan);   // mismo arreglo: quien lo tenga referenciado ve el cambio
            _guardarRecetasRetiradas(retiradas, origen);
            try {
                var prev = parseInt(localStorage.getItem('inventarioApp_recetasUnificadas') || '0', 10) || 0;
                // máximo, no suma: mientras la nube siga duplicada, cada recepción retira las MISMAS copias otra vez
                localStorage.setItem('inventarioApp_recetasUnificadas', String(Math.max(prev, retiradas.length)));
            } catch (_) {}
            console.info('[Recetario] Unificadas ' + retiradas.length + ' copia(s) idéntica(s) de recetas (' + (origen || 'local') + '). Quedan ' + lista.length + '.');
            return retiradas.length;
        }
        window._consolidarRecetasDuplicadas = _consolidarRecetasDuplicadas;

        // Copia completa de lo retirado, para revertir: IndexedDB `recetasRetiradas` (no es un «respaldo:», no
        // aparece en Restaurar y no se borra con la rotación). Se agrega, nunca se reemplaza.
        function _guardarRecetasRetiradas(retiradas, origen) {
            if (typeof _idbGet !== 'function' || typeof _idbSet !== 'function') return Promise.resolve();
            var ts = Date.now();
            return _idbGet('recetasRetiradas').then(function(prev) {
                var arr = Array.isArray(prev) ? prev : [];
                var ya = new Set(arr.map(function(e) { return e && e.receta && e.receta.id; }));
                retiradas.forEach(function(e) {
                    if (ya.has(e.receta.id)) return;
                    arr.push({ ts: ts, origen: origen || 'local', conservadaId: e.conservadaId, receta: JSON.parse(JSON.stringify(e.receta)) });
                });
                return _idbSet('recetasRetiradas', arr);
            }).catch(function(e) { console.warn('[Recetario] No se pudo guardar la copia de las recetas retiradas:', e); });
        }


        // ── Navegación de la pestaña ─────────────────────────────────────────
        function _recetarioAbrirFicha(id) {
            recetarioView = 'ficha';
            recetarioFichaId = id;
            renderTab();
        }
        window._recetarioAbrirFicha = _recetarioAbrirFicha;

        function _recetarioVolverALista() {
            recetarioView = 'lista';
            recetarioFichaId = null;
            renderTab();
        }
        window._recetarioVolverALista = _recetarioVolverALista;

        // REDISEÑO — el Recetario ahora comparte el buscador unificado (ver
        // js/80-buscador.js, registro 'recetario'). Estas dos funciones ya no
        // las llama la interfaz (la barra las reemplaza por BusquedaUI), pero
        // se conservan delegando en ella por si algo externo —consola, una
        // prueba— todavía las invoca por su nombre anterior.
        function updateRecetarioSearch(val) { BusquedaUI.establecer('recetario', val); }
        window.updateRecetarioSearch = updateRecetarioSearch;

        function clearRecetarioSearch() { BusquedaUI.limpiar('recetario'); }
        window.clearRecetarioSearch = clearRecetarioSearch;

        // ── Editor (modal) ───────────────────────────────────────────────────
        // editingRecetaId / _recetaEditIngredientes: estado de trabajo mientras
        // el modal está abierto. No tocan `recetas` hasta saveRecetaModal().
        let editingRecetaId = null;
        let _recetaEditIngredientes = [];

        function _recetaLineaVacia() { return { productoId: '', cantidad: '', uom: '' }; }

        function openRecetaModal(id) {
            if (!hasPermission('recipe.edit')) {
                showNotification('⚠️ No tienes permiso para editar el recetario');
                return;
            }
            var modal = document.getElementById('recetaModal');
            var title = document.getElementById('recetaModalTitle');
            if (!modal || !title) return;

            document.getElementById('recetaNombre').value = '';
            document.getElementById('recetaCategoria').value = '';
            document.getElementById('recetaPv').value = '';
            document.getElementById('recetaActiva').checked = true;
            document.getElementById('recetaMetodo').value = '';
            document.getElementById('recetaCristaleria').value = '';
            document.getElementById('recetaHielo').value = '';
            document.getElementById('recetaDecoracion').value = '';
            editingRecetaId = null;
            _recetaEditIngredientes = [];

            if (id) {
                var receta = _recetaPorId(id);
                if (receta) {
                    editingRecetaId = receta.id;
                    title.textContent = 'Editar receta';
                    document.getElementById('recetaNombre').value = receta.nombre || '';
                    document.getElementById('recetaCategoria').value = receta.categoria || '';
                    document.getElementById('recetaPv').value = receta.pv || '';
                    document.getElementById('recetaActiva').checked = receta.activa !== false;
                    document.getElementById('recetaMetodo').value = receta.metodo || '';
                    document.getElementById('recetaCristaleria').value = receta.cristaleria || '';
                    document.getElementById('recetaHielo').value = receta.hielo || '';
                    document.getElementById('recetaDecoracion').value = receta.decoracion || '';
                    _recetaEditIngredientes = (receta.ingredientes || []).map(function(ing) {
                        return { productoId: ing.productoId, cantidad: ing.cantidad, uom: ing.uom || '' };
                    });
                }
            } else {
                title.textContent = 'Nueva receta';
            }
            if (_recetaEditIngredientes.length === 0) _recetaEditIngredientes.push(_recetaLineaVacia());

            _recetaRenderIngredientesLista();
            modal.classList.remove('hidden');
        }
        window.openRecetaModal = openRecetaModal;

        function closeRecetaModal() {
            var modal = document.getElementById('recetaModal');
            if (modal) modal.classList.add('hidden');
            editingRecetaId = null;
            _recetaEditIngredientes = [];
        }
        window.closeRecetaModal = closeRecetaModal;

        // v5.26 (hallazgo del paquete de textos) — Escape no cerraba este
        // modal (sí la ficha de producto y el detalle de compra, que ya
        // tienen el mismo patrón: js/83-panel.js, js/89-compras-detalle.js).
        // Guarda typeof document: varias pruebas cargan este archivo en una
        // sandbox vm sin DOM (solo para probar consumoTeorico()/conversión),
        // y antes de este listener el archivo nunca tocaba `document` en
        // tiempo de carga — mismo patrón que js/06-busqueda-ui.js.
        // v5.76: con la lista de sugerencias abierta (_recetaSug.idx !== -1), Esc cierra solo la lista.
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('keydown', function(e) {
                var modal = document.getElementById('recetaModal');
                if (e.key === 'Escape' && modal && !modal.classList.contains('hidden') && _recetaSug.idx === -1) {
                    e.stopPropagation();
                    closeRecetaModal();
                }
            }, true);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.76 — INSUMO POR NOMBRE, CON SUGERENCIAS SOLO DEL CATÁLOGO
        //  ────────────────────────────────────────────────────────────────────
        //  Antes: un <input list> nativo con «ID — Nombre» de TODO el catálogo, que
        //  obligaba a teclear/pegar el código. Ahora la línea de insumo tiene dos
        //  campos: «Nombre del insumo» (al escribir sugiere SOLO productos del
        //  catálogo, sin tildes y por palabras) e «ID de insumo» (se llena solo al
        //  elegir el nombre y se puede corregir a mano). El dato guardado no cambia:
        //  { productoId, cantidad, uom }. Sin elegir un insumo del catálogo, la
        //  línea no se guarda (saveRecetaModal ya exige productoId).
        // ══════════════════════════════════════════════════════════════════════
        var _recetaSug = { idx: -1, ids: [], pos: 0 };

        function _recetaNorm(t) { return (typeof normalizarBusqueda === 'function') ? normalizarBusqueda(t) : String(t == null ? '' : t).toLowerCase(); }

        /** Hasta 8 productos del catálogo que contienen todas las palabras escritas (nombre, ID o grupo). */
        function _recetaBuscarInsumos(texto) {
            var palabras = _recetaNorm(texto).split(' ').filter(Boolean);
            if (!palabras.length) return [];
            var q = palabras.join(' ');
            var hit = [];
            for (var i = 0; i < products.length; i++) {
                var p = products[i];
                var nombre = _recetaNorm(p.name);
                var texto2 = nombre + ' ' + _recetaNorm(p.id) + ' ' + _recetaNorm(p.group);
                if (palabras.every(function(w) { return texto2.indexOf(w) !== -1; })) hit.push({ p: p, ini: nombre.indexOf(q) === 0 ? 0 : 1, nom: nombre });
            }
            hit.sort(function(a, b) { return a.ini - b.ini || a.nom.localeCompare(b.nom); });
            return hit.slice(0, 8).map(function(h) { return h.p; });
        }
        window._recetaBuscarInsumos = _recetaBuscarInsumos;

        function _recetaFila(idx) {
            var cont = document.getElementById('recetaIngredientesLista');
            return cont ? cont.querySelector('[data-rin-fila="' + idx + '"]') : null;
        }

        function _recetaAvisoInsumoHtml(ing, producto) {
            if (ing.productoId && !producto) {
                return '<p class="text-xs mt-1" style="color:var(--danger)"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> No existe en el catálogo' +
                       (ing.descripcionExcel ? ' — el Excel lo traía como "' + escapeHtml(ing.descripcionExcel) + '"' : '') + '</p>';
            }
            return '';
        }

        function _recetaSugCerrar() {
            var cont = document.getElementById('recetaIngredientesLista');
            if (cont) {
                Array.prototype.forEach.call(cont.querySelectorAll('[data-rin-lista]'), function(l) { l.hidden = true; l.innerHTML = ''; });
                Array.prototype.forEach.call(cont.querySelectorAll('[data-rin-nombre]'), function(i) { i.setAttribute('aria-expanded', 'false'); i.removeAttribute('aria-activedescendant'); });
            }
            _recetaSug = { idx: -1, ids: [], pos: 0 };
        }

        function _recetaSugPintar(inp) {
            var idx = parseInt(inp.getAttribute('data-rin-nombre'), 10);
            var fila = _recetaFila(idx);
            var lista = fila ? fila.querySelector('[data-rin-lista]') : null;
            if (!lista) return;
            var texto = String(inp.value || '').trim();
            if (!texto) { _recetaSugCerrar(); return; }
            var res = _recetaBuscarInsumos(texto);
            _recetaSug = { idx: idx, ids: res.map(function(p) { return p.id; }), pos: 0 };
            var html = '';
            if (!res.length) {
                html = '<div style="padding:12px 10px;font-size:.82rem;color:var(--txt-secondary);">Sin coincidencias en el catálogo</div>';
            } else {
                res.forEach(function(p, k) {
                    html += '<div role="option" id="rin-op-' + idx + '-' + k + '" data-rin-op="' + escapeHtml(p.id) + '" aria-selected="' + (k === 0) + '" ' +
                            'style="display:flex;flex-direction:column;justify-content:center;min-height:44px;padding:6px 10px;cursor:pointer;' + (k === 0 ? 'background:var(--accent-dim);' : '') + '">' +
                            '<span style="font-size:.88rem;font-weight:600;color:var(--txt-primary);overflow-wrap:anywhere;">' + escapeHtml(p.name || p.id) + '</span>' +
                            '<span style="font-size:.72rem;color:var(--txt-secondary);">' + escapeHtml(p.id) + (p.group ? ' · ' + escapeHtml(p.group) : '') + (p.unit ? ' · ' + escapeHtml(p.unit) : '') + '</span></div>';
                });
            }
            lista.innerHTML = html;
            lista.hidden = false;
            inp.setAttribute('aria-expanded', 'true');
            if (res.length) inp.setAttribute('aria-activedescendant', 'rin-op-' + idx + '-0');
            if (lista.scrollIntoView) lista.scrollIntoView({ block: 'nearest' });
        }

        function _recetaSugMover(inp, delta) {
            if (!_recetaSug.ids.length) return;
            _recetaSug.pos = (_recetaSug.pos + delta + _recetaSug.ids.length) % _recetaSug.ids.length;
            var fila = _recetaFila(_recetaSug.idx);
            if (!fila) return;
            Array.prototype.forEach.call(fila.querySelectorAll('[data-rin-op]'), function(o, k) {
                var on = k === _recetaSug.pos;
                o.setAttribute('aria-selected', on ? 'true' : 'false');
                o.style.background = on ? 'var(--accent-dim)' : '';
                if (on) { inp.setAttribute('aria-activedescendant', o.id); if (o.scrollIntoView) o.scrollIntoView({ block: 'nearest' }); }
            });
        }

        /** Actualiza SOLO la fila (sin repintar la lista, para no perder el foco): nombre, ID, unidad y aviso. */
        function _recetaSincronizarFila(idx) {
            var ing = _recetaEditIngredientes[idx];
            var fila = _recetaFila(idx);
            if (!ing || !fila) return;
            var producto = ing.productoId ? products.find(function(p) { return p.id === ing.productoId; }) : null;
            var nom = fila.querySelector('[data-rin-nombre]'), idi = fila.querySelector('[data-rin-id]'), uom = fila.querySelector('[data-rin-uom]'), av = fila.querySelector('[data-rin-aviso]');
            if (nom && producto) nom.value = producto.name || '';
            if (idi) idi.value = ing.productoId || '';
            if (uom) uom.value = ing.uom || '';
            if (av) av.innerHTML = _recetaAvisoInsumoHtml(ing, producto);
            _recetaCostoVivo();
        }

        function _recetaSugElegir(idx, productoId) {
            if (!_recetaEditIngredientes[idx]) return;
            _recetaOnCambioIngrediente(idx, 'insumo', productoId);   // fija el ID y prellena la unidad si estaba vacía
            _recetaSugCerrar();
            _recetaSincronizarFila(idx);
            var fila = _recetaFila(idx), cant = fila ? fila.querySelector('input[type=number]') : null;
            if (cant) cant.focus();
        }
        window._recetaSugElegir = _recetaSugElegir;

        // Delegado en document. Con la lista abierta, Esc la cierra a ella sola (el Escape del modal lo respeta: _recetaSug.idx).
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('input', function(e) {
                var t = e.target;
                if (!t || !t.closest) return;
                var campoVivo = t.matches && t.matches('#recetaIngredientesLista input[type=number], #recetaIngredientesLista [data-rin-uom]') ? t : null;
                if (campoVivo) {
                    var filaVivo = campoVivo.closest('[data-rin-fila]');
                    if (filaVivo) {
                        _recetaOnCambioIngrediente(parseInt(filaVivo.getAttribute('data-rin-fila'), 10), campoVivo.type === 'number' ? 'cantidad' : 'uom', campoVivo.value);
                        _recetaCostoVivo();
                    }
                    return;
                }
                var nom = t.closest('[data-rin-nombre]');
                if (!nom) return;
                var idx = parseInt(nom.getAttribute('data-rin-nombre'), 10), ing = _recetaEditIngredientes[idx];
                if (ing && ing.productoId) {
                    var prod = products.find(function(p) { return p.id === ing.productoId; });
                    if (!prod || _recetaNorm(prod.name) !== _recetaNorm(nom.value)) {   // cambió el texto: se busca otro insumo
                        ing.productoId = '';
                        var idi = _recetaFila(idx) && _recetaFila(idx).querySelector('[data-rin-id]');
                        if (idi) idi.value = '';
                        var av = _recetaFila(idx) && _recetaFila(idx).querySelector('[data-rin-aviso]');
                        if (av) av.innerHTML = '';
                    }
                }
                _recetaSugPintar(nom);
            }, true);
            document.addEventListener('keydown', function(e) {
                var t = e.target;
                if (!t || !t.closest) return;
                var nom = t.closest('[data-rin-nombre]');
                if (!nom) return;
                var abierta = _recetaSug.idx === parseInt(nom.getAttribute('data-rin-nombre'), 10) && _recetaSug.ids.length > 0;
                if (e.key === 'ArrowDown') { e.preventDefault(); if (abierta) _recetaSugMover(nom, 1); else _recetaSugPintar(nom); }
                else if (e.key === 'ArrowUp' && abierta) { e.preventDefault(); _recetaSugMover(nom, -1); }
                else if (e.key === 'Enter' && abierta) { e.preventDefault(); _recetaSugElegir(_recetaSug.idx, _recetaSug.ids[_recetaSug.pos]); }
                else if (e.key === 'Escape' && _recetaSug.idx !== -1) { e.preventDefault(); e.stopPropagation(); _recetaSugCerrar(); }
            }, true);
            // mousedown no quita el foco al campo (así la lista no se cierra antes del clic/toque); el clic elige.
            document.addEventListener('mousedown', function(e) {
                if (e.target && e.target.closest && e.target.closest('[data-rin-op]')) e.preventDefault();
            }, true);
            document.addEventListener('click', function(e) {
                var op = e.target && e.target.closest ? e.target.closest('[data-rin-op]') : null;
                if (!op) return;
                e.preventDefault();
                var fila = op.closest('[data-rin-fila]');
                if (fila) _recetaSugElegir(parseInt(fila.getAttribute('data-rin-fila'), 10), op.getAttribute('data-rin-op'));
            }, true);
            document.addEventListener('focusout', function(e) {
                var nom = e.target && e.target.closest ? e.target.closest('[data-rin-nombre]') : null;
                if (nom && _recetaSug.idx !== -1) _recetaSugCerrar();
            }, true);
            // El ID se puede corregir a mano: al terminar de editarlo se busca en el catálogo y se rellena el nombre.
            document.addEventListener('change', function(e) {
                var idi = e.target && e.target.closest ? e.target.closest('[data-rin-id]') : null;
                if (!idi) return;
                var idx = parseInt(idi.getAttribute('data-rin-id'), 10);
                if (!_recetaEditIngredientes[idx]) return;
                var ing = _recetaEditIngredientes[idx];
                _recetaOnCambioIngrediente(idx, 'insumo', idi.value);
                var fila = _recetaFila(idx), nom = fila && fila.querySelector('[data-rin-nombre]');
                if (nom && !ing.productoId) nom.value = '';   // ID vacío: se limpia también el nombre
                if (nom && ing.productoId && !products.some(function(p) { return p.id === ing.productoId; })) nom.value = '';   // ID que no está en el catálogo
                _recetaSincronizarFila(idx);
            }, true);
        }

        function _recetaAgregarIngrediente() {
            _recetaEditIngredientes.push(_recetaLineaVacia());
            _recetaRenderIngredientesLista();
        }
        window._recetaAgregarIngrediente = _recetaAgregarIngrediente;

        function _recetaQuitarIngrediente(idx) {
            _recetaEditIngredientes.splice(idx, 1);
            if (_recetaEditIngredientes.length === 0) _recetaEditIngredientes.push(_recetaLineaVacia());
            _recetaRenderIngredientesLista();
        }
        window._recetaQuitarIngrediente = _recetaQuitarIngrediente;

        function _recetaOnCambioIngrediente(idx, campo, valor) {
            if (!_recetaEditIngredientes[idx]) return;
            if (campo === 'insumo') {
                // El valor viene del datalist como "CODIGO — Descripción" — se
                // toma solo el código. Si el usuario escribe algo que no
                // coincide con ninguna opción, se guarda tal cual: saveRecetaModal
                // y la ficha avisan si el código no existe en el catálogo.
                _recetaEditIngredientes[idx].productoId = String(valor).split(' — ')[0].trim();
                // FASE 11A — al elegir el insumo se prellena su unidad si el
                // campo está vacío. Sin unidad, "45" es ambiguo entre 45 ml y
                // 45 botellas, y el costeo depende de eso: mejor dejarlo
                // explícito desde el principio que adivinarlo después.
                if (!_recetaEditIngredientes[idx].uom) {
                    var prodElegido = products.find(function(p) { return p.id === _recetaEditIngredientes[idx].productoId; });
                    if (prodElegido && prodElegido.unit) _recetaEditIngredientes[idx].uom = prodElegido.unit;
                }
            } else if (campo === 'cantidad') {
                var n = parseFloat(valor);
                _recetaEditIngredientes[idx].cantidad = isNaN(n) ? '' : n;
            } else if (campo === 'uom') {
                _recetaEditIngredientes[idx].uom = valor;
            }
        }
        window._recetaOnCambioIngrediente = _recetaOnCambioIngrediente;

        function _recetaRenderIngredientesLista() {
            var cont = document.getElementById('recetaIngredientesLista');
            if (!cont) return;
            var html = '';
            _recetaEditIngredientes.forEach(function(ing, idx) {
                var producto = ing.productoId ? products.find(function(p) { return p.id === ing.productoId; }) : null;
                var clsIn = 'w-full px-2 py-2 bg-white text-gray-900 border border-gray-200 rounded text-sm';
                html += '<div data-rin-fila="' + idx + '" style="display:flex;gap:8px;align-items:flex-start;margin-bottom:10px;flex-wrap:wrap;">';
                html += '<div style="flex:2;min-width:170px;position:relative;">';
                html += '<label class="block text-xs font-medium text-gray-500 mb-1">Nombre del insumo</label>';
                html += '<input type="text" data-rin-nombre="' + idx + '" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" ' +
                        'value="' + escapeHtml(producto ? (producto.name || '') : '') + '" class="' + clsIn + '" placeholder="Escribe para buscar en el catálogo">';
                html += '<div data-rin-lista role="listbox" hidden style="position:absolute;left:0;right:0;top:100%;margin-top:2px;z-index:5;background:var(--card-high);border:1px solid var(--border-mid);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.35);overflow:hidden;"></div>';
                html += '<div data-rin-aviso>' + _recetaAvisoInsumoHtml(ing, producto) + '</div>';
                html += '</div>';
                html += '<div style="width:112px;">';
                html += '<label class="block text-xs font-medium text-gray-500 mb-1">ID de insumo</label>';
                html += '<input type="text" data-rin-id="' + idx + '" autocomplete="off" value="' + escapeHtml(ing.productoId || '') + '" class="' + clsIn + '" placeholder="ID">';
                html += '</div>';
                html += '<div style="width:92px;">';
                html += '<label class="block text-xs font-medium text-gray-500 mb-1">Cantidad</label>';
                html += '<input type="number" step="0.001" min="0" value="' + (ing.cantidad === '' || ing.cantidad === undefined ? '' : escapeHtml(ing.cantidad)) + '" ' +
                        'onchange="_recetaOnCambioIngrediente(' + idx + ',\'cantidad\',this.value)" ' +
                        'class="w-full px-2 py-2 bg-white text-gray-900 border border-gray-200 rounded text-sm">';
                html += '</div>';
                html += '<div style="width:92px;">';
                html += '<label class="block text-xs font-medium text-gray-500 mb-1">UoM</label>';
                html += '<input type="text" data-rin-uom value="' + escapeHtml(ing.uom || '') + '" ' +
                        'onchange="_recetaOnCambioIngrediente(' + idx + ',\'uom\',this.value)" ' +
                        'class="w-full px-2 py-2 bg-white text-gray-900 border border-gray-200 rounded text-sm" placeholder="ml, oz…">';
                html += '</div>';
                // v5.77 — costo de la línea en vivo (solo lectura: costoLineaReceta) y botón de quitar de 44×44.
                html += '<div style="flex:1;min-width:80px;">';
                html += '<label class="block text-xs font-medium text-gray-500 mb-1">Costo</label>';
                html += '<div data-rin-costo class="num" style="min-height:38px;display:flex;align-items:center;font-size:.85rem;color:var(--txt-secondary);">—</div>';
                html += '</div>';
                html += '<button type="button" onclick="_recetaQuitarIngrediente(' + idx + ')" title="Quitar insumo" aria-label="Quitar insumo" ' +
                        'style="height:44px;width:44px;margin-top:18px;border-radius:8px;border:1px solid var(--border-mid);background:transparent;color:var(--danger);cursor:pointer;flex-shrink:0;"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';
                html += '</div>';
            });
            cont.innerHTML = html;
            _recetaCostoVivo();
        }

        /**
         * v5.77 — Costo en vivo del editor: costo de cada línea y «Costo estimado» de la receta, mientras se captura.
         * Solo lee (costoLineaReceta); no guarda nada. Si una línea con insumo no se puede costear, el total dice «Incompleto»
         * (mismo criterio que costoReceta: nunca un total parcial disfrazado de total).
         */
        function _recetaCostoVivo() {
            var cont = document.getElementById('recetaIngredientesLista');
            var tot = document.getElementById('recetaCostoVivo');
            var suma = 0, hay = false, incompleto = false;
            _recetaEditIngredientes.forEach(function(ing, idx) {
                var vacia = !ing.productoId && (ing.cantidad === '' || ing.cantidad === undefined) && !ing.uom;
                var celda = cont ? cont.querySelector('[data-rin-fila="' + idx + '"] [data-rin-costo]') : null;
                if (vacia) { if (celda) celda.textContent = '—'; return; }
                hay = true;
                var producto = ing.productoId ? products.find(function(p) { return p.id === ing.productoId; }) : null;
                var costo = (producto && typeof ing.cantidad === 'number' && isFinite(ing.cantidad)) ? costoLineaReceta(ing, producto) : null;
                if (costo === null) {
                    incompleto = true;
                    if (celda) { celda.textContent = (producto && typeof ing.cantidad === 'number') ? 'sin costo' : '—'; celda.style.color = (producto && typeof ing.cantidad === 'number') ? 'var(--warn)' : ''; }
                } else {
                    suma += costo;
                    if (celda) { celda.textContent = biDinero(costo); celda.style.color = ''; }
                }
            });
            if (!tot) return;
            tot.hidden = !hay;
            var val = tot.querySelector('[data-rin-total]');
            if (val) { val.textContent = incompleto ? 'Incompleto' : biDinero(suma); val.style.color = incompleto ? 'var(--warn)' : 'var(--accent)'; }
        }
        window._recetaCostoVivo = _recetaCostoVivo;

        function saveRecetaModal() {
            if (!hasPermission('recipe.edit')) {
                showNotification('⚠️ No tienes permiso para editar el recetario');
                return;
            }
            var nombreInput = document.getElementById('recetaNombre');
            var nombre = (nombreInput.value || '').trim();
            if (!nombre) { showNotification('⚠️ El nombre de la receta es obligatorio'); return; }

            var ingredientesValidos = [];
            for (var i = 0; i < _recetaEditIngredientes.length; i++) {
                var ing = _recetaEditIngredientes[i];
                var vacia = !ing.productoId && (ing.cantidad === '' || ing.cantidad === undefined) && !ing.uom;
                if (vacia) continue; // línea sin llenar — se ignora, no bloquea el guardado
                if (!ing.productoId) { showNotification('⚠️ Falta el insumo en la línea ' + (i + 1)); return; }
                if (typeof ing.cantidad !== 'number' || !(ing.cantidad > 0)) {
                    showNotification('⚠️ La cantidad de la línea ' + (i + 1) + ' debe ser mayor a 0');
                    return;
                }
                ingredientesValidos.push({ productoId: ing.productoId, cantidad: ing.cantidad, uom: (ing.uom || '').trim() });
            }
            if (ingredientesValidos.length === 0) { showNotification('⚠️ Agrega al menos un ingrediente'); return; }

            // v5.26 (hallazgo #1) — el PV es lo que consumoTeorico() usa para
            // encontrar esta receta cuando se vende: sin él, la receta queda
            // invisible para el cruce con ventas aunque se vea bien en la lista.
            var pv = (document.getElementById('recetaPv').value || '').trim().toUpperCase();
            if (pv) {
                var chocaCon = recetas.find(function(r) {
                    return r.pv && String(r.pv).trim().toUpperCase() === pv && r.id !== editingRecetaId;
                });
                if (chocaCon) {
                    showNotification('⚠️ El código PV "' + pv + '" ya lo usa "' + (chocaCon.nombre || chocaCon.id) + '"');
                    return;
                }
            }

            var categoria   = (document.getElementById('recetaCategoria').value || '').trim();
            var activa      = document.getElementById('recetaActiva').checked;
            var metodo      = (document.getElementById('recetaMetodo').value || '').trim();
            var cristaleria = (document.getElementById('recetaCristaleria').value || '').trim();
            var hielo       = (document.getElementById('recetaHielo').value || '').trim();
            var decoracion  = (document.getElementById('recetaDecoracion').value || '').trim();
            var now = Date.now();

            if (editingRecetaId) {
                var receta = _recetaPorId(editingRecetaId);
                if (!receta) { showNotification('❌ La receta ya no existe — probablemente otro admin la eliminó'); closeRecetaModal(); return; }
                receta.nombre = nombre;
                receta.categoria = categoria;
                receta.pv = pv;
                receta.activa = activa;
                receta.ingredientes = ingredientesValidos;
                receta.metodo = metodo;
                receta.cristaleria = cristaleria;
                receta.hielo = hielo;
                receta.decoracion = decoracion;
                receta._v = (receta._v || 1) + 1;
                receta.actualizadoPor = currentUserUid;
                receta.actualizadoEn = now;
            } else {
                recetas.push({
                    id: _generarRecetaId(), nombre: nombre, categoria: categoria, pv: pv, activa: activa,
                    ingredientes: ingredientesValidos, metodo: metodo, cristaleria: cristaleria,
                    hielo: hielo, decoracion: decoracion, _v: 1,
                    creadoPor: currentUserUid, creadoEn: now, actualizadoPor: currentUserUid, actualizadoEn: now
                });
            }
            saveToLocalStorage();
            closeRecetaModal();
            if (typeof activeTab !== 'undefined' && activeTab === 'recetario') renderTab();
            if (typeof consumoTeoricoInvalidar === 'function') consumoTeoricoInvalidar(); // el PV pudo cambiar: el cruce con ventas debe recalcularse
            showNotification(pv ? '✅ Receta guardada — publica el recetario para que todos la vean'
                                 : '⚠️ Receta guardada sin código PV: no descontará inventario al venderse');
        }
        window.saveRecetaModal = saveRecetaModal;

        function toggleRecetaActiva(id) {
            if (!hasPermission('recipe.edit')) return;
            var receta = _recetaPorId(id);
            if (!receta) return;
            receta.activa = !receta.activa;
            receta._v = (receta._v || 1) + 1;
            receta.actualizadoPor = currentUserUid;
            receta.actualizadoEn = Date.now();
            saveToLocalStorage();
            renderTab();
        }
        window.toggleRecetaActiva = toggleRecetaActiva;

        function eliminarReceta(id) {
            if (!hasPermission('recipe.edit')) return;
            var receta = _recetaPorId(id);
            if (!receta) return;
            showConfirm('¿Eliminar la receta "' + receta.nombre + '"? No se puede deshacer una vez que publiques el recetario.', function() {
                recetas = recetas.filter(function(r) { return r.id !== id; });
                saveToLocalStorage();
                if (recetarioFichaId === id) { recetarioView = 'lista'; recetarioFichaId = null; }
                renderTab();
                showNotification('🗑️ Receta eliminada — publica el recetario para confirmar el borrado a todos');
            });
        }
        window.eliminarReceta = eliminarReceta;

        // ── Render de la pestaña ─────────────────────────────────────────────
        function renderRecetarioTab() {
            if (!hasPermission('recipe.read')) {
                return '<div style="text-align:center;padding:60px 20px;color:var(--txt-secondary);">' +
                       '<p style="font-size:1rem;"><i class="fa-solid fa-lock" aria-hidden="true"></i> No tienes acceso al recetario.</p></div>';
            }
            // RECETARIO-2 — la vista de importación tiene prioridad sobre lista/ficha,
            // mismo patrón que renderComprasTab() con comprasImportView.
            if (typeof recetarioImportView === 'undefined') recetarioImportView = 'lista';
            if (recetarioImportView === 'vista_previa' && _recetarioImportPendiente) {
                return '<div style="padding:4px 0 8px">' + renderVistaPreviaRecetario(_recetarioImportPendiente) + '</div>';
            }
            if (recetarioImportView === 'incidencias' && _recetarioImportResultado) {
                return '<div style="padding:4px 0 8px">' + renderIncidenciasImportacionRecetario(_recetarioImportResultado) + '</div>';
            }
            if (recetarioView === 'ficha' && recetarioFichaId) {
                // D8-B (rediseño 2026-11) — en escritorio (≥ 1280 px) la ficha se abre en un panel junto a la
                // lista. Mismo estado (recetarioView / recetarioFichaId), mismas funciones, mismo «Volver» y mismo
                // Atrás; en teléfono y tableta no cambia nada (solo la ficha, como siempre).
                var ficha = _renderRecetaFicha(recetarioFichaId);
                if (recetarioView === 'ficha' && _recetarioPanelLateral()) {   // si la receta ya no existe, ficha ya es la lista
                    return '<div class="rc-panel"><div class="rc-panel__lista">' + _recetarioCab() + _renderRecetarioLista() + '</div>'
                         + '<div class="rc-panel__ficha" role="region" aria-label="Ficha de la receta">' + ficha + '</div></div>';
                }
                return ficha;
            }
            return _recetarioCab() + _renderRecetarioLista();
        }
        window.renderRecetarioTab = renderRecetarioTab;
        /** v5.70 — encabezado con el ⋮ Importar / Exportar a Excel (js/92); sin js/92, el encabezado de siempre. */
        function _recetarioCab() {
            return (typeof recetarioCabeceraHtml === 'function') ? recetarioCabeceraHtml() : UI.cabecera('Recetario', 'Recetas con sus insumos y su costo.');
        }

        /** D8-B — ¿se muestra la ficha como panel junto a la lista? Solo en pantallas de escritorio (≥ 1280 px). */
        function _recetarioPanelLateral() {
            return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1280px)').matches;
        }
        // Si la ventana cruza los 1280 px con una ficha abierta, se vuelve a pintar (panel ↔ ficha sola). Solo presentación.
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            (function() {
                var mq = window.matchMedia('(min-width: 1280px)');
                var alCambiar = function() {
                    if (typeof activeTab !== 'undefined' && activeTab === 'recetario' && recetarioView === 'ficha' && typeof renderTab === 'function') renderTab();
                };
                if (mq.addEventListener) mq.addEventListener('change', alCambiar); else if (mq.addListener) mq.addListener(alCambiar);
            })();
        }

        // ══════════════════════════════════════════════════════════════════
        //  v5.40 — MENÚ DE TRES PUNTOS (Editar · Desactivar/Activar · Eliminar)
        //  Pedido de Eduardo (6-nov-2026): las acciones no se muestran sueltas en
        //  la tarjeta; cada receta tiene un botón ⋮ que las despliega. Mismas
        //  funciones y mismo permiso (recipe.edit) de siempre; Eliminar sigue
        //  pidiendo confirmación. El menú se abre y cierra en el DOM (sin
        //  repintar la lista): Escape, tocar fuera o elegir una opción lo cierran.
        // ══════════════════════════════════════════════════════════════════
        function _recetaMenuHtml(r) {
            var id = escapeHtml(String(r.id));
            var nom = escapeHtml(r.nombre || 'receta');
            return '<div class="rec-menu" data-rec-menu-wrap>'
                 + '<button type="button" class="rec-menu__btn" data-rec-menu="' + id + '" aria-haspopup="menu" aria-expanded="false"'
                 + ' aria-label="Opciones de ' + nom + '" title="Opciones"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>'
                 + '<div class="rec-menu__lista" role="menu" hidden>'
                 + '<button type="button" role="menuitem" class="rec-menu__item" data-rec-accion="editar" data-rec-id="' + id + '"><i class="fa-solid fa-pen" aria-hidden="true"></i> Editar</button>'
                 + '<button type="button" role="menuitem" class="rec-menu__item" data-rec-accion="activar" data-rec-id="' + id + '"><i class="fa-solid ' + (r.activa ? 'fa-eye-slash' : 'fa-eye') + '" aria-hidden="true"></i> ' + (r.activa ? 'Desactivar' : 'Activar') + '</button>'
                 + '<button type="button" role="menuitem" class="rec-menu__item rec-menu__item--peligro" data-rec-accion="eliminar" data-rec-id="' + id + '"><i class="fa-solid fa-trash" aria-hidden="true"></i> Eliminar</button>'
                 + '</div></div>';
        }

        function _recetaMenuCerrarTodos(excepto) {
            if (typeof document === 'undefined') return;
            Array.prototype.forEach.call(document.querySelectorAll('[data-rec-menu-wrap]'), function(w) {
                if (w === excepto) return;
                var l = w.querySelector('.rec-menu__lista'), b = w.querySelector('[data-rec-menu]');
                if (l && !l.hidden) { l.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }
            });
        }

        if (typeof document !== 'undefined' && document.addEventListener) {
            // Captura: se resuelve ANTES del onclick de la tarjeta (que abriría la ficha).
            document.addEventListener('click', function(e) {
                var t = e.target && e.target.closest ? e.target : null;
                if (!t) return;
                var btn = t.closest('[data-rec-menu]');
                var item = t.closest('[data-rec-accion]');
                if (btn) {
                    e.stopPropagation(); e.preventDefault();
                    var wrap = btn.closest('[data-rec-menu-wrap]'), lista = wrap.querySelector('.rec-menu__lista');
                    var abrir = lista.hidden;
                    _recetaMenuCerrarTodos(wrap);
                    lista.hidden = !abrir;
                    btn.setAttribute('aria-expanded', abrir ? 'true' : 'false');
                    if (abrir) { var p = lista.querySelector('[role="menuitem"]'); if (p) p.focus(); }
                    return;
                }
                if (item) {
                    e.stopPropagation(); e.preventDefault();
                    var id = item.getAttribute('data-rec-id'), acc = item.getAttribute('data-rec-accion');
                    _recetaMenuCerrarTodos(null);
                    if (acc === 'editar') openRecetaModal(id);
                    else if (acc === 'activar') toggleRecetaActiva(id);
                    else if (acc === 'eliminar') eliminarReceta(id);
                    return;
                }
                if (!t.closest('[data-rec-menu-wrap]')) _recetaMenuCerrarTodos(null);
            }, true);
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape') _recetaMenuCerrarTodos(null);
            });
        }

        /** Nombres de los insumos de la receta que coinciden con la búsqueda (sin tildes, por palabras). */
        function _recetaInsumosCoinciden(r, q) {
            var norm = function(s) { return (typeof normalizarBusqueda === 'function') ? normalizarBusqueda(s) : String(s || '').toLowerCase(); };
            var palabras = norm(q).split(' ').filter(Boolean);
            if (!palabras.length) return [];
            var out = [];
            (r.ingredientes || []).forEach(function(ing) {
                var p = (typeof products !== 'undefined' && Array.isArray(products)) ? products.find(function(x) { return x.id === ing.productoId; }) : null;
                var nombre = (p && p.name) || ing.descripcionExcel || ing.productoId || '';
                var texto = norm(nombre + ' ' + (ing.productoId || ''));
                if (palabras.every(function(w) { return texto.indexOf(w) !== -1; })) out.push(nombre);
            });
            return out;
        }

        // REDISEÑO — la lista del Recetario ahora usa la misma barra de
        // búsqueda que Inicio (ver js/80-buscador.js, registro 'recetario'):
        // antes tenía su propio <input> con comparación de subcadena a mano
        // (sin tildes, sin puntaje por relevancia, sin paginación ni atajos
        // de teclado). La región de resultados se arma aparte en
        // _renderRecetarioResultados() para que BusquedaUI pueda refrescarla
        // sola en cada tecleo, sin repintar la barra entera.
        function _renderRecetarioLista() {
            var html = BusquedaUI.barra('recetario', {
                placeholder: 'Buscar receta, código o insumo…',
                etiqueta: 'Buscar recetas',
                sticky: true
            });
            // v5.40 — dos modos de búsqueda excluyentes (pedido de Eduardo, 6-nov-2026):
            // «Receta» busca por nombre / código PV / categoría (el producto que se
            // vende); «Insumo» busca las recetas que llevan ese insumo.
            var f = BusquedaUI.filtros('recetario');
            if (!f.porReceta && !f.porInsumo) f.porReceta = true;
            var chipsLista = [
                { id: 'porReceta', etiqueta: 'Receta', grupo: 'modo' },
                { id: 'porInsumo', etiqueta: 'Insumo', grupo: 'modo' }
            ];
            // v5.77 — filtros de estado (solo para quien edita: ven el costo y el PV). Excluyentes entre sí; ninguno = todas.
            if (hasPermission('recipe.edit') && recetas.length) {
                var ce = _recetarioConteosEstado();
                chipsLista.push(
                    { id: 'estSinPV',       etiqueta: 'Sin PV',           contador: ce.sinPV,       grupo: 'estado' },
                    { id: 'estIncompleto',  etiqueta: 'Costo incompleto', contador: ce.incompleto,  grupo: 'estado' },
                    { id: 'estInactiva',    etiqueta: 'Inactivas',        contador: ce.inactivas,   grupo: 'estado' }
                );
            }
            html += BusquedaUI.chips('recetario', chipsLista);
            html += BusquedaUI.region('recetario', _renderRecetarioResultados().html);
            return html;
        }

        // v5.66 — solo para quien edita: copias unificadas en este dispositivo que la nube aún tiene, y PV repetidos con
        // contenido distinto (no se tocan; los decide una persona).
        function _recetarioAvisoDuplicados() {
            var unificadas = 0;
            try { unificadas = parseInt(localStorage.getItem('inventarioApp_recetasUnificadas') || '0', 10) || 0; } catch (_) {}
            var txt = [];
            if (unificadas > 0) txt.push('Se unificaron ' + unificadas.toLocaleString('es-MX') + ' copias idénticas de recetas en este dispositivo. Publica el recetario para corregirlo en la nube.');
            if (_recetasConflictoPV > 0) txt.push(_recetasConflictoPV + ' código(s) PV aparecen en recetas con contenido distinto; revísalas (buscar por código) y elimina la que sobre.');
            if (!txt.length) return '';
            return '<div class="pf-aviso" role="status" data-rec-aviso-duplicados>' + escapeHtml(txt.join(' ')) + '</div>';
        }

        // v5.77 — estado de cada receta para los filtros «Sin PV · Costo incompleto · Inactivas» (solo presentación).
        //   Sin PV: activa y sin código (no descuenta inventario al venderse). Costo incompleto: activa y con algún insumo sin costo.
        function _recetarioConteosEstado() {
            var c = { sinPV: 0, incompleto: 0, inactivas: 0 };
            recetas.forEach(function(r) {
                if (!r.activa) { c.inactivas++; return; }
                if (!r.pv) c.sinPV++;
                if (costoReceta(r).incompleto) c.incompleto++;
            });
            return c;
        }
        function _recetarioCumpleEstado(r, f) {
            if (f.estInactiva)   return !r.activa;
            if (f.estSinPV)      return !!r.activa && !r.pv;
            if (f.estIncompleto) return !!r.activa && costoReceta(r).incompleto;
            return true;
        }

        function _renderRecetarioResultados() {
            var puedeEditar = hasPermission('recipe.edit');
            var porInsumo = BusquedaUI.filtroActivo('recetario', 'porInsumo');

            if (recetas.length === 0) {
                return {
                    html: '<div style="text-align:center;padding:50px 20px;color:var(--txt-secondary);">' +
                          '<p><i class="fa-solid fa-book" aria-hidden="true"></i> Aún no hay recetas. ' +
                          (puedeEditar ? 'Agrega la primera con el botón de arriba.' : 'El administrador todavía no publica el recetario.') +
                          '</p></div>',
                    coincidencias: 0, total: 0
                };
            }

            var res = _buscarRecetario();
            var lista = res.items;
            if (!(_recetarioSearchTerm || '').trim()) {
                // Sin búsqueda activa: alfabético, igual que mostraba siempre
                // esta pantalla. El motor compartido no reordena una lista sin
                // consulta (ver buscar() en 05-busqueda-motor.js — devuelve la
                // lista en su orden original); el alfabetizado es una decisión
                // de esta pantalla, no del buscador en sí.
                lista = lista.slice().sort(function(a, b) { return (a.nombre || '').localeCompare(b.nombre || ''); });
            }
            if (puedeEditar) {
                var fEst = BusquedaUI.filtros('recetario');
                if (fEst.estInactiva || fEst.estSinPV || fEst.estIncompleto) lista = lista.filter(function(r) { return _recetarioCumpleEstado(r, fEst); });
            }
            var lim = BusquedaUI.limite('recetario');

            if (lista.length === 0) {
                return { html: BusquedaUI.vacio('recetario', 'recetas'), coincidencias: 0, total: res.total };
            }

            var html = BusquedaUI.resumen('recetario', lista.length, res.total, 'receta', 'recetas');
            if (puedeEditar) html += _recetarioAvisoDuplicados();
            // v5.39 (densidad) — tarjeta de receta en dos renglones cortos: nombre +
            // insignia; debajo categoría · insumos y el costo a la derecha en mono.
            html += '<div class="rec-lista">';
            lista.slice(0, lim).forEach(function(receta) {
                var cr = costoReceta(receta);
                var costoTxt = cr.incompleto ? 'Costo incompleto' : biDinero(cr.costo);
                var seleccionada = recetarioView === 'ficha' && recetarioFichaId === receta.id;   // v5.77: en el panel de PC se ve cuál receta está abierta
                html += '<div class="rec-card' + (seleccionada ? ' rec-card--sel' : '') + '" data-sbx-item onclick="_recetarioAbrirFicha(\'' + jsArg(receta.id) + '\')">';
                html += '<div class="rec-card__cab">';
                html += '<p class="rec-card__nom">' + resaltarBusqueda(receta.nombre || '(sin nombre)', porInsumo ? '' : _recetarioSearchTerm) + '</p>';
                if (!receta.activa) html += '<span style="font-size:.68rem;background:var(--card-high);color:var(--txt-muted);padding:2px 8px;border-radius:999px;white-space:nowrap;">Inactiva</span>';
                // v5.26 (hallazgo #1) — sin PV esta receta no descuenta inventario al venderse: visible
                // de un vistazo, no solo al entrar a la ficha.
                else if (puedeEditar && !receta.pv) html += '<span style="font-size:.68rem;background:var(--warn-dim);color:var(--warn);padding:2px 8px;border-radius:999px;white-space:nowrap;">Sin PV</span>';
                if (puedeEditar) html += _recetaMenuHtml(receta);
                html += '</div>';
                if (porInsumo && (_recetarioSearchTerm || '').trim()) {
                    var coinc = _recetaInsumosCoinciden(receta, _recetarioSearchTerm);
                    if (coinc.length) html += '<div class="rec-card__insumo"><i class="fa-solid fa-flask" aria-hidden="true"></i> '
                        + coinc.slice(0, 2).map(function(n) { return resaltarBusqueda(n, _recetarioSearchTerm); }).join(' · ')
                        + (coinc.length > 2 ? ' +' + (coinc.length - 2) : '') + '</div>';
                }
                html += '<div class="rec-card__meta"><span class="rec-card__det">'
                      + (receta.categoria ? resaltarBusqueda(receta.categoria, _recetarioSearchTerm) + ' · ' : '')
                      + receta.ingredientes.length + ' insumo' + (receta.ingredientes.length === 1 ? '' : 's') + '</span>';
                if (puedeEditar) {
                    html += '<span class="rec-card__costo num" style="color:' +
                            (cr.incompleto ? 'var(--warn)' : 'var(--accent)') + ';">' + costoTxt + '</span>';
                }
                html += '</div></div>';
            });
            html += '</div>';
            html += BusquedaUI.centinela('recetario', lista.length - lim);
            return { html: html, coincidencias: lista.length, total: res.total };
        }

        /** Porcentaje legible: «<1%» en lugar de un 0% que parece que el insumo no cuesta. */
        function _recetaPct(f) { var n = Math.round(f * 100); return (n === 0 && f > 0) ? '<1%' : n + '%'; }

        function _renderRecetaFicha(id) {
            var r = _recetaPorId(id);
            if (!r) {
                recetarioView = 'lista';
                recetarioFichaId = null;
                return _renderRecetarioLista();
            }
            var puedeEditar = hasPermission('recipe.edit');
            var cr = costoReceta(r);

            // v5.77 — ficha: costo por porción como cifra principal, % de cada insumo en el costo y datos de servicio en cuadrícula.
            var pill = function(t, estilo) {
                return '<span style="font-size:.72rem;font-weight:600;padding:2px 10px;border-radius:999px;background:var(--card-high);color:var(--txt-secondary);' + (estilo || '') + '">' + t + '</span>';
            };
            var etq = 'font-size:.72rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--txt-secondary);margin:0 0 4px;';
            var lineas = (r.ingredientes || []).map(function(ing) {
                var producto = products.find(function(p) { return p.id === ing.productoId; });
                return { ing: ing, producto: producto, costo: producto ? costoLineaReceta(ing, producto) : null };
            });
            var base = lineas.reduce(function(a, l) { return a + (l.costo || 0); }, 0);
            var mayor = null;
            if (!cr.incompleto && base > 0 && lineas.length > 1) {
                lineas.forEach(function(l) { if (l.costo !== null && (!mayor || l.costo > mayor.costo)) mayor = l; });
            }

            var html = '<button type="button" onclick="_recetarioVolverALista()" ' +
                       'style="background:none;border:none;color:var(--accent);font-size:.85rem;cursor:pointer;margin-bottom:6px;padding:0 8px 0 0;min-height:44px;display:inline-flex;align-items:center;gap:6px;"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i> Volver al recetario</button>';
            html += '<div style="background:var(--card);border:1px solid var(--border-mid);border-radius:16px;padding:20px;">';
            html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">';
            html += '<div style="min-width:0;"><h2 style="font-size:1.4rem;font-weight:800;margin:0;color:var(--txt-primary);overflow-wrap:anywhere;">' + escapeHtml(r.nombre || '') + '</h2>';
            var pills = '';
            if (r.categoria) pills += pill(escapeHtml(r.categoria));
            // r.pv (código, ej. PVB1000001) viene de una importación o se captura en el editor.
            if (r.pv) pills += pill('Código: ' + escapeHtml(r.pv));
            else if (puedeEditar && r.activa) pills += pill('Sin PV', 'background:var(--warn-dim);color:var(--warn);');
            if (!r.activa) pills += pill('Inactiva');
            if (pills) html += '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">' + pills + '</div>';
            html += '</div>';
            // v5.40 — Editar / Desactivar / Eliminar van en el menú de tres puntos, igual que en cada tarjeta de la lista.
            if (puedeEditar) html += _recetaMenuHtml(r);
            html += '</div>';

            if (puedeEditar) {
                var tile = 'background:var(--surface);border:1px solid var(--border-mid);border-radius:12px;padding:12px 14px;';
                html += '<div style="margin-top:16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;">';
                html += '<div style="' + tile + '"><p style="' + etq + '">Costo por porción</p>' +
                        '<p class="' + (cr.incompleto ? '' : 'num') + '" style="margin:0;font-size:' + (cr.incompleto ? '1.2rem' : '1.6rem') + ';font-weight:800;color:' + (cr.incompleto ? 'var(--warn)' : 'var(--accent)') + ';">' +
                        (cr.incompleto ? 'Incompleto' : biDinero(cr.costo)) + '</p></div>';
                html += '<div style="' + tile + '"><p style="' + etq + '">Insumos</p><p class="num" style="margin:0;font-size:1.6rem;font-weight:800;color:var(--txt-primary);">' + lineas.length + '</p></div>';
                if (mayor) {
                    html += '<div style="' + tile + 'grid-column:1/-1;"><p style="' + etq + '">Insumo de mayor costo</p>' +
                            '<p style="margin:0;color:var(--txt-primary);overflow-wrap:anywhere;"><b>' + escapeHtml(mayor.producto.name || mayor.ing.productoId) + '</b> · <span class="num">' +
                            _recetaPct(mayor.costo / base) + '</span> del costo</p></div>';
                }
                html += '</div>';
                if (cr.incompleto) {
                    html += '<div class="pf-aviso" role="status"><b>Falta costear:</b> ' + escapeHtml(cr.faltantes.join(', ')) + '</div>';
                }
            }

            html += '<div style="margin-top:18px;">';
            html += '<p style="' + etq + 'margin-bottom:8px;">Ingredientes</p>';
            html += '<table class="rc-ingr" style="width:100%;border-collapse:collapse;font-size:.85rem;">';   // rc-ingr: nombres largos sin espacios envuelven (css/densidad.css)
            var th = 'padding:4px;font-size:.68rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--txt-muted);border-bottom:1px solid var(--border-mid);';
            html += '<thead><tr><th scope="col" style="' + th + 'text-align:left;">Insumo</th><th scope="col" style="' + th + 'text-align:right;">Cantidad</th>' +
                    (puedeEditar ? '<th scope="col" style="' + th + 'text-align:right;">Costo</th>' : '') + '</tr></thead><tbody>';
            lineas.forEach(function(l) {
                var ing = l.ing, producto = l.producto, costoLinea = l.costo;
                html += '<tr style="border-bottom:1px solid var(--border-mid);">';
                html += '<td style="padding:8px 4px;color:var(--txt-primary);">' + escapeHtml(producto ? producto.name : (ing.descripcionExcel || ing.productoId)) +
                        (producto ? '' : ' <span style="color:var(--danger);font-size:.72rem;">(no está en el catálogo)</span>') + '</td>';
                html += '<td style="padding:8px 4px;text-align:right;color:var(--txt-secondary);white-space:nowrap;">' +
                        escapeHtml(ing.cantidad) + ' ' + escapeHtml(ing.uom || '') + '</td>';
                if (puedeEditar) {
                    html += '<td class="num" style="padding:8px 4px;text-align:right;color:var(--txt-secondary);white-space:nowrap;">' +
                            (costoLinea === null ? '<span style="color:var(--warn);">sin costo</span>' : biDinero(costoLinea)) +
                            ((costoLinea !== null && !cr.incompleto && base > 0) ? '<br><span style="font-size:.72rem;color:var(--txt-muted);">' + _recetaPct(costoLinea / base) + '</span>' : '') + '</td>';
                }
                html += '</tr>';
            });
            html += '</tbody></table></div>';

            var etiquetas = { metodo: 'Método', cristaleria: 'Cristalería', hielo: 'Hielo', decoracion: 'Decoración' };
            var datos = '';
            ['cristaleria', 'hielo', 'decoracion'].forEach(function(campo) {
                if (!r[campo]) return;
                datos += '<div><p style="' + etq + '">' + etiquetas[campo] + '</p><p style="color:var(--txt-primary);margin:0;white-space:pre-wrap;overflow-wrap:anywhere;">' + escapeHtml(r[campo]) + '</p></div>';
            });
            if (datos) html += '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border-mid);display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:14px;">' + datos + '</div>';
            if (r.metodo) {
                html += '<div style="margin-top:14px;"><p style="' + etq + '">' + etiquetas.metodo + '</p><p style="color:var(--txt-primary);margin:0;white-space:pre-wrap;">' + escapeHtml(r.metodo) + '</p></div>';
            }

            html += '</div>';
            return html;
        }
        window._renderRecetarioLista = _renderRecetarioLista;
        window._renderRecetaFicha = _renderRecetaFicha;

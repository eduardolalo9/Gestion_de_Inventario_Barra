        function loadFromLocalStorage() {
            const safeGet = (key, fallback) => {
                try {
                    const raw = localStorage.getItem(key);
                    return raw ? JSON.parse(raw) : fallback;
                } catch (e) {
                    console.warn('Dato corrupto en localStorage para "' + key + '", usando valor por defecto.', e);
                    return fallback;
                }
            };

            products   = safeGet('inventarioApp_products',   []);
            orders     = safeGet('inventarioApp_orders',     []);
            inventories = safeGet('inventarioApp_inventories', []);
            cart       = safeGet('inventarioApp_cart',       []);
            // FASE 4 — compras (el hecho), movimientos (el efecto) y el último
            // costo conocido por producto. Ver js/00-nucleo.js para la forma de
            // cada uno; se recargan de Firestore al arrancar (cargarComprasIniciales,
            // js/88-compras.js) así que esto es solo el respaldo local mientras
            // esa carga termina o si arranca sin red.
            compras       = safeGet('inventarioApp_compras',       []);
            movimientos   = safeGet('inventarioApp_movimientos',   []);
            costosUltimos = safeGet('inventarioApp_costosUltimos', {});
            // RECETARIO-1 — mismo respaldo local que products: se recibe la
            // versión definitiva vía subscribeRecetarioUsuario/Admin, esto es
            // solo lo que había mientras esa suscripción se conecta o si
            // arranca sin red.
            recetas       = safeGet('inventarioApp_recetas',       []);
            // Hotfix 4.14 — cura las recetas guardadas con el esquema anterior
            // (nombre dentro de `pv`). Idempotente: ver js/91-recetario.js.
            if (typeof _migrarRecetasNomenclatura === 'function') _migrarRecetasNomenclatura(recetas);
            if (typeof _consolidarRecetasDuplicadas === 'function') _consolidarRecetasDuplicadas(recetas, 'localStorage');   // v5.66
            // FASE 10 — las ventas de la última semana consultada, para que la
            // pestaña muestre algo al abrir la app sin red.
            ventas         = safeGet('inventarioApp_ventas',         []);
            ventasSemanaId = safeGet('inventarioApp_ventasSemanaId', null);
            ventasPeriodos = safeGet('inventarioApp_ventasPeriodos', []);

            // FIX-CONCURRENCIA: restaurar tombstones de borrado (ver _mergeArrayByIdPreferLocal)
            const rawDelProd = safeGet('inventarioApp_deletedProductIds',   []);
            const rawDelOrd  = safeGet('inventarioApp_deletedOrderIds',     []);
            const rawDelInv  = safeGet('inventarioApp_deletedInventoryIds', []);
            _deletedProductIds   = Array.isArray(rawDelProd) ? rawDelProd : [];
            _deletedOrderIds     = Array.isArray(rawDelOrd)  ? rawDelOrd  : [];
            _deletedInventoryIds = Array.isArray(rawDelInv)  ? rawDelInv  : [];

            // D — marca de purga del catálogo (ver _marcarCatalogoPurgado).
            // Sobrevive al cierre de la app: si el vaciado se hizo sin señal,
            // la purga sigue vigente al volver y no se resucita nada.
            const rawPurga = parseInt(localStorage.getItem('inventarioApp_catalogoPurgadoEn') || '0', 10);
            _catalogoPurgadoEn = isNaN(rawPurga) ? 0 : rawPurga;

            const storedTab   = localStorage.getItem('inventarioApp_activeTab');
            const storedGroup = localStorage.getItem('inventarioApp_selectedGroup');
            const storedArea  = localStorage.getItem('inventarioApp_selectedArea');
            const storedSearch = localStorage.getItem('inventarioApp_searchTerm');

            // v5.33: un valor guardado inválido (p. ej. de una versión distinta) no debe dejar la pantalla en blanco
            if (storedTab)    activeTab     = (typeof tabSegura === 'function') ? tabSegura(storedTab) : storedTab;
            if (storedGroup)  selectedGroup = storedGroup;
            if (storedArea)   selectedArea  = storedArea;
            // FASE 6 — la búsqueda del catálogo ya NO se restaura al abrir la app.
            // Reaparecer con la lista filtrada por algo que se escribió ayer hacía
            // creer que faltaban productos (y hasta FASE 6 ese mismo texto filtraba
            // en silencio el conteo). Lo que se recuerda ahora son las búsquedas
            // recientes, que se ofrecen pero no se aplican solas.
            void storedSearch;

            const storedExpanded = safeGet('inventarioApp_expandedInventories', []);
            expandedInventories = new Set(Array.isArray(storedExpanded) ? storedExpanded : []);

            // ── Auditoría Física Ciega ────────────────────────────────────────
            const storedAuditoriaStatus = safeGet('inventarioApp_auditoriaStatus', estadoAreasVacio('pendiente'));
            if (storedAuditoriaStatus && typeof storedAuditoriaStatus === 'object') auditoriaStatus = storedAuditoriaStatus;
            const storedAuditoriaConteo = safeGet('inventarioApp_auditoriaConteo', {});
            if (storedAuditoriaConteo && typeof storedAuditoriaConteo === 'object') auditoriaConteo = storedAuditoriaConteo;
            const storedAuditoriaView = localStorage.getItem('inventarioApp_auditoriaView');
            if (storedAuditoriaView) auditoriaView = storedAuditoriaView;
            const storedAuditoriaArea = localStorage.getItem('inventarioApp_auditoriaAreaActiva');
            if (storedAuditoriaArea) auditoriaAreaActiva = storedAuditoriaArea || null;
            // BUG FIX: isAuditoriaMode no se restauraba al recargar la pagina.
            // Resultado: el modal guardaba en inventarioConteo en vez de auditoriaConteo
            // y la tarjeta mostraba 0 porque lee de auditoriaConteo. SOLUCION:
            // reconstruir isAuditoriaMode desde auditoriaView y auditoriaAreaActiva.
            isAuditoriaMode = (auditoriaView === 'counting' && !!auditoriaAreaActiva);

            // ── Restaurar conteos multiusuario desde localStorage ─────────────
            const rawCPU = safeGet('inventarioApp_auditoriaConteoPorUsuario', {}); // FIX-07: var→const
            if (rawCPU && typeof rawCPU === 'object') {
                auditoriaConteoPorUsuario = rawCPU;
            }

            // ── Restaurar auditoría aislada por usuario ────────────────────────
            const storedMyConteo = safeGet('inventarioApp_myAuditoriaConteo', {});
            if (storedMyConteo && typeof storedMyConteo === 'object') {
                // BUG-7 FIX: migrar conteos viejos sin _ts para que BUG-5 FIX funcione
                // con datos ya almacenados en localStorage antes de esta versión.
                const fallbackTs = Date.now();
                Object.keys(storedMyConteo).forEach(function(prodId) {
                    Object.keys(storedMyConteo[prodId] || {}).forEach(function(area) {
                        if (!storedMyConteo[prodId][area]._ts) {
                            storedMyConteo[prodId][area]._ts = fallbackTs;
                        }
                    });
                });
                myAuditoriaConteo = storedMyConteo;
            }
            const storedMyStatus = safeGet('inventarioApp_myAuditoriaStatus', estadoAreasVacio('pendiente'));
            if (storedMyStatus && typeof storedMyStatus === 'object') myAuditoriaStatus = storedMyStatus;
            // D — rastro de finalización de área
            const storedFinalizadas = safeGet('inventarioApp_myAuditoriaFinalizadas', {});
            if (storedFinalizadas && typeof storedFinalizadas === 'object') myAuditoriaFinalizadas = storedFinalizadas;
            const storedMyUnlocks = safeGet('inventarioApp_myAuditoriaUnlocks', {});
            if (storedMyUnlocks && typeof storedMyUnlocks === 'object') myAuditoriaUnlocks = storedMyUnlocks;
            const storedSessionId = localStorage.getItem('inventarioApp_auditoriaSessionId');
            // BUG-8 FIX: solo restaurar si es string real y no vacío.
            // '' significa sin sesión previa → mantener null para que subscribeAllUsersAuditoria
            // muestre todos los usuarios (primer arranque del admin).
            if (storedSessionId && storedSessionId.trim().length > 0) {
                _auditoriaSessionId = storedSessionId;
            }

            const parsedConteo = safeGet('inventarioApp_inventarioConteo', {});
            const migrated = {};
            Object.keys(parsedConteo).forEach(prodId => {
                const val = parsedConteo[prodId];
                if (!val || typeof val !== 'object') return; // skip invalid entries
                if (typeof val.enteras !== 'undefined' && val.almacen === undefined && val.barra1 === undefined && val.barra2 === undefined) {  // BUG-FIX M3: usar === undefined para no fallar cuando area vale 0
                    migrated[prodId] = { almacen: val };
                } else {
                    migrated[prodId] = val;
                }
            });
            inventarioConteo = migrated;

            // ── Cargar cola de sincronización ────────────────────────────────
            const rawQueue = safeGet('inventarioApp_syncQueue', []);
            _syncQueue = Array.isArray(rawQueue) ? rawQueue : [];

            // ── Cargar estado del ciclo de inventario ────────────────────────
            const storedCiclo = localStorage.getItem('inventarioApp_cicloEstado');
            if (storedCiclo && ['ABIERTO','EN_CAPTURA','FINALIZADO','CERRADO'].includes(storedCiclo)) {
                inventarioCicloEstado = storedCiclo;
            }
            const storedCicloInfo = safeGet('inventarioApp_cicloInfo', null);
            if (storedCicloInfo && typeof storedCicloInfo === 'object') {
                inventarioCicloInfo = storedCicloInfo;
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  SINCRONIZACIÓN CLOUD — Firebase Firestore
        // ══════════════════════════════════════════════════════════════════════

        // ══════════════════════════════════════════════════════════════════════
        //  FIX #3 — FUNCIONES DE CHUNK ELEVADAS AL SCOPE GLOBAL
        //  Antes estaban declaradas DENTRO de syncToCloud/_applyCloudData, lo que
        //  creaba un nuevo objeto función en cada llamada y abría una ventana de
        //  race condition si syncToCloud se invocaba concurrentemente (dos closures
        //  distintos capturando el mismo docRef con resultados indeterminados).
        //  Ahora son funciones puras a nivel de módulo que reciben docRef como arg.
        // ══════════════════════════════════════════════════════════════════════

        /**
         * Borra los chunks anteriores de una subcolección y escribe el array
         * dataArray dividido en documentos de MAX_CHUNK_SIZE ítems.
         * @param {firebase.firestore.DocumentReference} docRef  Referencia al doc principal
         * @param {string}  subcollName  Nombre de la subcolección ('ordersChunks', etc.)
         * @param {Array}   dataArray    Array completo a persistir en chunks
         */
        async function _writeChunkedSubcollection(docRef, subcollName, dataArray) {
            // FIX 12: guard para _db null — evita crash si Firebase no está configurado
            if (!_db || !docRef) return;
            if (!Array.isArray(dataArray)) dataArray = [];
            const MAX_CHUNK_SIZE = 80;
            const colRef = docRef.collection(subcollName);
            const totalChunks = Math.max(1, Math.ceil(dataArray.length / MAX_CHUNK_SIZE));

            // FIX BUG CRÍTICO: La estrategia anterior con prefijo "new_chunk_N" causaba
            // pérdida de datos. Al tener set(chunk_N) y delete(chunk_N) en el MISMO batch,
            // el SDK de Firestore aplica el delete al final → los datos quedaban borrados.
            //
            // ESTRATEGIA CORREGIDA (write-first sin colisión de docs):
            // 1. Escribir directamente los docs finales "chunk_N" (sobrescribe los viejos).
            //    Cualquier lector sigue viendo datos válidos en todo momento.
            // 2. En un segundo batch separado, borrar únicamente los docs "chunk_N" con
            //    índice ≥ totalChunks (excess) y cualquier residuo "new_chunk_N" de ejecuciones
            //    anteriores con la lógica rota.
            const writeBatch = _db.batch();
            for (let i = 0; i < totalChunks; i++) {
                const chunk    = dataArray.slice(i * MAX_CHUNK_SIZE, (i + 1) * MAX_CHUNK_SIZE);
                const chunkRef = colRef.doc('chunk_' + i);
                writeBatch.set(chunkRef, {
                    items:       chunk,
                    chunkIndex:  i,
                    totalChunks: totalChunks,
                    _updatedAt:  Date.now()
                });
            }
            await writeBatch.commit();

            // FASE 7 (S1) — Los fragmentos sobrantes (índice ≥ totalChunks, o
            // residuos "new_*" de la versión vieja) YA NO los borra cualquier
            // dispositivo: las reglas reservan el borrado a administración.
            // No hace falta borrarlos para que desaparezcan: la lectura
            // (_readChunkedSubcollection) solo toma chunk_0 … chunk_{T-1},
            // con T = totalChunks de chunk_0, que se reescribe en CADA
            // escritura. El admin los limpia cuando le toca sincronizar.
            //
            // La limpieza es de mejor esfuerzo: si falla (sin permiso, sin
            // red), la sincronización NO se da por fallida, porque los datos
            // ya quedaron escritos en el primer lote.
            if (typeof isAdmin === 'function' && isAdmin()) {
                try {
                    const existingSnap = await colRef.get();
                    const toDelete = [];
                    existingSnap.forEach(d => {
                        if (d.id.startsWith('new_')) {
                            toDelete.push(d.ref);
                        } else {
                            const idx = parseInt(d.id.replace('chunk_', ''), 10);
                            if (isNaN(idx) || idx >= totalChunks) toDelete.push(d.ref);
                        }
                    });
                    if (toDelete.length > 0) {
                        const delBatch = _db.batch();
                        toDelete.forEach(ref => delBatch.delete(ref));
                        await delBatch.commit();
                    }
                } catch (e) {
                    console.warn('[Firebase][Chunk] Limpieza de fragmentos sobrantes pospuesta:', e && (e.code || e.message));
                }
            }

            console.info('[Firebase][Chunk] ' + subcollName + ' → ' + totalChunks + ' chunk(s) escritos correctamente.');
        }

        // ══════════════════════════════════════════════════════════════════════
        //  _escribirSnapshotEnBatch(batch, docRef, registros)
        //  PASO PREVIO A FASE 3 — defecto H-1
        //  ────────────────────────────────────────────────────────────────────
        //  El snapshot del Inventario Físico NO puede usar
        //  _writeChunkedSubcollection(). Esa función sirve a ordersChunks e
        //  inventoriesChunks, donde sobrescribir es legítimo, y hace dos cosas
        //  que en snapshotChunks son ilegales: set() sobre documentos que ya
        //  existen (en Firestore eso es un 'update', prohibido por
        //  firestore.rules) y un segundo batch de borrado (también prohibido).
        //
        //  El resultado era un defecto silencioso y grave: si el cierre fallaba
        //  a mitad, el comentario del código afirmaba que reintentar era
        //  seguro, y NO lo era. El reintento chocaba con permission-denied y el
        //  inventario quedaba atascado —ni cerrado ni reabrible— con un
        //  snapshot parcial.
        //
        //  Esta función no escribe: AÑADE las operaciones a un batch que
        //  construye quien llama, para que los fragmentos y el cambio de estado
        //  a CERRADO viajen en una sola operación atómica. Así un fallo no deja
        //  nada escrito y el reintento parte siempre de cero.
        //
        //  Solo crea. Nunca borra, nunca sobrescribe.
        // ══════════════════════════════════════════════════════════════════════
        const SNAPSHOT_CHUNK_SIZE = 80;   // mismo tamaño que el resto del sistema
        const SNAPSHOT_MAX_OPS    = 450;  // margen bajo el límite de 500 de Firestore

        function _escribirSnapshotEnBatch(batch, docRef, registros) {
            if (!_db || !docRef || !batch) return { ok: false, motivo: 'sin_referencia' };
            if (!Array.isArray(registros)) registros = [];

            const colRef      = docRef.collection('snapshotChunks');
            const totalChunks = Math.max(1, Math.ceil(registros.length / SNAPSHOT_CHUNK_SIZE));

            // El batch lleva además el update del inventario a CERRADO, por eso
            // se reserva una operación. Con 424 productos salen 6 fragmentos;
            // el margen alcanza para unas 36.000 filas de snapshot. Si alguna
            // vez se superara, es mejor fallar aquí con un motivo claro que
            // recibir un error opaco de Firestore a mitad del cierre.
            if (totalChunks + 1 > SNAPSHOT_MAX_OPS) {
                return { ok: false, motivo: 'demasiados_fragmentos', totalChunks: totalChunks };
            }

            for (let i = 0; i < totalChunks; i++) {
                const chunk = registros.slice(i * SNAPSHOT_CHUNK_SIZE, (i + 1) * SNAPSHOT_CHUNK_SIZE);
                batch.set(colRef.doc('chunk_' + i), {
                    items:       chunk,
                    chunkIndex:  i,
                    totalChunks: totalChunks,
                    _updatedAt:  Date.now()
                });
            }
            return { ok: true, totalChunks: totalChunks, totalRegistros: registros.length };
        }

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 4 — COMPRAS: contador, batch por folio, último costo
        //  ────────────────────────────────────────────────────────────────────
        //  compras/{compraId} y movimientos/{movId} viven a nivel RAÍZ de
        //  Firestore (no bajo inventarioApp/{FIRESTORE_DOC_ID}): no son datos
        //  por sucursal, son el libro único del negocio. contadores/compras y
        //  costos/ultimos siguen el mismo criterio — ver firestore.rules y
        //  claude/fase4-diseno-compras-2026-09-20.md §2.1.
        // ══════════════════════════════════════════════════════════════════════
        const COMPRA_MAX_OPS = 450; // mismo margen que SNAPSHOT_MAX_OPS

        /**
         * _obtenerSiguienteFolioCompra()
         * Solo para captura MANUAL: un folio interno correlativo cuando no hay
         * uno de SAP que copiar. La importación de Excel nunca la usa — ese
         * folio ya viene en el archivo. Mismo patrón que
         * _obtenerSiguienteNumeroInventario (js/45-inventario-datos.js:493):
         * runTransaction() hace que dos capturas casi simultáneas nunca
         * reciban el mismo número.
         */
        async function _obtenerSiguienteFolioCompra() {
            const contadorRef = _db.collection('contadores').doc('compras');
            return _db.runTransaction(async function(tx) {
                const snap = await tx.get(contadorRef);
                const anterior = (snap.exists && typeof snap.data().ultimoNumero === 'number')
                    ? snap.data().ultimoNumero : 0;
                const nuevo = anterior + 1;
                tx.set(contadorRef, { ultimoNumero: nuevo }, { merge: true });
                return nuevo;
            });
        }

        /**
         * _escribirCompraEnBatch(batch, compra, asientos)
         * Solo AÑADE operaciones al batch que arma quien llama — nunca hace
         * commit. Mismo contrato que _escribirSnapshotEnBatch: si el batch
         * falla, no queda nada escrito a medias, y reintentar es seguro porque
         * el id de la compra y el de cada asiento son deterministas — el
         * servidor rechaza los que ya existen (firestore.rules, "compras" y
         * "movimientos": create sin update ni delete).
         */
        function _escribirCompraEnBatch(batch, compra, asientos) {
            if (!_db || !batch || !compra || !compra.compraId) {
                return { ok: false, motivo: 'sin_referencia' };
            }
            if (!Array.isArray(asientos)) asientos = [];

            const totalOps = 1 + asientos.length; // el documento de compra + un asiento por línea
            if (totalOps > COMPRA_MAX_OPS) {
                return { ok: false, motivo: 'demasiadas_lineas', totalOps: totalOps };
            }

            batch.set(_db.collection('compras').doc(compra.compraId), compra);
            asientos.forEach(function(asiento) {
                batch.set(_db.collection('movimientos').doc(asiento.movId), asiento);
            });

            return { ok: true, totalOps: totalOps };
        }

        /**
         * _actualizarUltimosCostos(mapa)
         * Una sola escritura con merge sobre costos/ultimos — nunca reescribe
         * el catálogo (§2.5 del diseño de FASE 4). `mapa` es
         * { productoId: { costo, fecha, folio, compraId } }; con merge, cada
         * importación solo toca los productos que trajo, sin pisar el resto
         * (Firestore hace merge recursivo de mapas anidados con set(...,{merge:true})).
         */
        async function _actualizarUltimosCostos(mapa) {
            if (!_db || !mapa || typeof mapa !== 'object') return;
            const claves = Object.keys(mapa);
            if (claves.length === 0) return;
            const datos = {};
            claves.forEach(function(pid) { datos[pid] = mapa[pid]; });
            await _db.collection('costos').doc('ultimos').set({ productos: datos }, { merge: true });
            costosUltimos = Object.assign({}, costosUltimos, datos);
        }

        /**
         * Lee todos los chunks de una subcolección y reconstruye el array original
         * ordenado por chunkIndex.
         * @param {firebase.firestore.DocumentReference} docRef
         * @param {string} subcollName
         * @returns {Promise<Array>}
         */
        async function _readChunkedSubcollection(docRef, subcollName) {
            if (!docRef) return [];
            try {
                const snap = await docRef.collection(subcollName).orderBy('chunkIndex').get();
                if (snap.empty) return [];
                // FASE 7 (S1) — solo cuentan chunk_0 … chunk_{T-1}, donde T es
                // el totalChunks que dejó la ÚLTIMA escritura en chunk_0 (se
                // reescribe siempre). Antes se leía todo lo que hubiera: un
                // fragmento sobrante no borrado devolvía pedidos o conteos ya
                // eliminados. Ahora que solo el admin borra, esta es la única
                // garantía de que un sobrante no resucita nada.
                let total = null;
                snap.forEach(d => {
                    if (d.id === 'chunk_0' && Number.isInteger(d.data().totalChunks)) total = d.data().totalChunks;
                });
                const result = [];
                snap.forEach(d => {
                    const data = d.data();
                    if (!/^chunk_\d+$/.test(d.id)) return;                      // residuos new_*
                    if (d.id !== 'chunk_' + data.chunkIndex) return;             // id y contenido deben coincidir
                    if (total !== null && !(data.chunkIndex < total)) return;    // sobrante de una escritura anterior
                    const items = data.items;
                    // v5.48 (auditoría C-1): cualquier cuenta activa puede escribir estos
                    // fragmentos y Rules no valida el contenido de una lista; un elemento
                    // con un id que trae sintaxis se descarta al leer (ver datoNubeSeguro).
                    if (Array.isArray(items)) items.forEach(item => {
                        if (typeof datoNubeSeguro === 'function' && !datoNubeSeguro(item)) {
                            console.warn('[Seguridad] Elemento descartado de', subcollName, '(id no permitido).');
                            return;
                        }
                        result.push(item);
                    });
                });
                return result;
            } catch (e) {
                console.warn('[Firebase][Chunk] Error leyendo', subcollName, ':', e);
                return [];
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  CONTEO POR PRODUCTO — MIGRACIÓN MÍNIMA PARA CONCURRENCIA SEGURA
        //  ────────────────────────────────────────────────────────────────────
        //  Esquema nuevo:  stockAreas/{area}/productos/{productId}
        //                  { enteras, abiertas, version, actualizadoPor, ts }
        //
        //  Sustituye la escritura de snapshot completo por área (un solo
        //  documento con TODOS los productos, sobrescrito entero en cada sync)
        //  por una escritura atómica de UN producto a la vez, protegida con
        //  optimistic locking (campo `version`). Dos usuarios contando
        //  productos distintos en la misma área ya no compiten por el mismo
        //  documento; dos usuarios contando el MISMO producto casi al mismo
        //  tiempo son detectados y ninguno sobrescribe al otro en silencio.
        //
        //  No se usa runTransaction() a propósito: obliga a un viaje de ida y
        //  vuelta al servidor antes de poder escribir, y en la bodega del bar
        //  la señal se cae a media cuenta. En su lugar, cada escritura declara
        //  la versión que espera sobrescribir, y firestore.rules la rechaza si
        //  ya no coincide con la real.
        //
        //  D — CORRECCIÓN: aquí decía que los conteos quedaban "en cola del
        //  propio SDK de Firestore" al estar sin señal. Era falso por dos
        //  razones, y la segunda es la importante:
        //
        //    1. syncConteoProductoAtomico() cortaba por navigator.onLine
        //       ANTES de llamar a set(), así que el SDK nunca veía la
        //       escritura y su cola no llegaba a usarse nunca.
        //    2. Aunque se hubiera dejado pasar, apoyarse en esa cola sería
        //       incorrecto con bloqueo optimista. La versión que la escritura
        //       declara se fija en el momento de encolarla, pero solo se
        //       verifica al vaciarse, minutos u horas después. Si alguien más
        //       contó ese producto entretanto, la escritura sale rechazada y
        //       el SDK la descarta sin avisar: pérdida silenciosa, que es
        //       justo lo que este módulo existe para evitar.
        //
        //  La versión tiene que leerse en el momento de escribir, no en el de
        //  encolar. Por eso el corte por falta de señal se conserva, y lo que
        //  se añade es un registro propio de pendientes (_outboxConteo, abajo)
        //  que reintenta con lectura de versión fresca al volver la conexión.
        // ══════════════════════════════════════════════════════════════════════

        // Caché en memoria de la última versión conocida por producto+área.
        // Deliberadamente NO se persiste entre sesiones (se recarga sola la
        // primera vez que se toca cada producto) para mantener esta
        // migración mínima — ver _leerConteoProducto().
        let _versionesConteoProducto = {};
        let _conteoProductoSyncTimers = {};

        function _claveVersionProducto(productId, area) {
            return productId + '|' + area;
        }

        // ══════════════════════════════════════════════════════════════════════
        //  D · DEFECTO CRÍTICO — EL CONTEO SIN SEÑAL NUNCA LLEGABA A LA NUBE
        //  ────────────────────────────────────────────────────────────────────
        //  Lo que pasaba en la barra: el bartender cuenta en la bodega, donde
        //  no hay señal. La app le dice "Guardado en el dispositivo — subiendo".
        //  El conteo entra en localStorage y ahí se queda. No había nada que
        //  lo reintentara: el corte por navigator.onLine devolvía 'offline' y
        //  el resultado se anunciaba al usuario, pero la clave no quedaba
        //  anotada en ningún sitio. Si además otro aparato sincronizaba
        //  mientras tanto, al reconectar _applyCloudData reemplazaba
        //  inventarioConteo entero y el conteo desaparecía sin dejar rastro.
        //
        //  Lo único que existía era un rescate parcial: al CERRAR la pestaña,
        //  las claves de los debounce que no habían alcanzado a dispararse se
        //  anotaban en localStorage. Solo cubría ese caso, y solo si el
        //  usuario cerraba la pestaña en vez de perder la señal.
        //
        //  _outboxConteo generaliza ese rescate: una clave `productId|area`
        //  entra ANTES de intentar subir y solo sale cuando el servidor
        //  confirma. Sobrevive al cierre de la app, a quedarse sin batería y
        //  a perder la señal. Se vacía al arrancar, al volver la conexión y
        //  en el sync periódico, releyendo la versión real cada vez.
        //
        //  El dato en sí nunca dependió de esto: ya estaba a salvo en
        //  localStorage/IndexedDB. Lo que faltaba era que alguien se acordara
        //  de volver a intentarlo.
        // ══════════════════════════════════════════════════════════════════════

        const _OUTBOX_CONTEO_KEY = 'inventarioApp_conteoPendiente';
        // Clave del rescate anterior (solo beforeunload). Se lee una vez al
        // arrancar para no perder lo que dejó la versión vieja, y se borra.
        const _OUTBOX_CONTEO_KEY_LEGACY = 'inventarioApp_conteoProductoPendiente';

        // { 'productId|area': { ts, base } }
        //   ts   — cuándo se anotó, para poder informar al usuario.
        //   base — la versión del servidor que este dispositivo creía vigente
        //          cuando guardó el conteo, o null si nunca la supo.
        //
        //  `base` es lo que impide que un reintento pise el trabajo de otro.
        //  Sin ella, un conteo hecho sin señal a las 6 de la tarde se subiría
        //  al reconectar leyendo la versión de ese momento y escribiendo la
        //  siguiente — borrando en silencio lo que otro bartender contó a las
        //  7. Con ella, el reintento compara: si el servidor sigue donde lo
        //  dejamos, sube; si se movió, no sube nada y registra un conflicto.
        let _outboxConteo = {};

        function _outboxGuardar() {
            try {
                localStorage.setItem(_OUTBOX_CONTEO_KEY, JSON.stringify(_outboxConteo));
            } catch (_) { /* cuota llena: el dato sigue en inventarioConteo */ }
        }

        function _outboxCargar() {
            try {
                const crudo = localStorage.getItem(_OUTBOX_CONTEO_KEY);
                const leido = crudo ? JSON.parse(crudo) : null;
                if (leido && typeof leido === 'object' && !Array.isArray(leido)) {
                    // Se normaliza por si viene de una versión que guardaba
                    // solo el timestamp: sin `base` conocida, el reintento
                    // será conservador y pedirá confirmación ante cualquier
                    // duda, que es el lado correcto en el que equivocarse.
                    Object.keys(leido).forEach(function(clave) {
                        const v = leido[clave];
                        _outboxConteo[clave] = (v && typeof v === 'object')
                            ? { ts: v.ts || Date.now(), base: (typeof v.base === 'number' ? v.base : null) }
                            : { ts: (typeof v === 'number' ? v : Date.now()), base: null };
                    });
                }
            } catch (_) { _outboxConteo = {}; }

            // Migración de la clave anterior, que guardaba un array de claves.
            try {
                const viejo = localStorage.getItem(_OUTBOX_CONTEO_KEY_LEGACY);
                if (viejo) {
                    const claves = JSON.parse(viejo);
                    if (Array.isArray(claves)) {
                        claves.forEach(function(clave) {
                            if (typeof clave === 'string' && clave.indexOf('|') > 0 &&
                                !(clave in _outboxConteo)) {
                                _outboxConteo[clave] = { ts: Date.now(), base: null };
                            }
                        });
                    }
                    localStorage.removeItem(_OUTBOX_CONTEO_KEY_LEGACY);
                    _outboxGuardar();
                }
            } catch (_) {}

            return _outboxConteo;
        }

        function _outboxAnotar(productId, area) {
            const clave = _claveVersionProducto(productId, area);
            if (!(clave in _outboxConteo)) {
                const base = (clave in _versionesConteoProducto)
                    ? _versionesConteoProducto[clave]
                    : null;
                _outboxConteo[clave] = { ts: Date.now(), base: base };
                _outboxGuardar();
            }
            return clave;
        }

        function _outboxQuitar(productId, area) {
            const clave = _claveVersionProducto(productId, area);
            if (clave in _outboxConteo) {
                delete _outboxConteo[clave];
                _outboxGuardar();
            }
        }

        function _outboxTienePendiente(productId, area) {
            return _claveVersionProducto(productId, area) in _outboxConteo;
        }

        function _outboxPendientes() {
            return Object.keys(_outboxConteo);
        }

        /**
         * drenarConteosPendientes()
         * ─────────────────────────
         * Reintenta contra el servidor todos los conteos anotados como
         * pendientes, leyendo la versión real de cada uno en el momento (no
         * la que tenía cuando se guardó). Se llama al arrancar, al volver la
         * conexión y en el sync periódico.
         *
         * No reintenta lo que ya no existe en el conteo local: si el producto
         * se borró o el conteo se revirtió al valor del servidor, la clave se
         * descarta en vez de resucitar un valor que el usuario ya no tiene.
         *
         * Y no sube nada a ciegas: antes de escribir comprueba que el
         * documento del servidor siga en la versión que este dispositivo
         * esperaba. Si se movió, alguien más contó ese producto mientras
         * tanto y el reintento se convierte en conflicto, no en sobrescritura.
         */
        async function drenarConteosPendientes() {
            if (!_db || !navigator.onLine) return { intentados: 0, confirmados: 0, conflictos: 0 };

            const claves = _outboxPendientes();
            if (claves.length === 0) return { intentados: 0, confirmados: 0, conflictos: 0 };

            console.info('[ConteoProducto] Reintentando', claves.length, 'conteo(s) pendiente(s)…');

            let confirmados = 0;
            let conflictos  = 0;

            for (const clave of claves) {
                const corte = clave.indexOf('|');
                if (corte <= 0) { delete _outboxConteo[clave]; continue; }
                const pid  = clave.slice(0, corte);
                const area = clave.slice(corte + 1);

                const valor = inventarioConteo[pid] && inventarioConteo[pid][area];
                if (!valor || typeof valor.enteras === 'undefined') {
                    // Ya no hay valor local que subir: la clave sobra.
                    delete _outboxConteo[clave];
                    continue;
                }

                const anotacion = _outboxConteo[clave] || { base: null };
                const remoto    = await _leerConteoProducto(pid, area);
                const versionServidor = remoto ? (remoto.version || 0) : 0;

                // ¿Se movió el servidor desde que guardamos sin señal?
                //   base null  → nunca supimos la versión. Solo es seguro si
                //                el producto sigue sin contar por nadie.
                //   base n     → seguro solo si el servidor sigue en n.
                const baseEsperada = (typeof anotacion.base === 'number') ? anotacion.base : 0;
                const servidorIntacto = (versionServidor === baseEsperada);

                if (!servidorIntacto) {
                    // Otro dispositivo contó este producto mientras este no
                    // tenía señal. Subir ahora borraría ese conteo. Se deja
                    // constancia y se saca de pendientes: lo resuelve una
                    // persona, no un reintento automático.
                    console.warn('[ConteoProducto] Conflicto al reintentar', pid, area,
                        '— esperaba v' + baseEsperada + ', el servidor va en v' + versionServidor);
                    delete _outboxConteo[clave];
                    conflictos++;
                    await _registrarConflictoVersion(pid, area, baseEsperada,
                        valor.enteras, valor.abiertas || []);
                    continue;
                }

                // El servidor sigue donde lo dejamos: se puede subir con la
                // versión correcta, sin adivinar.
                _versionesConteoProducto[clave] = versionServidor;
                const res = await syncConteoProductoAtomico(
                    pid, area, valor.enteras, valor.abiertas || []);
                if (res && res.ok) confirmados++;
            }
            _outboxGuardar();

            if (confirmados > 0) {
                console.info('[ConteoProducto]', confirmados, 'conteo(s) confirmado(s) al reconectar.');
                if (typeof syncStockByAreaFromConteo === 'function') syncStockByAreaFromConteo();
                if (typeof showNotification === 'function') {
                    showNotification('✅ ' + confirmados +
                        ' conteo(s) que estaban sin subir ya llegaron a la nube.');
                }
            }
            if (typeof updateCloudSyncBadge === 'function') {
                updateCloudSyncBadge(_outboxPendientes().length > 0 ? 'pending' : 'ok');
            }
            return { intentados: claves.length, confirmados: confirmados, conflictos: conflictos };
        }

        /**
         * _esErrorDeRed(err)
         * ──────────────────
         * Distingue "el servidor me rechazó" de "no pude hablar con el
         * servidor". Antes todo error caía en el mismo saco y se anunciaba
         * como conflicto de versión, así que un corte de red producía el
         * mensaje "alguien más actualizó este producto" — falso, y además
         * ensuciaba el registro de conflictos con ruido.
         *
         * La diferencia importa para el reintento: un rechazo por versión NO
         * se debe reintentar solo (reintentarlo pisaría el conteo del otro),
         * pero un fallo de red SÍ.
         */
        function _esErrorDeRed(err) {
            const codigo = err && (err.code || err.name || '');
            return codigo === 'unavailable'
                || codigo === 'deadline-exceeded'
                || codigo === 'internal'
                || codigo === 'resource-exhausted'
                || codigo === 'cancelled'
                || codigo === 'aborted';
        }

        // F1 — DEFECTO CRÍTICO 1: las tres funciones de abajo usaban una
        // variable `docRef` que NO existe en este ámbito. Las únicas
        // declaraciones de ese nombre en todo el proyecto son `const` locales
        // DENTRO de otras funciones (_flushSyncQueueToFirestore,
        // subscribeMainDoc, etc.), así que aquí resolvía a un identificador
        // libre y lanzaba ReferenceError antes de intentar escribir nada.
        //
        // Consecuencia real, verificada ejecutando la función: cada conteo
        // guardado desde la pestaña Inicio se quedaba en el dispositivo y el
        // usuario veía "no se pudo subir — se reintentará". El reintento
        // fallaba por lo mismo. El bug es anterior a la partición en 17
        // archivos (ya estaba en el commit 0283ddd).
        //
        // Se corrige con un ayudante explícito en vez de declarar otra global:
        // una global más sería una cuarta forma de nombrar lo mismo, y el
        // origen del fallo fue justamente esa ambigüedad. Devuelve null si
        // todavía no hay conexión a la base, que es la condición que las tres
        // funciones ya comprobaban.
        function _docPrincipal() {
            if (!_db) return null;
            return _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID);
        }

        // Lee el documento actual de un producto/área directo de Firestore.
        // Devuelve null si nunca se ha escrito (primer conteo de ese producto
        // en esa área, desde ningún dispositivo).
        async function _leerConteoProducto(productId, area) {
            const docRef = _docPrincipal();
            if (!_db || !docRef) return null;
            try {
                const snap = await docRef.collection('stockAreas').doc(area)
                    .collection('productos').doc(productId).get();
                return snap.exists ? snap.data() : null;
            } catch (e) {
                console.warn('[ConteoProducto] Error leyendo', productId, area, e);
                return null;
            }
        }

        /**
         * syncConteoProductoAtomico(productId, area, enteras, abiertas)
         * ───────────────────────────────────────────────────────────
         * Escritura atómica de UN producto en UNA área, con optimistic
         * locking. Es la única forma correcta de sincronizar un conteo
         * regular hacia Firestore — reemplaza al bloque `areaWrites` que
         * syncToCloud() usaba antes (snapshot completo del área, sin
         * protección alguna ante escritura concurrente).
         *
         * Devuelve { ok: true, version } en éxito, o
         *          { ok: false, motivo, error? } si no se pudo confirmar.
         * Un `ok:false` NUNCA significa pérdida de datos: el valor ya vive
         * en localStorage/IndexedDB vía saveToLocalStorage() antes de que
         * esta función se invoque — solo significa que la nube todavía no
         * lo confirmó como autoritativo.
         */
        async function syncConteoProductoAtomico(productId, area, enteras, abiertas) {
            // D: la clave se anota ANTES de cualquier intento. Si la app se
            // cierra, se queda sin batería o pierde la señal a partir de aquí,
            // al volver se sabe que este conteo quedó sin confirmar.
            _outboxAnotar(productId, area);

            const docRef = _docPrincipal();
            if (!_db || !docRef) return { ok: false, motivo: 'sin_conexion_bd' };
            if (!navigator.onLine) {
                // Queda pendiente en el outbox; drenarConteosPendientes() lo
                // reintenta al volver la conexión, releyendo la versión real.
                return { ok: false, motivo: 'offline' };
            }

            const clave = _claveVersionProducto(productId, area);
            const ref = docRef.collection('stockAreas').doc(area)
                               .collection('productos').doc(productId);

            try {
                // Si esta sesión nunca tocó este producto/área, se pregunta
                // primero al servidor la versión real — evita adivinar
                // version:1 sobre un documento que ya existía y provocar un
                // rechazo evitable en el caso más común (primer conteo desde
                // ESTE dispositivo, aunque OTROS ya hayan contado antes).
                if (!(clave in _versionesConteoProducto)) {
                    const actual = await _leerConteoProducto(productId, area);
                    _versionesConteoProducto[clave] = actual ? (actual.version || 0) : 0;
                }

                const versionEsperada = _versionesConteoProducto[clave];
                const nuevaVersion    = versionEsperada + 1;

                await ref.set({
                    enteras:        enteras,
                    abiertas:       abiertas,
                    version:        nuevaVersion,
                    actualizadoPor: currentUserUid || 'anonymous',
                    ts:             firebase.firestore.FieldValue.serverTimestamp()
                });

                _versionesConteoProducto[clave] = nuevaVersion;
                // Confirmado por el servidor: es el único punto donde la
                // clave sale de pendientes.
                _outboxQuitar(productId, area);
                return { ok: true, version: nuevaVersion };

            } catch (err) {
                // D: antes cualquier error se anunciaba como conflicto de
                // versión, incluido un simple corte de red. Ahora se separan,
                // porque el reintento debe comportarse al revés en cada caso.
                if (_esErrorDeRed(err)) {
                    // No se pudo hablar con el servidor. El conteo sigue
                    // pendiente y se reintenta solo al recuperar la conexión.
                    console.warn('[ConteoProducto] Sin respuesta del servidor para', productId, area, err);
                    return { ok: false, motivo: 'offline', error: err };
                }

                // Rechazado por firestore.rules: la versión ya no coincide,
                // o sea que otro dispositivo contó este mismo producto. NO se
                // reintenta solo: reintentarlo pisaría el conteo del otro sin
                // que nadie lo decida. Sale de pendientes y queda registrado
                // como conflicto para que el jefe de barra lo resuelva.
                console.warn('[ConteoProducto] Escritura rechazada para', productId, area, err);
                _outboxQuitar(productId, area);
                await _registrarConflictoVersion(productId, area, _versionesConteoProducto[clave] || 0, enteras, abiertas);
                return { ok: false, motivo: 'conflicto_version', error: err };
            }
        }

        // ── Log de conflictos ───────────────────────────────────────────────
        // Reutiliza el mecanismo ya existente (_registrarConflictos: memoria +
        // localStorage + IDB + Firestore) para que verConflictos() y el resto
        // de la infraestructura de conflictos ya construida sigan funcionando
        // sin cambios sobre este nuevo tipo de conflicto.
        async function _registrarConflictoVersion(productId, area, versionEsperada, enterasLocal, abiertasLocal) {
            const remoto  = await _leerConteoProducto(productId, area);
            const product = products.find(function(p) { return p.id === productId; });

            _registrarConflictos([{
                tipo:          'version_mismatch',
                ts:            Date.now(),
                prodId:        productId,
                prodName:      product ? product.name : productId,
                area:          area,
                valorOriginal: versionEsperada,
                valorLocal:    enterasLocal,
                valorNube:     remoto ? remoto.enteras : null,
                usuarioLocal:  currentUserUid || 'local'
            }]);

            // Refrescar el caché con la versión real, para que el próximo
            // intento de guardado (manual o automático) parta de la base
            // correcta en vez de repetir el mismo rechazo.
            if (remoto) {
                _versionesConteoProducto[_claveVersionProducto(productId, area)] = remoto.version;
            }

            showNotification('⚠️ ' + (product ? product.name : productId) +
                ': alguien más actualizó este producto en ' + area +
                '. Tu valor no se guardó — revisa el conteo actual antes de reintentar.');
        }

        // ── Rollback simple ──────────────────────────────────────────────────
        // Descarta el valor local no confirmado y adopta el valor actual del
        // servidor para un producto/área específico. Es la acción que se
        // ofrece al usuario tras un conflicto de versión, y también sirve
        // como recuperación manual ante cualquier duda sobre el conteo local.
        async function revertirConteoProductoAServidor(productId, area) {
            const remoto = await _leerConteoProducto(productId, area);
            if (!remoto) {
                showNotification('No hay valor en el servidor todavía para ' + productId + ' — se conserva el local.');
                return false;
            }
            if (!inventarioConteo[productId]) inventarioConteo[productId] = {};
            inventarioConteo[productId][area] = { enteras: remoto.enteras, abiertas: remoto.abiertas || [] };
            _versionesConteoProducto[_claveVersionProducto(productId, area)] = remoto.version;
            syncStockByAreaFromConteo();
            saveToLocalStorage();
            renderTab();
            showNotification('Conteo de ' + productId + ' revertido al valor del servidor (v' + remoto.version + ').');
            return true;
        }

        // ── Migración de datos existentes ───────────────────────────────────
        // Traslada, una sola vez, el contenido de los documentos antiguos
        // stockAreas/{area} (un documento con TODOS los productos) hacia el
        // nuevo esquema stockAreas/{area}/productos/{productId}. Idempotente:
        // puede ejecutarse más de una vez sin duplicar ni corromper nada,
        // porque siempre escribe version:1 solo si el producto nuevo aún no
        // existe. Pensada para ejecutarse una vez, por un admin, desde la
        // consola (migrarStockAreasAProductos()), no automáticamente.
        async function migrarStockAreasAProductos() {
            const docRef = _docPrincipal();
            if (!_db || !docRef || !hasPermission('settings.update')) {
                console.warn('[Migración] Requiere permiso settings.update y conexión.');
                return { ok: false };
            }
            const areasConocidas = AREAS_CONTEO;
            let migrados = 0, yaExistian = 0, errores = 0;

            for (const area of areasConocidas) {
                const snapArea = await docRef.collection('stockAreas').doc(area).get();
                if (!snapArea.exists) continue;
                const data = snapArea.data();
                const colProductos = docRef.collection('stockAreas').doc(area).collection('productos');

                for (const prodId of Object.keys(data)) {
                    if (prodId.startsWith('_')) continue; // metadatos (_lastModified, etc.)
                    const valor = data[prodId];
                    if (!valor || typeof valor !== 'object') continue;
                    try {
                        const destino = colProductos.doc(prodId);
                        const yaExiste = await destino.get();
                        if (yaExiste.exists) { yaExistian++; continue; }
                        await destino.set({
                            enteras:        valor.enteras || 0,
                            abiertas:       valor.abiertas || [],
                            version:        1,
                            actualizadoPor: 'migracion',
                            ts:             firebase.firestore.FieldValue.serverTimestamp()
                        });
                        migrados++;
                    } catch (e) {
                        console.warn('[Migración] Error migrando', prodId, area, e);
                        errores++;
                    }
                }
            }
            console.info('[Migración] Completa — migrados:', migrados, 'ya existían:', yaExistian, 'errores:', errores);
            showNotification('Migración de conteo completa: ' + migrados + ' productos migrados.');
            return { ok: true, migrados: migrados, yaExistian: yaExistian, errores: errores };
        }

        /**
         * syncToCloud()
         * ─────────────
         * Sube el estado actual a Firestore usando SET (merge: false).
         * Estrategia de conflictos: "último-gana" basado en _lastModified.
         * Solo escribe si el timestamp local es ≥ al que ya está en la nube.
         *
         * Seguridades:
         *   • Semáforo _syncInProgress evita escrituras concurrentes
         *   • Si no hay _db o no hay conexión, marca _cloudSyncPending = true
         *     y espera al evento 'online' para reintentar
         *   • Reintentos con back-off exponencial (max 3 intentos)
         *
         * NOTA — MIGRACIÓN MÍNIMA DE CONCURRENCIA (ver bloque anterior):
         * esta función YA NO escribe el snapshot completo de stockAreas por
         * área. El conteo regular se sincroniza producto por producto, de
         * forma atómica, vía syncConteoProductoAtomico() — invocado
         * directamente desde saveInventarioModal(), no desde aquí.
         */
        // ════════════════════════════════════════════════════════
        //  M2a — SESIÓN DE FIREBASE RESUELTA
        //  ────────────────────────────────────────────────────
        //  Firebase Auth restaura la sesion desde IndexedDB de forma ASINCRONA.
        //  Hasta que eso termina, _auth.currentUser es null y las Rules rechazan
        //  cualquier lectura o escritura (request.auth == null). Medido en
        //  produccion el 2026-09-06: ~8 peticiones condenadas por arranque, mas
        //  tres reintentos con back-off (2+4+8 s) que ademas llenaban
        //  _syncErrorLog de permission-denied falsos, enterrando los errores
        //  reales. Nada de esto era un fallo de permisos: era una carrera.
        // ════════════════════════════════════════════════════════
        function _haySesionFirebase() {
            // window._auth y el _auth lexico son DOS enlaces distintos: el
            // primero es una copia hecha al inicializar Firebase. Hay que
            // comprobar y leer sobre la MISMA referencia o, si una de las dos
            // esta a null (Firebase no cargo), esto revienta.
            var a = window._auth || _auth;
            return !!(a && a.currentUser);
        }

        // Resuelve UNA sola vez, con el usuario restaurado o null. En cuanto
        // resuelve, vacia la sincronizacion que se haya quedado pendiente
        // durante la carrera — sin esperar al sync periodico de 3 minutos.
        const _esperarSesion = (function() {
            const p = new Promise(function(resolve) {
                const a = window._auth || _auth;   // misma referencia (ver arriba)
                if (!a || typeof a.onAuthStateChanged !== 'function') { resolve(null); return; }
                const cancelar = a.onAuthStateChanged(function(user) {
                    cancelar();
                    resolve(user || null);
                });
            });
            p.then(function(user) {
                if (user && _db && navigator.onLine && _cloudSyncPending) {
                    console.info('[Init] Sesion resuelta — vaciando sincronizacion pendiente.');
                    syncToCloud();
                }
            });
            return function() { return p; };
        })();

        async function syncToCloud(retryCount = 0) {
            if (!_db) return; // Firebase no configurado
            // M2a: sin sesion resuelta la escritura esta condenada. Se marca
            // pendiente y se vacia desde _esperarSesion, sin quemar el back-off.
            if (!_haySesionFirebase()) {
                _cloudSyncPending = true;
                updateCloudSyncBadge('pending');
                return;
            }
            if (!_syncEnabled) { _cloudSyncPending = true; updateCloudSyncBadge('pending'); return; } // sync desactivado
            if (_syncInProgress) return; // Ya hay una sincronización en curso
            if (!navigator.onLine) {
                _cloudSyncPending = true;
                updateCloudSyncBadge('pending');
                return;
            }

            _syncInProgress = true;
            updateCloudSyncBadge('syncing');

            try {
                const localTs = parseInt(localStorage.getItem('inventarioApp_lastModified') || '0', 10);

                // ── Verificar timestamp de la nube antes de escribir ───────────
                // Evita sobrescribir con datos más viejos si otro dispositivo
                // guardó algo más reciente mientras estábamos offline.
                const docRef = _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID);
                const snap = await docRef.get();

                if (snap.exists) {
                    const cloudTs = snap.data()._lastModified || 0;
                    if (cloudTs > localTs) {
                        // ── RESOLUCIÓN DE CONFLICTOS BASADA EN EVENTOS ────────────────
                        // ANTES: descargábamos la nube y descartábamos todos los cambios locales.
                        // AHORA: si hay eventos locales más nuevos que cloudTs, los preservamos.
                        //
                        // Algoritmo:
                        //   1) Identificar eventos locales con ts > cloudTs (cambios locales nuevos)
                        //   2) Descargar y aplicar datos de la nube
                        //   3) Re-aplicar sobre los datos descargados solo los eventos locales nuevos
                        //   4) Resultado: ambos conjuntos de cambios coexisten
                        const localEventsNewer = _syncQueue.filter(function(e) {
                            return (e.ts || 0) > cloudTs &&
                                   e.estado === 'pendiente' &&
                                   e.tipo === 'inventario' &&
                                   e.prodId && e.area;
                        });

                        console.info('[Firebase] Nube más reciente (cloudTs=' + cloudTs + ' > localTs=' + localTs + ').');
                        if (localEventsNewer.length > 0) {
                            console.info('[Firebase] Preservando ' + localEventsNewer.length +
                                ' evento(s) local(es) más nuevos que la nube → merge inteligente.');
                        }

                        // Aplicar datos de la nube
                        _syncInProgress = false;
                        await _applyCloudData(snap.data());

                        // Re-aplicar eventos locales más nuevos encima de los datos de la nube
                        if (localEventsNewer.length > 0) {
                            // ── CORRECCIÓN 2: Detección de conflictos entre usuarios ────────
                            // Un conflicto ocurre cuando dos usuarios modificaron el MISMO
                            // producto/área. Se detecta comparando los eventos locales contra
                            // los valores que llegaron de la nube.
                            const conflictos = [];
                            localEventsNewer.forEach(function(ev) {
                                const cloudConteo = snap.data().inventarioConteo;
                                // Verificar si la nube tiene un valor diferente al "antes" local
                                // Si es diferente, alguien más también modificó ese producto/área
                                const cloudVal = cloudConteo &&
                                                 cloudConteo[ev.prodId] &&
                                                 cloudConteo[ev.prodId][ev.area];
                                if (cloudVal && typeof cloudVal.enteras === 'number' &&
                                    cloudVal.enteras !== ev.valorAntes) {
                                    conflictos.push({
                                        prodId:       ev.prodId,
                                        prodName:     ev.prodName || ev.prodId,
                                        area:         ev.area,
                                        valorNubeTs:  cloudTs,
                                        valorNube:    cloudVal.enteras,
                                        valorLocal:   ev.valorDespues,
                                        valorOriginal:ev.valorAntes,
                                        usuarioLocal: ev.usuario || 'local',
                                        ts:           Date.now()
                                    });
                                }
                                // Aplicar el valor local (preservar trabajo local)
                                if (!inventarioConteo[ev.prodId]) inventarioConteo[ev.prodId] = {};
                                inventarioConteo[ev.prodId][ev.area] = {
                                    enteras:  ev.valorDespues,
                                    abiertas: ev.abiertas || [],
                                    _ts:      ev.ts
                                };
                            });

                            // Registrar conflictos detectados
                            if (conflictos.length > 0) {
                                _registrarConflictos(conflictos);
                            }

                            syncStockByAreaFromConteo();
                            saveToLocalStorage({ skipSyncTrigger: true });
                            setTimeout(function() { syncToCloud(); }, 2000);
                        }
                        return;
                    }
                }

                // ══════════════════════════════════════════════════════════════
                // FIX-CONCURRENCIA (BarInventory)
                // ──────────────────────────────────────────────────────────────
                // products/orders/inventories se escribían como el array LOCAL
                // completo, sobreescribiendo lo que otro dispositivo hubiera
                // agregado entre la última descarga y este momento (ej. dos
                // bartenders creando un pedido casi al mismo tiempo → el que
                // sincronizaba último borraba el pedido del otro). Se fusiona
                // por id con la versión más reciente conocida de la nube —
                // reutilizando el `snap` ya leído arriba, sin lecturas extra
                // para 'products'; para 'orders'/'inventories' se usa la misma
                // _readChunkedSubcollection ya empleada en _applyCloudData.
                // ══════════════════════════════════════════════════════════════
                const cloudDataForMerge = snap.exists ? snap.data() : null;
                const cloudProductsForMerge = (cloudDataForMerge && Array.isArray(cloudDataForMerge.products))
                    ? cloudDataForMerge.products : [];
                if (_purgaDeCatalogoVigente(cloudDataForMerge)) {
                    // D — el catálogo se vació en este dispositivo y la nube
                    // todavía no se ha enterado. Fusionar aquí devolvería los
                    // productos que no alcanzaron lápida (ver la nota larga en
                    // 20-persistencia.js). La purga sube tal cual y la nube
                    // queda vacía de verdad.
                    console.info('[Catalogo] Purga vigente — no se fusiona el catálogo de la nube.');
                } else {
                    products = _mergeArrayByIdPreferLocal(products, cloudProductsForMerge, _deletedProductIds);
                }

                try {
                    const cloudOrdersForMerge = cloudDataForMerge
                        ? (cloudDataForMerge._ordersInChunks
                            ? await _readChunkedSubcollection(docRef, 'ordersChunks')
                            : (cloudDataForMerge.orders || []))
                        : [];
                    orders = _mergeArrayByIdPreferLocal(orders, cloudOrdersForMerge, _deletedOrderIds);
                } catch (e) {
                    console.warn('[Sync] No se pudo fusionar orders con la nube antes de escribir, se usa versión local:', e);
                }
                try {
                    const cloudInventoriesForMerge = cloudDataForMerge
                        ? (cloudDataForMerge._inventoriesInChunks
                            ? await _readChunkedSubcollection(docRef, 'inventoriesChunks')
                            : (cloudDataForMerge.inventories || []))
                        : [];
                    inventories = _mergeArrayByIdPreferLocal(inventories, cloudInventoriesForMerge, _deletedInventoryIds);
                } catch (e) {
                    console.warn('[Sync] No se pudo fusionar inventories con la nube antes de escribir, se usa versión local:', e);
                }

                // ══════════════════════════════════════════════════════════════
                // FIX 1 — LÍMITE 1 MB EN FIRESTORE
                // ──────────────────────────────────────────────────────────────
                // Un documento Firestore tiene un límite estricto de 1 MiB.
                // Los arrays `orders` e `inventories` crecen indefinidamente con
                // el histórico de operaciones y son los responsables del colapso.
                //
                // Estrategia:
                //   • El documento principal solo almacena datos OPERATIVOS.
                //   • `orders` e `inventories` se escriben en subcolecciones
                //     independientes por chunks de MAX_CHUNK_SIZE ítems.
                //   • _writeChunkedSubcollection / _readChunkedSubcollection son
                //     funciones globales (FIX #3) que reciben docRef como argumento.
                // ══════════════════════════════════════════════════════════════

                // ── Preparar payload OPERATIVO (sin orders ni inventories) ─────
                // FASE 0 — S-1: el payload se divide en dos partes.
                //
                // Parte común: los campos que CUALQUIER dispositivo necesita
                // escribir en su sincronización normal. Coinciden exactamente
                // con la lista blanca _camposSyncNoAdmin() de firestore.rules;
                // si se agrega un campo aquí, hay que agregarlo también allá o
                // la escritura será rechazada.
                const payload = {
                    cart:              cart,
                    // inventarioConteo → en subcolección stockAreas (no en doc principal)
                    // auditoriaConteo → NO se persiste en Firestore porque es dato
                    //   CALCULADO en memoria a partir de allUsersAuditoria. Guardarlo
                    //   como canónico causaba corrupción al cargar en otro dispositivo.
                    selectedArea:      selectedArea,
                    _lastModified:     Date.now(), // FIX 10: timestamp actual, no el del LS
                    _syncedAt:         Date.now(),
                    _ordersInChunks:      true,
                    _inventoriesInChunks: true,
                    _conteoInSubcol:      true,
                    _lastWrittenBy:    currentUserUid || 'anonymous',
                    _lastWrittenRole:  currentUserRole || 'user'
                };
                // v5.33: solo viaja una pestaña que v5.32 conoce; si no, la CLAVE se omite (no undefined).
                // Con set(...,{merge:true}) omitir la clave conserva el valor previo del documento.
                const _tabNube = (typeof tabParaNube === 'function') ? tabParaNube(activeTab) : activeTab;
                if (_tabNube) payload.activeTab = _tabNube;

                // Parte de administrador: catálogo y estado global de auditoría.
                //
                // Antes se enviaban desde TODOS los dispositivos. Eso no solo
                // era el vector de la vulnerabilidad S-1: era además un bug de
                // datos real, porque un bartender con una copia local
                // desactualizada podía revertir un cambio hecho por el admin
                // (p. ej. devolver a 'completada' un área que el admin acababa
                // de reabrir). Ahora solo el admin los propaga.
                if (isAdmin()) {
                    payload.products        = products;
                    // FASE 12 — auditoriaStatus y _auditoriaSessionId YA NO viajan
                    // en esta sincronización general. Eran la COPIA LOCAL de
                    // este dispositivo: una laptop que se quedó en el inventario
                    // anterior regresaba el servidor a ese inventario y marcaba
                    // "completadas" las áreas del nuevo (reproducido en
                    // pruebas/prueba-folio-integracion.js, F4). Cada uno tiene
                    // ya su única escritura, atada a la sesión vigente:
                    //   · la sesión la anuncia el batch de
                    //     _adminIniciarSesionFirestore(), junto con su inventario;
                    //   · el estado de un área lo escriben auditoriaCerrarArea()
                    //     y reabrirArea(), campo por campo.
                    // El servidor además rechaza que la sesión cambie sin crear
                    // su inventario (firestore.rules, _cambioDeSesionValido).
                    // D — la marca de purga viaja con el catálogo. Sin ella,
                    // otro dispositivo con los 424 productos todavía en local
                    // los volvería a subir en su siguiente sincronización.
                    if (_catalogoPurgadoEn) payload._catalogoPurgadoEn = _catalogoPurgadoEn;
                    // R6: la definicion de areas viaja con el resto de lo global.
                    // Sin esto, el admin crea un area y los bartenders no la ven:
                    // contarian en tres areas mientras el panel espera cuatro.
                    if (typeof areasConteoDef !== 'undefined') payload.areasConteo = areasConteoDef;
                }

                // MIGRACIÓN MÍNIMA DE CONCURRENCIA: el conteo por producto/área
                // (stockAreas/{area}/productos/{id}) YA NO se sincroniza aquí.
                // Se escribe de forma atómica y versionada, producto por
                // producto, desde syncConteoProductoAtomico() — invocada
                // directamente al guardar cada conteo en saveInventarioModal().
                // Escribir aquí un snapshot completo por área (como antes)
                // reintroduciría exactamente el riesgo que esta migración
                // elimina: dos usuarios contando productos distintos en la
                // misma área podían sobrescribirse el uno al otro.

                // Escritura paralela: doc principal + subcolecciones históricas
                // merge:true en docRef.set() evita sobrescribir campos de otros dispositivos
                await Promise.all([
                    docRef.set(payload, { merge: true }),
                    _writeChunkedSubcollection(docRef, 'ordersChunks', orders),
                    _writeChunkedSubcollection(docRef, 'inventoriesChunks', inventories)
                ]);

                _cloudSyncPending = false;
                _lastCloudSync    = Date.now();
                _syncInProgress   = false;
                updateCloudSyncBadge('ok');
                console.info('[Firebase] Sincronizado ✓ (' + new Date(_lastCloudSync).toLocaleTimeString() + ')');

                // Subir eventos pendientes de la cola de sincronización a Firestore
                _flushSyncQueueToFirestore().catch(function(e) {
                    console.warn('[SyncQueue] Error al subir cola:', e);
                });

            } catch (err) {
                _syncInProgress = false;
                _logSyncError('syncToCloud', err.message || String(err), err.code || '');
                console.error('[Firebase] Error en syncToCloud:', err);

                // Back-off exponencial: 2s, 4s, 8s
                // FIX-7: Marcar pendiente para que el sync periódico lo reintente
        if (retryCount < 3) {
            const delay = Math.pow(2, retryCount + 1) * 1000;
            _cloudSyncPending = true;
            console.info('[Firebase] Reintentando en ' + (delay/1000) + 's… (intento ' + (retryCount + 1) + '/3)');
            setTimeout(() => syncToCloud(retryCount + 1), delay);
        } else {
                    _cloudSyncPending = true;
                    updateCloudSyncBadge('error');
                    showNotification('☁️ Sin sync — se guardó localmente');
                }
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 8C — RETIRO DE conteoAreas (escritura heredada)
        // ══════════════════════════════════════════════════════════════════════
        // Hasta el 26/09/2026 vivían aquí syncConteoAtomicoPorArea(area) y
        // _cargarYAgeregarConteos(area): escribían y releían
        // inventarioApp/{doc}/conteoAreas/{area}/dispositivos/{deviceId},
        // un conteo por-DISPOSITIVO con FieldValue.increment().
        //
        // Por qué ya sobraban (evidencia, no suposición):
        //  1. El único consumidor del VALOR agregado que ofrecían
        //     (auditoriaConteo) es hoy subscribeAllUsersAuditoria() →
        //     _recalcAdminAggregatedConteo() (js/45-inventario-datos.js), un
        //     listener en vivo sobre userAuditoria/{uid} con lógica de
        //     prioridad admin — estrictamente más nuevo, más fino (por
        //     usuario, no por dispositivo) y más frecuente que el de
        //     conteoAreas. El reporte ya no leía conteoAreas desde FASE 8
        //     (§5 del informe de cierre): esta es la escritura, no ya el
        //     único consumidor que quedaba.
        //  2. Lo único que _cargarYAgeregarConteos aportaba y
        //     _recalcAdminAggregatedConteo NO cubría era la bandera
        //     alerta_conflicto de una botella abierta divergente. Se
        //     preserva esa detección — ver _hayConflicto en
        //     _recalcAdminAggregatedConteo, que ahora también compara
        //     `abiertas`, no solo `enteras` — y la UI (85/80) se cambia de
        //     `alerta_conflicto` a `_hayConflicto` en el mismo commit para
        //     no perder el aviso ni un ciclo.
        //
        // conteoMultiUsuario (syncConteoPorUsuarioToFirestore, en
        // js/10-multiusuario.js) es OTRO sistema legacy, independiente de
        // este, y sigue activo: no forma parte de este retiro.
        async function resetConteoMultiUsuarioEnFirestore() {
            // FIX-PROP-2 (CRÍTICO, mismo patrón que _adminIniciarSesionFirestore):
            // esta función se llama justo después, en la misma secuencia de
            // auditoriaResetear(). Si también traga sus errores, el admin ve
            // "✅" aunque conteoMultiUsuario —de donde lee
            // renderAuditComparePanel()— quede con datos del ciclo anterior
            // sin que nadie se entere.
            if (!_db) return;
            if (!navigator.onLine) {
                throw new Error('sin_conexion: no se puede resetear conteoMultiUsuario offline');
            }
            const AREAS = AREAS_CONTEO;
            const batch = _db.batch();

            for (const area of AREAS) {
                batch.delete(_db
                    .collection('inventarioApp')
                    .doc(FIRESTORE_DOC_ID)
                    .collection('conteoMultiUsuario')
                    .doc(area)
                );
            }

            // BUG-11 FIX (preservado): los datos de área en conteoMultiUsuario
            // son documentos planos sin subcolección, así que borrar el doc
            // es suficiente — verificado.
            await batch.commit();
            console.info('[MultiUser] conteoMultiUsuario eliminado ✓');
            // Sin try/catch — el error se propaga a auditoriaResetear().
        }

        // ══════════════════════════════════════════════════════════════════════
        //  MÓDULO: AUDITORÍA AISLADA POR USUARIO
        //  Firestore path: inventarioApp/{docId}/userAuditoria/{uid}
        // ══════════════════════════════════════════════════════════════════════

        // FIX BUG 2: Flag de sincronización pendiente para conteos de auditoría.
        // Si syncMyAuditoriaToFirestore falla, se marca true y se reintenta
        // automáticamente cuando el dispositivo recupere conexión.
        let _auditSyncPending = false;

        /** Guarda el conteo propio del usuario en Firestore (solo escribe su UID) */
        // ══════════════════════════════════════════════════════════════════
        //  v5.67 — LA MISMA CUENTA EN DOS APARATOS (PC Y TELÉFONO)
        //  ────────────────────────────────────────────────────────────────
        //  Los dos escriben el MISMO userAuditoria/{uid}, pero cada uno guarda
        //  su conteo en memoria (myAuditoriaConteo). Antes, el aparato que iba
        //  atrasado subía su mapa entero con merge y REGRESABA en el servidor
        //  lo que el otro había corregido (muestreo, Físico vs Sistema,
        //  reconteo), y nunca recibía el número nuevo: la PC y el teléfono
        //  mostraban cifras distintas. Ver pruebas/prueba-dos-dispositivos-
        //  integracion.js.
        //
        //  Regla, producto por producto y área por área: gana el registro con
        //  el _ts más reciente (la misma regla con la que el cierre consolida
        //  a los contadores). Empate → se queda el local. Pura: no toca
        //  Firestore ni globales.
        //  Devuelve { conteo: fusionado, adoptadas: [{ pid, area }, …] } con
        //  las entradas que vienen del servidor.
        // ══════════════════════════════════════════════════════════════════
        function _fusionarConteoPropio(local, servidor) {
            var out = {}, adoptadas = [];
            Object.keys(local || {}).forEach(function(pid) {
                if (local[pid] && typeof local[pid] === 'object') out[pid] = Object.assign({}, local[pid]);
            });
            Object.keys(servidor || {}).forEach(function(pid) {
                var srvP = servidor[pid];
                if (!srvP || typeof srvP !== 'object') return;
                Object.keys(srvP).forEach(function(area) {
                    var s = srvP[area];
                    if (!s || typeof s !== 'object') return;
                    var l = out[pid] ? out[pid][area] : null;
                    var tsS = Number(s._ts) || 0;
                    var tsL = l ? (Number(l._ts) || 0) : -1;
                    if (l && tsS <= tsL) return;
                    if (!out[pid]) out[pid] = {};
                    out[pid][area] = Object.assign({}, s, { abiertas: Array.isArray(s.abiertas) ? s.abiertas.slice() : [] });
                    adoptadas.push({ pid: pid, area: area });
                });
            });
            return { conteo: out, adoptadas: adoptadas };
        }

        async function syncMyAuditoriaToFirestore() {
            if (!_db || !currentUserUid || !navigator.onLine) {
                // Offline: marcar pendiente para reintento al reconectar
                _auditSyncPending = true;
                return;
            }
            try {
                const ref = _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID)
                               .collection('userAuditoria').doc(currentUserUid);
                // FIX BUG 1 CRÍTICO: usar merge:true para NO borrar campos escritos
                // por otros (en especial los 'unlocks' que el admin escribe para
                // habilitar correcciones). merge:false sobreescribía el doc completo
                // y eliminaba los unlocks en cada guardado del bartender.
                // BUG-5 FIX: enriquecer cada entrada de conteo con _ts para
                // que _recalcAdminAggregatedConteo use el timestamp correcto por producto
                // (el campo _ts se escribe en saveInventarioModal, BUG-2 FIX).
                // Si un producto no tiene _ts (conteos viejos), usar updatedAt como fallback.
                const now = Date.now();
                const conteoConTs = {};
                Object.keys(myAuditoriaConteo).forEach(function(prodId) {
                    conteoConTs[prodId] = {};
                    Object.keys(myAuditoriaConteo[prodId] || {}).forEach(function(area) {
                        const src = myAuditoriaConteo[prodId][area];
                        conteoConTs[prodId][area] = Object.assign({}, src, {
                            _ts: src._ts || now
                        });
                    });
                });

                // FIX-SYNC-GUARD (BarInventory): si el conteo que estamos por
                // subir tiene muchas MENOS entradas que la última versión que sí
                // se confirmó sincronizada, es señal de que el estado local pudo
                // restaurarse incompleto (ver FIX-IDB-GUARD más arriba). No
                // bloqueamos la sincronización — podría ser una corrección
                // legítima del usuario — pero avisamos de inmediato para que se
                // note en el momento, en vez de descubrirlo después de que ya
                // se sobreescribió lo que había en la nube.
                const entradasActuales  = _contarEntradasConteo(conteoConTs);
                const ultimoConfirmado  = parseInt(localStorage.getItem('inventarioApp_lastSyncedConteoSize') || '0', 10);
                if (ultimoConfirmado > 0 && entradasActuales < ultimoConfirmado * 0.5) {
                    console.warn('[AuditUser] El conteo a sincronizar (' + entradasActuales +
                        ' entradas) es mucho menor que el último confirmado (' + ultimoConfirmado + ').');
                    showNotification('⚠️ Tu conteo bajó de ' + ultimoConfirmado + ' a ' + entradasActuales + ' productos contados — revisa antes de seguir');
                }

                const sesionLocal = _auditoriaSessionId;
                const datos = {
                    uid:        currentUserUid,
                    email:      (_auth && _auth.currentUser) ? _auth.currentUser.email : currentUserUid,
                    sessionId:  sesionLocal,
                    status:     myAuditoriaStatus,
                    // D — quién finalizó cada área y cuándo. Viaja con el
                    // conteo porque pertenece al mismo acto: cerrar el área.
                    finalizadas: (typeof myAuditoriaFinalizadas !== 'undefined')
                                 ? myAuditoriaFinalizadas : {},
                    conteo:     conteoConTs,   // BUG-5 FIX: conteo con _ts por producto
                    updatedAt:  now,
                    isAdmin:    isAdmin()
                };
                // ══════════════════════════════════════════════════════════
                //  HOTFIX 4.19 — UN CONTEO VIEJO YA NO SE MEZCLA NI REGRESA
                //  Antes era un set(..., {merge:true}) a ciegas. merge:true
                //  fusiona los mapas campo por campo, así que:
                //   · si el documento traía productos de un inventario
                //     ANTERIOR (un teléfono sin señal que subió tarde su
                //     conteo), esos productos se quedaban dentro del
                //     inventario nuevo: las áreas no empezaban en cero;
                //   · y si el que subía tarde era el teléfono atrasado,
                //     regresaba el documento a la sesión vieja: el conteo de
                //     esa persona en el inventario nuevo dejaba de verse y
                //     no entraba al cierre.
                //  Ahora se lee el documento en una transacción y se decide:
                //   · misma sesión            → merge (conserva los 'unlocks' del admin)
                //   · sesión ANTERIOR         → se reemplaza completo
                //   · sesión MÁS NUEVA que la de este aparato → no se escribe:
                //     este aparato va atrasado. Se deja pendiente para que,
                //     al pasar a la sesión nueva, se archive como huérfano (5B)
                //     en vez de perderse.
                // ══════════════════════════════════════════════════════════
                let adoptadasDelServidor = [];
                const resultado = await _db.runTransaction(async function(tx) {
                    const actual = await tx.get(ref);
                    const sesionDoc = actual.exists ? ((actual.data() || {}).sessionId || null) : null;
                    if (sesionDoc && sesionLocal && sesionDoc !== sesionLocal) {
                        const nDoc = Number(sesionDoc), nLocal = Number(sesionLocal);
                        if (isFinite(nDoc) && isFinite(nLocal) && nDoc > nLocal) return 'aparato_atrasado';
                        tx.set(ref, datos);
                        return 'reemplazado';
                    }
                    // v5.67 — misma sesión: lo que el OTRO aparato de esta
                    // cuenta contó más reciente se conserva (y se adopta aquí
                    // abajo). El mapa de conteo se escribe completo con
                    // update() para no mezclar campos de dos registros
                    // distintos (antes quedaba, p. ej., el número viejo con la
                    // marca _fvs de la corrección); el resto del documento
                    // sigue en merge (conserva los 'unlocks' del admin).
                    if (actual.exists && sesionDoc && sesionLocal && sesionDoc === sesionLocal) {
                        const fusion = _fusionarConteoPropio(conteoConTs, (actual.data() || {}).conteo || {});
                        adoptadasDelServidor = fusion.adoptadas.map(function(e) {
                            return { pid: e.pid, area: e.area, valor: fusion.conteo[e.pid][e.area] };
                        });
                        const sinConteo = Object.assign({}, datos);
                        delete sinConteo.conteo;
                        tx.set(ref, sinConteo, { merge: true });
                        tx.update(ref, { conteo: fusion.conteo });
                        return 'ok';
                    }
                    adoptadasDelServidor = [];
                    tx.set(ref, datos, { merge: true });
                    return 'ok';
                });
                if (resultado === 'aparato_atrasado') {
                    _auditSyncPending = true;
                    try { localStorage.setItem('inventarioApp_auditSyncPending', '1'); } catch(_) {}
                    console.warn('[AuditUser] El servidor ya está en un inventario más nuevo que este aparato — '
                        + 'no se sube el conteo del anterior (se archivará al actualizarse).');
                    return;
                }
                _auditSyncPending = false;
                // v5.67 — este aparato muestra ahora el mismo número que el otro.
                if (adoptadasDelServidor.length) {
                    adoptadasDelServidor.forEach(function(e) {
                        if (!myAuditoriaConteo[e.pid]) myAuditoriaConteo[e.pid] = {};
                        myAuditoriaConteo[e.pid][e.area] = e.valor;
                    });
                    if (typeof saveToLocalStorage === 'function') saveToLocalStorage({ skipSyncTrigger: true });
                    if (typeof renderTab === 'function') renderTab();
                }
                try { localStorage.setItem('inventarioApp_lastSyncedConteoSize', String(entradasActuales)); } catch(_) {}
                console.info('[AuditUser] Mi conteo sincronizado ✓');
    } catch (err) {
        // FIX BUG 2: marcar pendiente para reintento automático al reconectar
        _auditSyncPending = true;
        // FIX-9: Persistir flag en LS inmediatamente por si el browser crashea
        try { localStorage.setItem('inventarioApp_auditSyncPending', '1'); } catch(_) {}
        console.warn('[AuditUser] Error sync propio — reintento al reconectar:', err);
        // v5.62 (B2) — además del reintento automático al reconectar, «Reintentar» lo sube ya (mismo envío idempotente).
        if (typeof avisarErrorRecuperable === 'function') avisarErrorRecuperable('⚠️ Conteo guardado localmente — subirá al reconectar', 'syncAuditoria', function() {
            return syncMyAuditoriaToFirestore().then(function() { if (!_auditSyncPending) (typeof avisoResultado === 'function' ? avisoResultado : showNotification)('✓ Conteo subido a la nube'); });
        }, err);
        else showNotification('⚠️ Conteo guardado localmente — subirá al reconectar');
    }
}

// ══════════════════════════════════════════════════════════════════════
//  FASE 5 (5B) — CONTEO DE AUDITORÍA HUÉRFANO
//  ────────────────────────────────────────────────────────────────────
//  Escenario: el admin abre un Inventario Físico nuevo mientras este
//  dispositivo todavía tiene conteo sin confirmar contra el servidor
//  (_auditSyncPending === true). Ese conteo NO se puede simplemente
//  subir a userAuditoria/{uid} en ese momento: handleAuditSessionChange
//  ya reasignó _auditoriaSessionId a la sesión NUEVA antes de llegar
//  aquí, así que un set() con esa variable mezclaría conteo de la
//  semana anterior con el inventario recién abierto — un error de
//  negocio, no solo técnico.
//
//  En vez de eso, se archiva aparte, con el sessionId VIEJO explícito
//  (siempre el que el llamador pasa, nunca _auditoriaSessionId), en un
//  documento inmutable que solo puede leer quien tiene permiso de
//  reabrir áreas (firestore.rules: conteosAuditoriaHuerfanos). Nunca se
//  mezcla automáticamente con el inventario nuevo — mezclar conteos de
//  dos inventarios distintos sería un error de negocio incluso si fuera
//  técnicamente posible.
// ══════════════════════════════════════════════════════════════════════
const AUDIT_HUERFANO_KEY = 'inventarioApp_conteoHuerfanoPendiente';

function _construirConteoHuerfano(sessionIdViejo) {
    return {
        uid:         currentUserUid,
        sessionId:   sessionIdViejo,
        conteo:      JSON.parse(JSON.stringify(myAuditoriaConteo || {})),
        status:      JSON.parse(JSON.stringify(myAuditoriaStatus || {})),
        finalizadas: (typeof myAuditoriaFinalizadas !== 'undefined' && myAuditoriaFinalizadas)
                     ? JSON.parse(JSON.stringify(myAuditoriaFinalizadas)) : {},
        capturadoEn: Date.now()
    };
}

function _conteoHuerfanoTieneContenido(payload) {
    if (!payload) return false;
    if (payload.conteo && Object.keys(payload.conteo).length > 0) return true;
    if (payload.status && Object.keys(payload.status).some(function(k) { return payload.status[k] === 'completada'; })) return true;
    if (payload.finalizadas && Object.keys(payload.finalizadas).length > 0) return true;
    return false;
}

/**
 * Punto de entrada llamado por handleAuditSessionChange() justo antes de
 * vaciar myAuditoriaConteo. No bloquea el reset: es responsabilidad del
 * llamador seguir adelante pase lo que pase aquí — la preservación del
 * dato no debe retrasar que el bartender pueda empezar a contar la
 * sesión nueva.
 */
async function _archivarConteoHuerfanoSiAplica(sessionIdViejo) {
    if (!currentUserUid || !sessionIdViejo) return;
    // Solo archivar si había algo sin confirmar. Sin esta guarda, cada
    // primer arranque (o cada cambio de sesión ya sincronizado a tiempo)
    // crearía un documento huérfano vacío.
    if (!_auditSyncPending) return;

    const payload = _construirConteoHuerfano(sessionIdViejo);
    if (!_conteoHuerfanoTieneContenido(payload)) return;

    showNotification('⚠️ Se abrió un nuevo inventario antes de confirmar tu conteo anterior — se guardó aparte. Avísale al administrador.');

    if (typeof _registrarEnSyncQueue === 'function') {
        _registrarEnSyncQueue({
            tipo:         'conteo_auditoria_huerfano',
            detalle:      'Conteo de la sesión ' + sessionIdViejo + ' no se confirmó antes de que se abriera una nueva',
            valorAntes:   null,
            valorDespues: JSON.stringify({ sessionId: sessionIdViejo, uid: currentUserUid }),
            motivo:       'Cambio de sesión de auditoría con sincronización pendiente'
        });
    }

    await _intentarSubirConteoHuerfano(payload);
}

async function _intentarSubirConteoHuerfano(payload) {
    if (!_db || !navigator.onLine) {
        _encolarConteoHuerfanoLocal(payload);
        return;
    }
    try {
        const ref = _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID)
                       .collection('conteosAuditoriaHuerfanos')
                       .doc(payload.uid + '_' + payload.sessionId);
        await ref.set(payload);
        _quitarConteoHuerfanoLocal(payload);
        console.info('[AuditHuerfano] Conteo huérfano archivado ✓ sesión', payload.sessionId);
    } catch (err) {
        console.warn('[AuditHuerfano] No se pudo archivar de inmediato, se reintentará:', err);
        _encolarConteoHuerfanoLocal(payload);
    }
}

function _leerColaConteosHuerfanos() {
    try {
        const raw = localStorage.getItem(AUDIT_HUERFANO_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (_) { return []; }
}

function _encolarConteoHuerfanoLocal(payload) {
    try {
        const cola = _leerColaConteosHuerfanos();
        const clave = payload.uid + '_' + payload.sessionId;
        if (!cola.some(function(p) { return (p.uid + '_' + p.sessionId) === clave; })) {
            cola.push(payload);
            localStorage.setItem(AUDIT_HUERFANO_KEY, JSON.stringify(cola));
        }
    } catch (_) {}
}

function _quitarConteoHuerfanoLocal(payload) {
    try {
        const clave = payload.uid + '_' + payload.sessionId;
        const cola = _leerColaConteosHuerfanos().filter(function(p) {
            return (p.uid + '_' + p.sessionId) !== clave;
        });
        localStorage.setItem(AUDIT_HUERFANO_KEY, JSON.stringify(cola));
    } catch (_) {}
}

/** Reintenta subir cualquier conteo huérfano que quedó pendiente de una
 *  sesión anterior del navegador (offline en el momento del archivo).
 *  Se llama al reconectar y al arrancar — mismo patrón que _auditSyncPending. */
async function reintentarConteosHuerfanosPendientes() {
    const cola = _leerColaConteosHuerfanos();
    for (const payload of cola) {
        await _intentarSubirConteoHuerfano(payload);
    }
}

    /**
     * Escucha el doc propio del usuario en userAuditoria/{myUid}
         * para detectar desbloqueos otorgados por el admin en tiempo real.
         */

        /** Helper: reiniciar el conteo propio del usuario (FIX 9) */

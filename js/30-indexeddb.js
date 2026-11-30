function _idbPruneSyncedQueue() {
    if (!_idb || !_idb.objectStoreNames.contains('syncQueue')) return Promise.resolve();
    return new Promise(function(resolve) {
        try {
            var tx = _idb.transaction('syncQueue', 'readwrite');
            var store = tx.objectStore('syncQueue');
            var idx = store.index('byEstado');
            var req = idx.openCursor(IDBKeyRange.only('sincronizado'));
            var count = 0;
            req.onsuccess = function() {
                var cursor = req.result;
                if (cursor && count < 500) {
                    cursor.delete();
                    count++;
                    cursor.continue();
                } else {
                    if (count > 0) console.info('[IDB] Podados ' + count + ' eventos sincronizados');
                    resolve();
                }
            };
            req.onerror = function() { resolve(); };
        } catch(e) { resolve(); }
    });
}
        // ══════════════════════════════════════════════════════════════════════
        //  IndexedDB — Capa de persistencia secundaria para datos críticos
        // ══════════════════════════════════════════════════════════════════════
        /**
         * IndexedDB se usa como capa secundaria de respaldo para:
         *   - inventarioConteo     (conteo operativo de áreas)
         *   - myAuditoriaConteo    (conteo de auditoría del usuario)
         *
         * localStorage sigue siendo la fuente primaria (más rápido, síncrono).
         * IndexedDB es el respaldo: si localStorage falla o se borra,
         * IDB tiene una copia reciente de los datos críticos.
         *
         * Sin IndexedDB disponible, la app funciona exactamente igual que antes.
         */
        let _idb = null; // referencia a la BD IDB abierta

        function _initIndexedDB() {
            return new Promise(function(resolve) {
                if (!window.indexedDB) { resolve(null); return; }
                try {
                    // ── IDB v2: tiendas específicas por tipo de dato ───────────────
                    // v1: solo 'criticalData' (key-value genérico)
                    // v2: + 'syncQueue' (cola operacional) + 'historial' (permanente)
                    const req = indexedDB.open('BarInventoryDB', 2);
                    req.onupgradeneeded = function(e) {
                        const db = e.target.result;
                        const oldVersion = e.oldVersion || 0;

                        // Store genérico (creado en v1, compatible con código existente)
                        if (!db.objectStoreNames.contains('criticalData')) {
                            db.createObjectStore('criticalData');
                        }

                        // v2 → Cola de sincronización con índices para queries eficientes
                        if (oldVersion < 2) {
                            if (!db.objectStoreNames.contains('syncQueue')) {
                                const sqStore = db.createObjectStore('syncQueue', { keyPath: 'id' });
                                sqStore.createIndex('byEstado', 'estado', { unique: false });
                                sqStore.createIndex('byTs',     'ts',     { unique: false });
                            }
                            // v2 → Historial PERMANENTE: nunca se borra, ni al rotar el queue
                            if (!db.objectStoreNames.contains('historial')) {
                                const histStore = db.createObjectStore('historial', { keyPath: 'id' });
                                histStore.createIndex('byProdId',  'prodId',  { unique: false });
                                histStore.createIndex('byTs',      'ts',      { unique: false });
                                histStore.createIndex('byUsuario', 'usuario', { unique: false });
                            }
                            console.info('[IDB] Migración v1→v2: stores syncQueue + historial creados ✓');
                        }
                    };
                    req.onsuccess = function(e) {
                        _idb = e.target.result;
                        // Manejar cierre inesperado de la conexión IDB (p.ej. upgrade en otra pestaña)
                       // FIX-6: Reconectar IDB automáticamente tras upgrade en otra pestaña
                _idb.onversionchange = function() {
                    _idb.close();
                    _idb = null;
                    console.warn('[IDB] Versión actualizada en otra pestaña. Reconectando…');
                    setTimeout(function() {
                        _initIndexedDB().then(function(db) {
                            if (db) console.info('[IDB] Reconectado tras upgrade ✓');
                        });
                    }, 1000);
                };
                        console.info('[IDB] BarInventoryDB v2 abierto ✓');
                        resolve(_idb);
                    };
                    req.onerror = function(e) {
                        console.warn('[IDB] No se pudo abrir IndexedDB:', e.target.error);
                        resolve(null);
                    };
                    req.onblocked = function() {
                        console.warn('[IDB] Upgrade bloqueado — otra pestaña tiene la BD abierta.');
                        resolve(null);
                    };
                } catch(e) {
                    console.warn('[IDB] IndexedDB no disponible:', e);
                    resolve(null);
                }
            });
        }

        /**
         * _idbSet(key, value) / _idbGet(key)
         * Wrappers async de IDB. Silencian errores para no romper el flujo principal.
         */
        function _idbSet(key, value) {
            if (!_idb) return Promise.resolve();
            return new Promise(function(resolve) {
                try {
                    const tx  = _idb.transaction('criticalData', 'readwrite');
                    const req = tx.objectStore('criticalData').put(value, key);
                    req.onsuccess = function() { resolve(); };
                    req.onerror   = function(e) { console.warn('[IDB] set error:', e); resolve(); };
                } catch(e) { resolve(); }
            });
        }

        function _idbGet(key) {
            if (!_idb) return Promise.resolve(null);
            return new Promise(function(resolve) {
                try {
                    const tx  = _idb.transaction('criticalData', 'readonly');
                    const req = tx.objectStore('criticalData').get(key);
                    req.onsuccess = function() { resolve(req.result !== undefined ? req.result : null); };
                    req.onerror   = function()  { resolve(null); };
                } catch(e) { resolve(null); }
            });
        }

        // ── v5.63 — respaldos internos en IndexedDB (mismo almacén criticalData, claves «respaldo:<nombre>») ──
        //  Sin cambio de esquema: no sube la versión de la base. Se conservan los maxN más recientes por `ts`.
        function _idbListarRespaldos() {
            if (!_idb) return Promise.resolve([]);
            return new Promise(function(resolve) {
                try {
                    const req = _idb.transaction('criticalData', 'readonly').objectStore('criticalData').getAllKeys();
                    req.onsuccess = function() {
                        const claves = (req.result || []).filter(function(k) { return typeof k === 'string' && k.indexOf('respaldo:') === 0; });
                        Promise.all(claves.map(function(k) { return _idbGet(k).then(function(d) {
                            return { key: k.slice('respaldo:'.length), etiqueta: d && d.etiqueta || k, ts: d && d.ts || 0, origen: 'IndexedDB',
                                     fecha: d && d.ts ? new Date(d.ts).toLocaleString('es-MX') : '—', productos: d && Array.isArray(d.products) ? d.products.length : 0,
                                     recetas: d && Array.isArray(d.recetas) ? d.recetas.length : 0, compras: d && Array.isArray(d.compras) ? d.compras.length : 0 };
                        }); })).then(function(l) { resolve(l.sort(function(a, b) { return b.ts - a.ts; })); });
                    };
                    req.onerror = function() { resolve([]); };
                } catch (e) { resolve([]); }
            });
        }
        function _idbLeerRespaldo(nombre) { return _idbGet('respaldo:' + nombre); }
        function _idbGuardarRespaldo(nombre, datos, maxN) {
            if (!_idb) return Promise.resolve(false);
            return _idbSet('respaldo:' + nombre, datos).then(function() {
                return _idbListarRespaldos();
            }).then(function(l) {
                const sobran = l.slice(maxN || 10);
                if (!sobran.length) return true;
                return new Promise(function(resolve) {
                    try {
                        const tx = _idb.transaction('criticalData', 'readwrite');
                        sobran.forEach(function(x) { tx.objectStore('criticalData').delete('respaldo:' + x.key); });
                        tx.oncomplete = function() { resolve(true); };
                        tx.onerror = tx.onabort = function() { resolve(true); };
                    } catch (e) { resolve(true); }
                });
            });
        }
        /** Todos los respaldos internos: los de IndexedDB y los (pequeños) de localStorage, el más reciente primero. */
        async function listarBackupsTodos() {
            const idb = await _idbListarRespaldos();
            const ls = (typeof listarBackups === 'function' ? listarBackups() : []).map(function(b) { return Object.assign({ origen: 'localStorage' }, b); });
            const vistos = {}; const todos = [];
            idb.concat(ls).forEach(function(b) { if (!vistos[b.key]) { vistos[b.key] = true; todos.push(b); } });
            return todos.sort(function(a, b) { return b.ts - a.ts; });
        }
        window.listarBackupsTodos = listarBackupsTodos;

        // ── IDB: operaciones sobre los stores v2 ─────────────────────────────

        /**
         * _idbQueuePush(evento)
         * Escribe un evento en el store 'syncQueue'.
         * La cola IDB es más durable que la cola en LS: sobrevive a limpiezas del navegador
         * porque IDB tiene su propia cuota separada de localStorage.
         */
        function _idbQueuePush(evento) {
            if (!_idb || !_idb.objectStoreNames.contains('syncQueue')) return Promise.resolve();
            return new Promise(function(resolve) {
                try {
                    const tx  = _idb.transaction('syncQueue', 'readwrite');
                    const req = tx.objectStore('syncQueue').put(evento); // put = insert or update
                    req.onsuccess = function() { resolve(); };
                    req.onerror   = function(e) { console.warn('[IDB] syncQueue put error:', e); resolve(); };
                } catch(e) { resolve(); }
            });
        }

        /**
         * _idbHistorialPush(evento)
         * Escribe un evento en el store 'historial' (PERMANENTE — NUNCA se borra).
         * Responde a: "¿Quién cambió este producto y cuándo?"
         * Complementa la vista en Firebase con una copia local offline.
         */
        function _idbHistorialPush(evento) {
            if (!_idb || !_idb.objectStoreNames.contains('historial')) return Promise.resolve();
            return new Promise(function(resolve) {
                try {
                    const tx  = _idb.transaction('historial', 'readwrite');
                    const req = tx.objectStore('historial').put(evento);
                    req.onsuccess = function() { resolve(); };
                    req.onerror   = function(e) { console.warn('[IDB] historial put error:', e); resolve(); };
                } catch(e) { resolve(); }
            });
        }

        /**
         * _idbGetPendingQueue()
         * Retorna todos los eventos pendientes del store 'syncQueue'.
         * Se usa en _flushSyncQueueToFirestore para subir solo lo que falta.
         */
        function _idbGetPendingQueue() {
            // ── FIX: UNION de IDB store + memoria ────────────────────────────
            // Problema original: los eventos pendientes de SESIONES ANTERIORES se
            // cargan en _syncQueue (memoria) vía _idbLoadAll() → criticalData.
            // PERO el IDB store 'syncQueue' (con índice byEstado) NO los contiene
            // porque se crearon antes de que IDB v2 existiera, o porque solo
            // _idbQueuePush() escribe allí (y solo se llama en _registrarEnSyncQueue,
            // no al restaurar desde criticalData).
            //
            // Resultado del bug: _flushSyncQueueToFirestore leía solo el store IDB
            // → 0 pendientes → nunca subía los eventos de sesiones anteriores.
            //
            // FIX: devolver la UNIÓN de ambas fuentes (IDB store + memoria),
            // deduplicando por id. Así no se pierden eventos históricos.
            const inMemoryPending = _syncQueue.filter(function(e) { return e.estado === 'pendiente'; });

            if (!_idb || !_idb.objectStoreNames.contains('syncQueue')) {
                // IDB no disponible o store no existe → usar solo memoria
                return Promise.resolve(inMemoryPending);
            }
            return new Promise(function(resolve) {
                try {
                    const tx    = _idb.transaction('syncQueue', 'readonly');
                    const store = tx.objectStore('syncQueue');
                    const index = store.index('byEstado');
                    const req   = index.getAll(IDBKeyRange.only('pendiente'));
                    req.onsuccess = function() {
                        const idbPending = req.result || [];
                        // Merge: IDB store (fuente principal) UNION memoria (sesiones previas)
                        // Deduplicar por id para no subir el mismo evento dos veces
                        const seenIds = new Set(idbPending.map(function(e) { return e.id; }));
                        const onlyInMemory = inMemoryPending.filter(function(e) {
                            return e.id && !seenIds.has(e.id);
                        });
                        if (onlyInMemory.length > 0) {
                            console.info('[SyncQueue] ' + onlyInMemory.length +
                                ' evento(s) recuperado(s) de sesión anterior (solo en memoria).');
                            // Re-persistir en IDB store para futuros arranques
                            onlyInMemory.forEach(function(e) {
                                _idbQueuePush(e).catch(function() {});
                            });
                        }
                        resolve(idbPending.concat(onlyInMemory));
                    };
                    req.onerror = function() {
                        // Error en IDB → usar memoria como fallback completo
                        resolve(inMemoryPending);
                    };
                } catch(e) {
                    resolve(inMemoryPending);
                }
            });
        }

        /**
         * _idbMarkQueueSynced(ids)
         * Marca como 'sincronizado' los eventos con los IDs dados en el store 'syncQueue'.
         */
        function _idbMarkQueueSynced(ids) {
            if (!_idb || !_idb.objectStoreNames.contains('syncQueue') || ids.length === 0) {
                return Promise.resolve();
            }
            return new Promise(function(resolve) {
                try {
                    const tx    = _idb.transaction('syncQueue', 'readwrite');
                    const store = tx.objectStore('syncQueue');
                    let pending = ids.length;
                    ids.forEach(function(id) {
                        const getReq = store.get(id);
                        getReq.onsuccess = function() {
                            if (getReq.result) {
                                getReq.result.estado = 'sincronizado';
                                store.put(getReq.result);
                            }
                            if (--pending === 0) resolve();
                        };
                        getReq.onerror = function() { if (--pending === 0) resolve(); };
                    });
                } catch(e) { resolve(); }
            });
        }

        /**
         * consultarHistorialProducto(prodId)
         * Retorna todos los cambios históricos de un producto, del más reciente al más viejo.
         * Accesible desde consola: consultarHistorialProducto('PRD-001')
         */
        async function consultarHistorialProducto(prodId) {
            const resultado = [];
            // 1) Buscar en IDB local
            if (_idb && _idb.objectStoreNames.contains('historial')) {
                await new Promise(function(resolve) {
                    try {
                        const tx  = _idb.transaction('historial', 'readonly');
                        const idx = tx.objectStore('historial').index('byProdId');
                        const req = idx.getAll(IDBKeyRange.only(prodId));
                        req.onsuccess = function() {
                            (req.result || []).forEach(function(e) { resultado.push(e); });
                            resolve();
                        };
                        req.onerror = function() { resolve(); };
                    } catch(e) { resolve(); }
                });
            }
            // 2) Buscar en LS changeLog
            try {
                const log = JSON.parse(localStorage.getItem('inventarioApp_changeLog') || '[]');
                log.filter(function(e) { return e.prodId === prodId; })
                   .forEach(function(e) {
                       // Evitar duplicados si ya está en IDB
                       if (!resultado.find(function(r) { return r.id === e.id; })) {
                           resultado.push(e);
                       }
                   });
            } catch(_) {}
            // Ordenar del más reciente al más viejo
            resultado.sort(function(a,b) { return (b.ts||0) - (a.ts||0); });
            console.table(resultado.map(function(e) {
                return {
                    Fecha:    new Date(e.ts||0).toLocaleString('es-MX'),
                    Producto: e.prodName || e.prodId,
                    Área:     e.area || '—',
                    Antes:    e.valorAntes !== undefined ? e.valorAntes : '—',
                    Después:  e.valorDespues !== undefined ? e.valorDespues : '—',
                    Motivo:   e.motivo || '—',
                    Usuario:  e.usuario || '—',
                    Device:   e.deviceId || '—',
                    Estado:   e.estado || '—'
                };
            }));
            return resultado;
        }
        window.consultarHistorialProducto = consultarHistorialProducto;

        /**
         * _saveConteoToIDB()
         * Persiste los conteos críticos en IndexedDB como capa secundaria.
         * Se llama de forma asíncrona después de saveToLocalStorage, sin bloquear.
         */
        function _saveConteoToIDB() {
            if (!_idb) return;
            // Fire-and-forget: no bloqueamos el hilo principal
            Promise.all([
                _idbSet('inventarioConteo',  inventarioConteo),
                _idbSet('myAuditoriaConteo', myAuditoriaConteo),
                _idbSet('products',          products),
                _idbSet('_savedAt',          Date.now())
            ]).catch(function(e) { console.warn('[IDB] Error en _saveConteoToIDB:', e); });
        }

        // ══════════════════════════════════════════════════════════════════════
        //  CORRECCIÓN 1 — IDB como almacenamiento PRINCIPAL
        //  _idbSaveAll: escribe TODOS los datos críticos en IDB.
        //  Se llama al INICIO de saveToLocalStorage, antes que LS.
        //  LS queda como respaldo secundario.
        //  Ambas capas coexisten: IDB primaria, LS secundaria.
        // ══════════════════════════════════════════════════════════════════════

        /**
         * _idbSaveAll()
         * Guarda el estado completo de la app en IndexedDB.
         * Estructura paralela a saveToLocalStorage pero en IDB.
         * Fire-and-forget: no bloquea el hilo principal.
         */
        // FIX-IDB-ATOMIC (BarInventory): _idbSaveAll() antes escribía cada campo
        // en su PROPIA transacción IDB independiente (20 transacciones paralelas
        // por llamada, vía Promise.all de _idbSet()). Si dos guardados ocurrían
        // muy seguidos (ej. el usuario guardando el conteo de dos productos casi
        // al mismo tiempo durante una auditoría), las transacciones de ambas
        // llamadas podían intercalarse entre sí: el campo '_savedAt' de la
        // llamada más reciente podía terminar escrito ANTES que el campo
        // 'myAuditoriaConteo' de esa misma llamada, dejando en IDB una
        // combinación inconsistente (timestamp nuevo + conteo viejo/incompleto).
        // Al recargar, _initIndexedDB confiaba en IDB por tener el timestamp más
        // reciente aunque su contenido real fuera más viejo que localStorage.
        //
        // SOLUCIÓN: una sola transacción atómica para todos los campos. Todas
        // las escrituras comparten el mismo objeto de transacción, así que dos
        // llamadas a _idbSaveAll() quedan estrictamente serializadas en el
        // orden en que se invocaron — ya no pueden intercalar campos entre sí.
        function _idbSaveAll() {
            if (!_idb) return Promise.resolve();
            const nowMs = Date.now();
            return new Promise(function(resolve) {
                try {
                    const tx    = _idb.transaction('criticalData', 'readwrite');
                    const store = tx.objectStore('criticalData');
                    // TIER 1 — Conteos críticos
                    store.put(inventarioConteo,          'inventarioConteo');
                    store.put(myAuditoriaConteo,         'myAuditoriaConteo');
                    store.put(auditoriaConteo,           'auditoriaConteo');
                    store.put(auditoriaConteoPorUsuario, 'auditoriaConteoPorUsuario');
                    // TIER 2 — Catálogo y auditoría
                    store.put(products,                  'products');
                    store.put(auditoriaStatus,           'auditoriaStatus');
                    store.put(myAuditoriaStatus,         'myAuditoriaStatus');
                    store.put(myAuditoriaUnlocks,        'myAuditoriaUnlocks');
                    store.put(_auditoriaSessionId || '', 'auditoriaSessionId');
                    store.put(inventarioCicloEstado,     'cicloEstado');
                    store.put(inventarioCicloInfo,       'cicloInfo');
                    store.put(_syncQueue,                'syncQueue');
                    // FASE 4 — compras (el hecho) y movimientos (el efecto).
                    // Aditivo: si estos campos no llegaran a existir en una
                    // versión anterior de este mismo objeto, el resto de la
                    // transacción no se ve afectado.
                    store.put((typeof compras !== 'undefined') ? compras : [],           'compras');
                    store.put((typeof movimientos !== 'undefined') ? movimientos : [],   'movimientos');
                    store.put((typeof costosUltimos !== 'undefined') ? costosUltimos : {}, 'costosUltimos');
                    // RECETARIO-1
                    store.put((typeof recetas !== 'undefined') ? recetas : [],           'recetas');
                    // FASE 10 — ventas de la semana cargada (no el histórico)
                    store.put((typeof ventas !== 'undefined') ? ventas : [],             'ventas');
                    store.put((typeof ventasSemanaId !== 'undefined') ? ventasSemanaId : null, 'ventasSemanaId');
                    // FASE 10B — qué días de esa semana tienen ventas cargadas
                    store.put((typeof ventasPeriodos !== 'undefined') ? ventasPeriodos : [], 'ventasPeriodos');
                    // TIER 3 — Estado UI
                    store.put(cart,                      'cart');
                    store.put(activeTab,                 'activeTab');
                    store.put(selectedArea,              'selectedArea');
                    store.put(selectedGroup,             'selectedGroup');
                    // Metadata — _savedAt va en la MISMA transacción que el resto,
                    // así que si el conteo no se alcanzó a escribir, tampoco se
                    // actualiza el timestamp (ambos viven o mueren juntos).
                    store.put(nowMs,                     '_savedAt');
                    store.put(APP_VERSION,                '_appVersion');
                    store.put(DB_VERSION,                 '_dbVersion');

                    tx.oncomplete = function() { resolve(); };
                    tx.onerror = function() {
                        console.warn('[IDB] Error en _idbSaveAll (transacción atómica):', tx.error);
                        resolve();
                    };
                    tx.onabort = function() {
                        console.warn('[IDB] _idbSaveAll abortada:', tx.error);
                        resolve();
                    };
                } catch(e) {
                    console.warn('[IDB] Error en _idbSaveAll:', e);
                    resolve();
                }
            });
        }

        /**
         * _contarEntradasConteo(conteo)
         * FIX-IDB-GUARD (BarInventory): cuenta cuántas entradas producto×área
         * tiene un objeto de conteo (myAuditoriaConteo / inventarioConteo).
         * Se usa para detectar si una fuente de datos (IDB) está incompleta
         * respecto a otra (localStorage) aunque su timestamp parezca más nuevo.
         */
        function _contarEntradasConteo(conteo) {
            if (!conteo || typeof conteo !== 'object') return 0;
            let n = 0;
            Object.keys(conteo).forEach(function(prodId) {
                const areas = conteo[prodId];
                if (areas && typeof areas === 'object') n += Object.keys(areas).length;
            });
            return n;
        }

        /** Lee y parsea una clave JSON de localStorage de forma segura (sin lanzar). */
        function _leerJsonLS(key) {
            try {
                const raw = localStorage.getItem(key);
                return raw ? JSON.parse(raw) : null;
            } catch(e) { return null; }
        }

        /**
         * _idbLoadAll()
         * Lee el estado completo desde IndexedDB.
         * Retorna un objeto con todos los campos, o null si IDB está vacío/viejo.
         * Se llama ANTES de loadFromLocalStorage para priorizar IDB.
         */
        async function _idbLoadAll() {
            if (!_idb) return null;
            try {
                const savedAt = await _idbGet('_savedAt');
                if (!savedAt) return null;
                const age = Date.now() - savedAt;
                if (age > 60 * 24 * 60 * 60 * 1000) {
                    console.info('[IDB] Datos en IDB tienen más de 60 días, ignorando para lectura principal.');
                    return null; // IDB muy viejo → preferir LS o Firebase
                }
                const [
                    idbProducts, idbInventarioConteo, idbMyAuditoriaConteo,
                    idbAuditoriaConteo, idbAuditoriaConteoPorUsuario,
                    idbAuditoriaStatus, idbMyAuditoriaStatus, idbMyAuditoriaUnlocks,
                    idbSessionId, idbCicloEstado, idbCicloInfo,
                    idbSyncQueue, idbCart, idbActiveTab, idbSelectedArea, idbSelectedGroup,
                    idbCompras, idbMovimientos, idbCostosUltimos, idbRecetas,
                    idbVentas, idbVentasSemanaId, idbVentasPeriodos
                ] = await Promise.all([
                    _idbGet('products'),              _idbGet('inventarioConteo'),
                    _idbGet('myAuditoriaConteo'),     _idbGet('auditoriaConteo'),
                    _idbGet('auditoriaConteoPorUsuario'), _idbGet('auditoriaStatus'),
                    _idbGet('myAuditoriaStatus'),     _idbGet('myAuditoriaUnlocks'),
                    _idbGet('auditoriaSessionId'),    _idbGet('cicloEstado'),
                    _idbGet('cicloInfo'),             _idbGet('syncQueue'),
                    _idbGet('cart'),                  _idbGet('activeTab'),
                    _idbGet('selectedArea'),          _idbGet('selectedGroup'),
                    _idbGet('compras'),               _idbGet('movimientos'),
                    _idbGet('costosUltimos'),         _idbGet('recetas'),
                    _idbGet('ventas'),                _idbGet('ventasSemanaId'),
                    _idbGet('ventasPeriodos')
                ]);
                return {
                    products:                  idbProducts,
                    inventarioConteo:          idbInventarioConteo,
                    myAuditoriaConteo:         idbMyAuditoriaConteo,
                    auditoriaConteo:           idbAuditoriaConteo,
                    auditoriaConteoPorUsuario: idbAuditoriaConteoPorUsuario,
                    auditoriaStatus:           idbAuditoriaStatus,
                    myAuditoriaStatus:         idbMyAuditoriaStatus,
                    myAuditoriaUnlocks:        idbMyAuditoriaUnlocks,
                    auditoriaSessionId:        idbSessionId,
                    cicloEstado:               idbCicloEstado,
                    cicloInfo:                 idbCicloInfo,
                    syncQueue:                 idbSyncQueue,
                    cart:                      idbCart,
                    activeTab:                 idbActiveTab,
                    selectedArea:              idbSelectedArea,
                    selectedGroup:             idbSelectedGroup,
                    compras:                   idbCompras,
                    movimientos:               idbMovimientos,
                    costosUltimos:             idbCostosUltimos,
                    recetas:                   idbRecetas,
                    ventas:                    idbVentas,
                    ventasSemanaId:            idbVentasSemanaId,
                    ventasPeriodos:            idbVentasPeriodos,
                    _savedAt:                  savedAt
                };
            } catch(e) {
                console.warn('[IDB] Error en _idbLoadAll:', e);
                return null;
            }
        }

        /**
         * _applyIDBData(idbData)
         * Aplica los datos leídos de IDB a las variables globales.
         * Solo aplica campos con valores válidos (no null/undefined).
         * Respeta la estructura de migraciones de loadFromLocalStorage.
         */
        function _applyIDBData(idbData) {
            if (!idbData) return;
            if (Array.isArray(idbData.products) && idbData.products.length > 0)
                products = idbData.products;
            if (idbData.inventarioConteo && typeof idbData.inventarioConteo === 'object')
                inventarioConteo = idbData.inventarioConteo;
            if (idbData.myAuditoriaConteo && typeof idbData.myAuditoriaConteo === 'object')
                myAuditoriaConteo = idbData.myAuditoriaConteo;
            if (idbData.auditoriaConteo && typeof idbData.auditoriaConteo === 'object')
                auditoriaConteo = idbData.auditoriaConteo;
            if (idbData.auditoriaConteoPorUsuario && typeof idbData.auditoriaConteoPorUsuario === 'object')
                auditoriaConteoPorUsuario = idbData.auditoriaConteoPorUsuario;
            if (idbData.auditoriaStatus && typeof idbData.auditoriaStatus === 'object')
                auditoriaStatus = idbData.auditoriaStatus;
            if (idbData.myAuditoriaStatus && typeof idbData.myAuditoriaStatus === 'object')
                myAuditoriaStatus = idbData.myAuditoriaStatus;
            if (idbData.myAuditoriaUnlocks && typeof idbData.myAuditoriaUnlocks === 'object')
                myAuditoriaUnlocks = idbData.myAuditoriaUnlocks;
            if (idbData.auditoriaSessionId && idbData.auditoriaSessionId.length > 0)
                _auditoriaSessionId = idbData.auditoriaSessionId;
            if (idbData.cicloEstado && ['ABIERTO','EN_CAPTURA','FINALIZADO','CERRADO'].includes(idbData.cicloEstado))
                inventarioCicloEstado = idbData.cicloEstado;
            if (idbData.cicloInfo && typeof idbData.cicloInfo === 'object')
                inventarioCicloInfo = idbData.cicloInfo;
            if (Array.isArray(idbData.syncQueue))
                _syncQueue = idbData.syncQueue;
            if (Array.isArray(idbData.cart))
                cart = idbData.cart;
            if (idbData.activeTab)  activeTab   = (typeof tabSegura === 'function') ? tabSegura(idbData.activeTab) : idbData.activeTab;   // v5.33: valida la pestaña restaurada
            if (idbData.selectedArea) selectedArea = idbData.selectedArea;
            if (idbData.selectedGroup) selectedGroup = idbData.selectedGroup;
            // FASE 4 — compras y movimientos. Solo se aplican si IDB trae algo
            // (un array vacío es un estado válido, pero no debe pisar datos ya
            // cargados por otra vía si IDB simplemente nunca los tuvo — mismo
            // criterio que products arriba).
            if (Array.isArray(idbData.compras))
                compras = idbData.compras;
            if (Array.isArray(idbData.movimientos))
                movimientos = idbData.movimientos;
            if (idbData.costosUltimos && typeof idbData.costosUltimos === 'object')
                costosUltimos = idbData.costosUltimos;
            // RECETARIO-1 — mismo criterio que compras/movimientos arriba.
            if (Array.isArray(idbData.recetas)) {
                recetas = idbData.recetas;
                // Hotfix 4.14 — mismo saneo que en loadFromLocalStorage.
                if (typeof _migrarRecetasNomenclatura === 'function') _migrarRecetasNomenclatura(recetas);
                if (typeof _consolidarRecetasDuplicadas === 'function') _consolidarRecetasDuplicadas(recetas, 'IndexedDB');   // v5.66
            }
            if (Array.isArray(idbData.ventas))
                ventas = idbData.ventas;
            if (typeof idbData.ventasSemanaId === 'string')
                ventasSemanaId = idbData.ventasSemanaId;
            if (Array.isArray(idbData.ventasPeriodos))
                ventasPeriodos = idbData.ventasPeriodos;
            isAuditoriaMode = (auditoriaView === 'counting' && !!auditoriaAreaActiva);
            console.info('[IDB] Estado restaurado desde IndexedDB (' +
                new Date(idbData._savedAt).toLocaleString('es-MX') + ') — ' +
                (Array.isArray(idbData.products) ? idbData.products.length : 0) + ' productos');
        }

        /**
         * _tryRecoverFromIDB()
         * Intenta recuperar conteos desde IDB si localStorage está vacío.
         * Se llama al arranque, después de loadFromLocalStorage.
         */
        async function _tryRecoverFromIDB() {
            if (!_idb) return false;
            try {
                const savedAt = await _idbGet('_savedAt');
                if (!savedAt) return false;

                const idbAge = Date.now() - savedAt;
                if (idbAge > 30 * 24 * 60 * 60 * 1000) return false; // IDB > 30 días, ignorar

                const idbProducts  = await _idbGet('products');
                const idbConteo    = await _idbGet('inventarioConteo');
                const idbAuditoria = await _idbGet('myAuditoriaConteo');

                const hayProductos   = Array.isArray(idbProducts) && idbProducts.length > 0;
                const hayConteo      = idbConteo && Object.keys(idbConteo).length > 0;
                const localVacio     = products.length === 0;
                const conteoVacio    = Object.keys(inventarioConteo).length === 0;

                if (localVacio && hayProductos) {
                    console.warn('[IDB] localStorage vacío, recuperando desde IndexedDB…');
                    products          = idbProducts;
                    if (hayConteo)     inventarioConteo  = idbConteo;
                    if (idbAuditoria)  myAuditoriaConteo = idbAuditoria;
                    showNotification('🔄 Datos recuperados desde IndexedDB (' +
                        new Date(savedAt).toLocaleString('es-MX') + ')');
                    saveToLocalStorage();
                    return true;
                }

                // Caso: localStorage tiene productos pero conteo está vacío
                if (!localVacio && conteoVacio && hayConteo) {
                    console.warn('[IDB] Conteo vacío en LS, recuperando desde IDB…');
                    inventarioConteo = idbConteo;
                    if (idbAuditoria) myAuditoriaConteo = idbAuditoria;
                    saveToLocalStorage();
                    return true;
                }
            } catch(e) {
                console.warn('[IDB] Error en recuperación desde IDB:', e);
            }
            return false;
        }

        /**
         * _tryRecoverFromFirebase()
         * CORRECCIÓN 5: Recuperación de ÚLTIMO RECURSO desde Firestore.
         * Se llama cuando tanto localStorage como IndexedDB están vacíos.
         * Escenario: usuario limpió el navegador completamente + cambió dispositivo.
         * Requiere que el usuario esté autenticado.
         */
        async function _tryRecoverFromFirebase() {
            if (!_db || !navigator.onLine || !currentUserUid) return false;
            if (products.length > 0) return false; // ya hay datos locales

            try {
                console.info('[Recovery] Intentando recuperación desde Firebase…');
                const docRef = _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID);
                const snap   = await docRef.get();

                if (!snap.exists) {
                    console.info('[Recovery] Sin datos en Firebase todavía.');
                    return false;
                }

                const data = snap.data();
                const cloudProducts = data.products || [];
                if (!Array.isArray(cloudProducts) || cloudProducts.length === 0) return false;

                // Aplicar datos de Firebase
                await _applyCloudData(data);
                showNotification('🔄 Datos recuperados desde la nube (' + cloudProducts.length + ' productos)');
                console.info('[Recovery] Recuperación desde Firebase exitosa:', cloudProducts.length, 'productos');
                return true;
            } catch(e) {
                console.warn('[Recovery] Error en recuperación desde Firebase:', e);
                return false;
            }
        }
        window._tryRecoverFromFirebase = _tryRecoverFromFirebase;

        function estimateStorageUsed() {
            let total = 0;
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    const key = localStorage.key(i);
                    const val = localStorage.getItem(key) || '';
                    total += (key.length + val.length) * 2; // UTF-16: 2 bytes/char
                }
            } catch (_) {}
            return total;
        }

        // HOTFIX 4.22 — qué claves son las que de verdad pesan. El aviso de
        // cuota solía decir "exporta y limpia historiales" sin decir CUÁL:
        // apuntaba al botón de Historial de Inventarios, que HOTFIX 4.20 ya
        // había dejado en cero, mientras la clave real (compras/movimientos,
        // ver _movimientosRecortar más abajo) seguía creciendo sin que nadie
        // lo supiera. Ahora el aviso nombra la clave, con su peso real.
        function _topStorageKeys(n) {
            var items = [];
            try {
                for (var i = 0; i < localStorage.length; i++) {
                    var key = localStorage.key(i);
                    if (key.indexOf('inventarioApp_') !== 0) continue; // solo lo propio de esta app
                    var val = localStorage.getItem(key) || '';
                    items.push({ nombre: key.slice('inventarioApp_'.length), bytes: (key.length + val.length) * 2 });
                }
            } catch (_) {}
            items.sort(function(a, b) { return b.bytes - a.bytes; });
            return items.slice(0, n);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.63 — ALMACENAMIENTO MEDIDO DE VERDAD
        //  localStorage no se mide en bytes: Chromium (el Chrome del HONOR) admite 5,242,880 CARACTERES por origen,
        //  clave + valor (medido con Chromium real: prueba-v563-almacenamiento-navegador.js). El aviso de hasta la 5.62
        //  contaba 2 bytes por carácter y lo comparaba con 5 MB, así que marcaba 100 % con el almacén a la MITAD
        //  («99 %» ≈ 50 % real). estimateStorageUsed() se conserva (lo usa el diagnóstico); el aviso usa esta medida.
        // ══════════════════════════════════════════════════════════════════════
        const LS_CAPACIDAD_CARACTERES = 5 * 1024 * 1024;
        const LS_AVISO_FRACCION = 0.8;          // se avisa al 80 % REAL: ahí sí hay riesgo de que un guardado no quepa
        function estimateStorageChars() {
            let total = 0;
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    total += k.length + (localStorage.getItem(k) || '').length;
                }
            } catch (_) {}
            return total;
        }
        function _topStorageKeysCaracteres(n) {
            const items = [];
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    // Todas las claves del ORIGEN cuentan para el mismo límite: en GitHub Pages, otras apps publicadas en
                    // el mismo dominio comparten este localStorage. Se nombran aparte («otros datos del sitio»).
                    const propia = k.indexOf('inventarioApp_') === 0;
                    items.push({ nombre: propia ? k.slice('inventarioApp_'.length) : 'otros datos del sitio («' + k.slice(0, 24) + '»)', propia: propia, caracteres: k.length + (localStorage.getItem(k) || '').length });
                }
            } catch (_) {}
            items.sort(function(a, b) { return b.caracteres - a.caracteres; });
            return items.slice(0, n);
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.63 — SIN LA COPIA DUPLICADA EN localStorage
        //  recetas, compras, movimientos y ventas se guardaban DOS veces en el dispositivo: completas en IndexedDB
        //  (_idbSaveAll, la fuente principal al arrancar) y otra vez en localStorage (≈ 1.4 M caracteres solo entre
        //  recetas y compras). Además viven en la nube (recetario/recetas, compras/{id}, ventas/{periodo}).
        //  Regla de cero pérdida: la copia de localStorage de una de estas claves se quita SOLO después de leer de
        //  IndexedDB el valor recién guardado y comprobar que su texto JSON es idéntico al que hay en memoria. Si la
        //  lectura falla o no coincide (IndexedDB no disponible, lleno, otra pestaña), se vuelve a escribir en
        //  localStorage como siempre. Al arrancar, lo que falte en localStorage se toma de IndexedDB ANTES de guardar.
        // ══════════════════════════════════════════════════════════════════════
        const LS_SOLO_IDB = ['recetas', 'compras', 'movimientos', 'ventas', 'ventasPeriodos'];
        let _lsLigero = false;                 // true: IndexedDB tiene, verificado, lo mismo que la memoria
        const _textoVerificado = {};
        function _valorMovida(k) {
            if (k === 'recetas')        return (typeof recetas        !== 'undefined') ? recetas        : [];
            if (k === 'compras')        return (typeof compras        !== 'undefined') ? compras        : [];
            if (k === 'movimientos')    return (typeof movimientos    !== 'undefined') ? movimientos    : [];
            if (k === 'ventas')         return (typeof ventas         !== 'undefined') ? ventas         : [];
            if (k === 'ventasPeriodos') return (typeof ventasPeriodos !== 'undefined') ? ventasPeriodos : [];
            return null;
        }
        function _asignarMovida(k, v) {
            if (k === 'recetas')        { recetas = v; if (typeof _migrarRecetasNomenclatura === 'function') _migrarRecetasNomenclatura(recetas); if (typeof _consolidarRecetasDuplicadas === 'function') _consolidarRecetasDuplicadas(recetas, 'IndexedDB'); }
            else if (k === 'compras')        compras = v;
            else if (k === 'movimientos')    movimientos = v;
            else if (k === 'ventas')         ventas = v;
            else if (k === 'ventasPeriodos') ventasPeriodos = v;
        }
        let _verificandoMovidas = Promise.resolve();
        /** Tras el guardado en IndexedDB: verifica clave por clave y solo entonces quita la copia de localStorage. */
        function _verificarMovidas(pIdb) {
            _verificandoMovidas = _verificandoMovidas.then(function() { return pIdb; }).then(async function() {
                let todo = !!_idb;
                for (const k of LS_SOLO_IDB) {
                    const texto = JSON.stringify(_valorMovida(k));
                    // Una verificación anterior solo vale con IndexedDB disponible: sin él, la copia de localStorage se conserva.
                    let ok = !!_idb && _textoVerificado[k] === texto;
                    if (!ok && _idb) {
                        const enIdb = await _idbGet(k);
                        ok = enIdb !== null && JSON.stringify(enIdb) === texto;
                    }
                    if (ok) {
                        _textoVerificado[k] = texto;
                        try { localStorage.removeItem('inventarioApp_' + k); } catch (_) {}
                    } else {
                        todo = false;
                        delete _textoVerificado[k];
                        try { localStorage.setItem('inventarioApp_' + k, texto); } catch (e) { console.warn('[LS] No cupo la copia de ' + k + ' (sigue en memoria y en IndexedDB):', e); }
                    }
                }
                _lsLigero = todo;
                try { localStorage.setItem('inventarioApp_lsLigero', todo ? String(Date.now()) : '0'); } catch (_) {}
                return todo;
            }).catch(function(e) { console.warn('[LS] Verificación de copias falló; se conserva localStorage:', e); _lsLigero = false; return false; });
            return _verificandoMovidas;
        }
        /** Arranque: lo que ya no está en localStorage se toma de IndexedDB (aunque tenga más de 60 días). */
        async function _rellenarMovidasDesdeIDB(idbData) {
            const rellenadas = [];
            for (const k of LS_SOLO_IDB) {
                let enLs = null;
                try { enLs = localStorage.getItem('inventarioApp_' + k); } catch (_) {}
                if (enLs !== null) continue;                    // localStorage trae su copia: manda la lógica de siempre
                let v = idbData && Array.isArray(idbData[k]) ? idbData[k] : null;
                if (!v) v = await _idbGet(k);
                if (Array.isArray(v)) { _asignarMovida(k, v); rellenadas.push(k + ' (' + v.length + ')'); }
            }
            if (rellenadas.length) console.info('[Init] Tomado de IndexedDB (sin copia en localStorage): ' + rellenadas.join(', '));
            return rellenadas;
        }
        window._rellenarMovidasDesdeIDB = _rellenarMovidasDesdeIDB;

        /**
         * v5.63 — estado REAL del almacenamiento, para la pantalla «Almacenamiento» y el aviso.
         * Cada cifra dice de dónde sale; lo que el navegador no informa se devuelve como null (nunca se inventa).
         */
        async function estadoAlmacenamiento() {
            const ls = estimateStorageChars();
            const r = {
                localStorage: { caracteres: ls, capacidad: LS_CAPACIDAD_CARACTERES, fraccion: ls / LS_CAPACIDAD_CARACTERES, claves: _topStorageKeysCaracteres(5), ligero: _lsLigero },
                origen: null, desglose: null, cacheApp: null,
                indexedDB: !!_idb,
                pendientes: { cola: Array.isArray(typeof _syncQueue !== 'undefined' ? _syncQueue : null) ? _syncQueue.filter(function(e) { return e && e.estado === 'pendiente'; }).length : null,
                              conteoSinSubir: (function() { try { return localStorage.getItem('inventarioApp_auditSyncPending') === '1'; } catch (_) { return null; } })() },
                enLinea: typeof navigator !== 'undefined' ? navigator.onLine : null
            };
            try {
                if (navigator.storage && navigator.storage.estimate) {
                    const e = await navigator.storage.estimate();
                    r.origen = { usado: e.usage, cuota: e.quota };
                    if (e.usageDetails) r.desglose = e.usageDetails;   // solo Chromium: indexedDB, caches, serviceWorkerRegistrations…
                }
            } catch (_) {}
            try {
                if (typeof caches !== 'undefined') {
                    const nombres = await caches.keys();
                    r.cacheApp = { nombres: nombres, n: nombres.length };
                }
            } catch (_) {}
            return r;
        }
        window.estadoAlmacenamiento = estadoAlmacenamiento;

        // HOTFIX 4.22 — movimientos es una caché DERIVADA, no una fuente de
        // verdad: _asientosDesdeCompra() (js/88-compras.js) la reconstruye por
        // completo desde `compras` en cualquier momento, y
        // existenciaEntradasSemana() (js/47-existencia.js) solo lee la semana
        // en curso. Una entrada de una semana ya cerrada no la vuelve a usar
        // nadie — es peso muerto que, sin este recorte, creció sin límite
        // desde FASE 4 (a diferencia de `inventories`/`orders`, que sí tienen
        // su botón de "Eliminar historial"). Esto —no el historial de
        // inventarios, que HOTFIX 4.20 ya dejó en cero— es lo que de verdad
        // llenaba el ~5 MB de localStorage.
        //
        // Se conservan la semana en curso y la anterior (margen para relojes
        // de dispositivos ligeramente desincronizados). `compras`, la fuente
        // de verdad real, nunca se toca aquí — de ahí se puede reconstruir
        // `movimientos` completo si algún día hiciera falta.
        function _movimientosRecortar() {
            if (typeof movimientos === 'undefined' || !Array.isArray(movimientos) || !movimientos.length) return;
            if (typeof semanaId !== 'function') return; // defensivo: sin esta función no hay corte seguro
            var hoy = semanaId(new Date());
            if (!hoy) return;
            var corte = (typeof semanaAnterior === 'function') ? semanaAnterior(hoy) : hoy;
            if (!corte) corte = hoy;
            var antes = movimientos.length;
            movimientos = movimientos.filter(function(m) {
                // Defensivo: una entrada sin semanaId reconocible nunca se descarta
                // (mejor conservar de más que perder algo que no sabemos fechar).
                return !m || !m.semanaId || m.semanaId >= corte;
            });
            if (movimientos.length !== antes) {
                console.info('[LS] movimientos recortado: ' + antes + ' → ' + movimientos.length +
                             ' (se conservan semana en curso y anterior; `compras` queda intacto).');
            }
        }

        // Guard de reentrada para _applyCloudData — previene que dos snapshots simultáneos
        // la ejecuten en paralelo y dejen el estado inconsistente (FIX 7).
        // BUG-H9 FIX: el guard se resetea en finally para no quedar bloqueado ante excepciones.
        let _applyingCloudData = false;

        /**
         * saveToLocalStorage(opts)
         * @param {object} [opts]
         * @param {boolean} [opts.skipSyncTrigger=false] - Si true, no dispara syncToCloud.
         *   Usar cuando la llamada viene de _applyCloudData para evitar el loop:
         *   cloud → _applyCloudData → saveToLocalStorage → syncToCloud → cloud… (FIX 8)
         */
        function saveToLocalStorage(opts) {
            // HOTFIX 4.22 — se recorta ANTES de guardar, para que tanto IDB
            // como localStorage reciban ya la versión liviana (ver
            // _movimientosRecortar más arriba: es una caché derivada, segura
            // de recortar, nunca la fuente de verdad).
            _movimientosRecortar();

            // ══════════════════════════════════════════════════════════════════
            // CORRECCIÓN 1: IDB como almacenamiento PRINCIPAL.
            // _idbSaveAll() se dispara PRIMERO (asíncrono, no bloquea).
            // LocalStorage escribe después como capa secundaria de compatibilidad.
            // Si LS falla por cuota, IDB ya tiene los datos seguros.
            // ══════════════════════════════════════════════════════════════════
            const _pIdb = _idbSaveAll(); // IDB principal, LS secundario (v5.63: la promesa se usa para verificar las copias)

            // ── FIX-PRIORITY: Entradas ordenadas por PRIORIDAD CRÍTICA.
            // Si el almacenamiento se llena, los datos más importantes se salvan primero.
            // ANTES: inventories (histórico grande) estaba en posición 3 → bloqueaba todo lo demás.
            // AHORA: inventories va al final porque puede recortarse sin perder el conteo activo.
            // ─────────────────────────────────────────────────────────────────────────────────
            // TIER 1 — CRÍTICO: Conteo activo. Nunca puede perderse.
            // TIER 2 — IMPORTANTE: Catálogo de productos y estado de auditoría.
            // TIER 3 — UTILITARIO: UI state que puede reconstruirse.
            // TIER 4 — HISTÓRICO: Puede crecer indefinidamente; va al final.
            const entries = [
                // ── TIER 1: Conteos (máxima prioridad) ──────────────────────────────────
                ['inventarioApp_inventarioConteo',         JSON.stringify(inventarioConteo)],
                ['inventarioApp_myAuditoriaConteo',        JSON.stringify(myAuditoriaConteo)],
                ['inventarioApp_auditoriaConteo',          JSON.stringify(auditoriaConteo)],
                ['inventarioApp_auditoriaConteoPorUsuario',JSON.stringify(auditoriaConteoPorUsuario)],
                // ── TIER 2: Catálogo y estado de auditoría ───────────────────────────────
                ['inventarioApp_products',                 JSON.stringify(products)],
                ['inventarioApp_auditoriaStatus',          JSON.stringify(auditoriaStatus)],
                ['inventarioApp_myAuditoriaStatus',        JSON.stringify(myAuditoriaStatus)],
                // D — quién finalizó cada área y cuándo (acompaña al estado)
                ['inventarioApp_myAuditoriaFinalizadas',   JSON.stringify(
                    (typeof myAuditoriaFinalizadas !== 'undefined' && myAuditoriaFinalizadas)
                        ? myAuditoriaFinalizadas : {})],
                ['inventarioApp_myAuditoriaUnlocks',       JSON.stringify(myAuditoriaUnlocks)],
                ['inventarioApp_auditoriaSessionId',       _auditoriaSessionId || ''],
                // FASE 4 — compras y movimientos. Van en TIER 2: no son el conteo
                // activo, pero sí son documentos ya confirmados por el servidor
                // (compras/{compraId} es inmutable) que no deben perderse entre
                // sesiones si el dispositivo se queda sin red antes de recargar.
                ['inventarioApp_compras',                  JSON.stringify(compras)],
                ['inventarioApp_movimientos',              JSON.stringify(movimientos)],
                ['inventarioApp_costosUltimos',            JSON.stringify(costosUltimos)],
                // RECETARIO-1 — respaldo local del bill of materials, mismo
                // TIER que products (catálogo): no es el conteo activo, pero
                // sí datos ya publicados que no deben perderse entre sesiones.
                ['inventarioApp_recetas',                  JSON.stringify(
                    (typeof recetas !== 'undefined') ? recetas : [])],
                ['inventarioApp_ventas',                   JSON.stringify(
                    (typeof ventas !== 'undefined') ? ventas : [])],
                ['inventarioApp_ventasSemanaId',           JSON.stringify(
                    (typeof ventasSemanaId !== 'undefined') ? ventasSemanaId : null)],
                ['inventarioApp_ventasPeriodos',           JSON.stringify(
                    (typeof ventasPeriodos !== 'undefined') ? ventasPeriodos : [])],
                // ── TIER 3: Estado de UI ─────────────────────────────────────────────────
                ['inventarioApp_cart',                     JSON.stringify(cart)],
                ['inventarioApp_activeTab',                activeTab],
                ['inventarioApp_selectedGroup',            selectedGroup],
                ['inventarioApp_selectedArea',             selectedArea],
                ['inventarioApp_searchTerm',               searchTerm],
                ['inventarioApp_auditoriaView',            auditoriaView],
                ['inventarioApp_auditoriaAreaActiva',      auditoriaAreaActiva || ''],
                ['inventarioApp_expandedInventories',      JSON.stringify(Array.from(expandedInventories))],
                // BUG-3 FIX: cicloEstado y cicloInfo nunca estaban en este array.
                // Antes solo se guardaban vía setCicloEstado() directamente.
                // Si algo fallaba en setCicloEstado (ej. cuota llena en ese momento),
                // el estado del ciclo se perdía entre sesiones.
                // Ahora se guardan aquí como respaldo adicional.
                ['inventarioApp_cicloEstado',              inventarioCicloEstado || 'ABIERTO'],
                ['inventarioApp_cicloInfo',                JSON.stringify(inventarioCicloInfo || {})],
                // ── TIER 4: Histórico (puede ser grande; al final) ───────────────────────
                ['inventarioApp_orders',                   JSON.stringify(orders)],
                ['inventarioApp_inventories',              JSON.stringify(inventories)],
            ];

            // Marca temporal (resolución de conflictos: último-gana)
            const nowMs = Date.now();
            entries.push(['inventarioApp_lastModified', String(nowMs)]);

            // v5.63 — recetas, compras, movimientos y ventas: si IndexedDB ya tiene, VERIFICADO, lo mismo que la memoria,
            // no se escribe la segunda copia en localStorage (ver LS_SOLO_IDB). Si no hay verificación, se escribe como siempre.
            if (_lsLigero) {
                const _soloIdb = {};
                LS_SOLO_IDB.forEach(function(k) { _soloIdb['inventarioApp_' + k] = true; });
                for (let i = entries.length - 1; i >= 0; i--) if (_soloIdb[entries[i][0]]) entries.splice(i, 1);
            }

            // Aviso de almacenamiento (una vez por sesión). v5.63: se mide en CARACTERES contra la capacidad real de
            // localStorage (5,242,880) y solo avisa al 80 % REAL. Antes «99 %» era en realidad ≈ 50 %: contaba 2 bytes por
            // carácter contra 5 MB (ver LS_CAPACIDAD_CARACTERES). Antes de avisar se intenta liberar lo seguro: rotar los
            // respaldos internos viejos (que además ya viven en IndexedDB) y quitar las copias duplicadas verificadas.
            if (!_lsQuotaWarned) {
                let usados = estimateStorageChars();
                if (usados > LS_CAPACIDAD_CARACTERES * LS_AVISO_FRACCION) {
                    const liberados = typeof _liberarEspacioEmergencia === 'function' ? _liberarEspacioEmergencia() : 0;
                    if (liberados > 0) usados = estimateStorageChars();
                    if (usados > LS_CAPACIDAD_CARACTERES * LS_AVISO_FRACCION) {
                        _lsQuotaWarned = true;
                        const top = _topStorageKeysCaracteres(2)
                            .map(function(x) { return x.nombre + ' ≈ ' + Math.round(x.caracteres / 1024) + ' KB'; })
                            .join(', ');
                        showNotification('⚠️ El respaldo local del navegador está al ' + Math.round(usados / LS_CAPACIDAD_CARACTERES * 100)
                            + ' % de su límite de 5 MB' + (top ? ' (' + top + ')' : '') + '. Tus datos están a salvo en IndexedDB y en la nube; '
                            + 'no borres nada. Más → Sistema → Almacenamiento muestra el detalle.');
                    }
                }
            }

            // HOTFIX 4.25 — antes, un fallo de cuota en CUALQUIER clave que no
            // fuera inventories/orders/inventarioConteo/myAuditoriaConteo hacía
            // `break`: cortaba el resto del guardado, incluyendo claves que van
            // DESPUÉS en este mismo array y que sí importan —
            // inventarioApp_cicloEstado / inventarioApp_cicloInfo (si hay un
            // inventario abierto) y todo TIER 4. Cada clave es una entrada
            // independiente de localStorage (no hay atomicidad entre ellas que
            // proteger deteniéndose), así que seguir probando las siguientes —
            // más chicas, más prioritarias — nunca puede perder más de lo que
            // ya se perdió con la que falló. "Cero pérdida de datos" pide
            // `continue`, no `break`.
            let _avisoGenericoMostrado = false;
            for (const [key, value] of entries) {
                try {
                    localStorage.setItem(key, value);
                } catch (e) {
                    // ── FIX-RECOVERY: Cuota excedida → intentar liberar espacio automáticamente.
                    // Estrategia: recortar el histórico (inventories) a las últimas 5 entradas
                    // y reintentar UNA sola vez. El histórico es el dato más grande y menos
                    // crítico. Los conteos y productos se salvan antes (TIER 1/2) y ya están OK.
                    console.error('[LS] Cuota excedida al guardar "' + key + '". Intentando liberar espacio…', e);
                    let recovered = false;
                    if (key === 'inventarioApp_inventories' || key === 'inventarioApp_orders') {
                        try {
                            // Recortar historial a las últimas 5 entradas y reintentar
                            if (key === 'inventarioApp_inventories' && inventories.length > 5) {
                                const trimmed = inventories.slice(-5);
                                localStorage.setItem(key, JSON.stringify(trimmed));
                                recovered = true;
                                showNotification('⚠️ Historial recortado para liberar espacio. Exporta datos ahora.');
                                console.warn('[LS] Inventories recortado a 5 entradas para liberar cuota.');
                            } else if (key === 'inventarioApp_orders' && orders.length > 10) {
                                const trimmed = orders.slice(-10);
                                localStorage.setItem(key, JSON.stringify(trimmed));
                                recovered = true;
                                showNotification('⚠️ Pedidos recortados para liberar espacio. Exporta datos ahora.');
                            }
                        } catch (e2) {
                            console.error('[LS] Recuperación falló:', e2);
                        }
                    }
                    if (!recovered) {
                        if (key === 'inventarioApp_inventarioConteo' || key === 'inventarioApp_myAuditoriaConteo') {
                            showNotification('🚨 CRÍTICO: El conteo activo no pudo guardarse. Exporta datos INMEDIATAMENTE.');
                        } else if (!_avisoGenericoMostrado) {
                            // Un solo aviso genérico por ciclo de guardado, aunque fallen
                            // varias claves — evita una cascada de notificaciones repetidas.
                            _avisoGenericoMostrado = true;
                            showNotification('⚠️ Error al guardar datos. Exporta un respaldo inmediatamente.');
                        }
                        // HOTFIX 4.25: antes era `break` — ver comentario arriba del for.
                        continue;
                    }
                }
            }

            // ── FIX-BACKUP: Crear snapshot de emergencia periódico ───────────────────────
            // Un backup de los datos críticos bajo una clave separada garantiza que,
            // si la próxima sesión arranca con localStorage corrupto o vacío, se puede
            // recuperar el estado de la última sesión buena.
            // Solo se escribe si pasaron ≥ 2 minutos desde el último backup.
            try {
                const lastBackup = parseInt(localStorage.getItem('inventarioApp_lastBackupTs') || '0', 10);
                if ((nowMs - lastBackup) >= 2 * 60 * 1000) {
                    const snapshot = JSON.stringify({
                        products:         products,
                        inventarioConteo: inventarioConteo,
                        myAuditoriaConteo:myAuditoriaConteo,
                        auditoriaConteo:  auditoriaConteo,
                        auditoriaStatus:  auditoriaStatus,
                        _ts:              nowMs
                    });
                    localStorage.setItem('inventarioApp_emergencySnapshot', snapshot);
                    localStorage.setItem('inventarioApp_lastBackupTs', String(nowMs));
                }
            } catch (_) { /* si falla el backup, no interrumpir */ }

            // ── Disparar sync a la nube SOLO si los datos cambiaron ──────────
            const newHash = _computeDataHash();
            if (newHash !== _lastDataHash) {
                _lastDataHash = newHash;
                _cloudSyncPending = true;
                updateCloudSyncBadge('pending');
                const skipSync = opts && opts.skipSyncTrigger;
                if (!skipSync && navigator.onLine && _db) {
                    clearTimeout(saveToLocalStorage._syncTimer);
                    saveToLocalStorage._syncTimer = setTimeout(() => syncToCloud(), 900);
                }
            }
            // v5.63 — terminado el guardado en IndexedDB, se verifican las copias y solo entonces se quita la de localStorage.
            _verificarMovidas(_pIdb);
            // BUG-4 FIX: eliminada llamada redundante a _saveConteoToIDB() que
            // existía aquí. _idbSaveAll() al inicio de esta función ya cubre
            // todos los datos (incluyendo conteos). Doble escritura innecesaria.
        }
        saveToLocalStorage._syncTimer = null;

        // ══════════════════════════════════════════════════════════════════════
        //  88b — PUENTE PORTAL → COMPRAS (aprobado por Eduardo, 23-dic-2026)
        //  ────────────────────────────────────────────────────────────────────
        //  Para qué: cargar en Compras las Entradas de Mercancía del portal de
        //  operaciones SIN pasar por un archivo descargado. Quien tiene abierto
        //  el portal (Eduardo, o Claude desde su Chrome) lee las entradas tal
        //  como las entrega el portal y se las pasa a
        //  comprasPrevisualizarDesdePortal(entradas).
        //
        //  Qué hace: convierte cada entrada en las MISMAS filas que trae el
        //  Excel "Entrada de mercancía" (Folio, Doc SAP, Proveedor, Fecha,
        //  Código, Artículo, UoM, Almacén, Cantidad, Precio, Total línea) y las
        //  manda por el camino de siempre:
        //      _parsearExcelCompras → comprasFusionarParseos → vista previa
        //      → comprasVerificarDuplicados → Confirmar (confirmarImportacionCompras)
        //  Nada se guarda hasta que alguien presiona Confirmar en la vista previa.
        //
        //  Qué NO cambia: guardado (guardarCompra), folios (id determinista por
        //  Doc SAP / folio del portal), reglas de Firestore, detección de
        //  duplicados, clasificación ni fecha de ingreso.
        //
        //  Costo: igual que el Excel, Precio = precio de lista (sin descuento ni
        //  IVA) y Total línea = Cantidad × Precio. El descuento se decide aparte.
        //
        //  Solo entran entradas Enviadas a SAP (status 'synced'): borradores,
        //  pendientes o canceladas se ignoran y se avisa.
        // ══════════════════════════════════════════════════════════════════════

        /** Texto "CÓDIGO — NOMBRE" como lo trae el Excel (lo lee _parsearCodigoNombre). */
        function _puenteCodigoNombre(codigo, nombre) {
            var c = String(codigo == null ? '' : codigo).trim();
            var n = String(nombre == null ? '' : nombre).trim();
            if (c && n) return c + ' — ' + n;
            return c || n;
        }

        /** Número del portal (viene como texto "20.521458"); null si no es número. */
        function _puenteNumero(v) {
            if (typeof v === 'number') return isFinite(v) ? v : null;
            if (v === null || v === undefined || v === '') return null;
            var n = parseFloat(String(v).replace(/,/g, '').trim());
            return isFinite(n) ? n : null;
        }

        /**
         * Capa pura: entradas del portal → filas con las columnas del Excel.
         * `entradas` = objetos de entrada del portal (los mismos campos que
         * devuelve el portal: id, supplier_code, supplier_name, doc_date,
         * warehouse_code, warehouse_name, sap_doc_num, status, items[...]).
         * Devuelve { filas, omitidas:[{id, motivo}] }.
         */
        function comprasFilasDesdePortal(entradas) {
            var filas = [], omitidas = [];
            (Array.isArray(entradas) ? entradas : []).forEach(function(e) {
                if (!e || typeof e !== 'object') { omitidas.push({ id: null, motivo: 'entrada vacía' }); return; }
                var id = e.id;
                if (id === undefined || id === null || String(id).trim() === '') { omitidas.push({ id: null, motivo: 'sin folio' }); return; }
                if (e.status !== 'synced') { omitidas.push({ id: id, motivo: 'no está enviada a SAP (' + (e.status || 'sin estado') + ')' }); return; }
                if (e.cancelled_at) { omitidas.push({ id: id, motivo: 'cancelada en el portal' }); return; }
                var items = Array.isArray(e.items) ? e.items : [];
                if (!items.length) { omitidas.push({ id: id, motivo: 'sin partidas' }); return; }

                var proveedor = _puenteCodigoNombre(e.supplier_code, e.supplier_name);
                var docSap = (e.sap_doc_num !== undefined && e.sap_doc_num !== null && String(e.sap_doc_num).trim() !== '')
                    ? String(e.sap_doc_num).trim() : '';
                items.forEach(function(it) {
                    if (!it) return;
                    var cantidad = _puenteNumero(it.quantity);
                    var precio   = _puenteNumero(it.price);
                    var almCod   = (it.warehouse_code !== undefined && it.warehouse_code !== null && String(it.warehouse_code) !== '')
                        ? it.warehouse_code : e.warehouse_code;
                    var almNom   = it.warehouse_name || e.warehouse_name || '';
                    filas.push({
                        'Folio': String(id),
                        'Doc SAP': docSap,
                        'Proveedor': proveedor,
                        'Fecha': e.doc_date || '',
                        'Código': it.item_code,
                        'Artículo': it.item_name,
                        'UoM': it.uom_code,
                        'Almacén': _puenteCodigoNombre(almCod, almNom),
                        // Lo que no es número se deja tal cual: _normalizarLineaCompra
                        // lo reporta como incidencia en la vista previa (no se inventa).
                        'Cantidad': cantidad === null ? it.quantity : cantidad,
                        'Precio': precio === null ? it.price : precio,
                        'Total línea': (cantidad !== null && precio !== null) ? Math.round(cantidad * precio * 100) / 100 : ''
                    });
                });
            });
            return { filas: filas, omitidas: omitidas };
        }

        /**
         * Abre la vista previa de Compras con entradas del portal.
         * Mismo flujo y mismos controles que "Importar archivo".
         * Devuelve un resumen { ok, entradas, omitidas } para quien la llama.
         */
        async function comprasPrevisualizarDesdePortal(entradas) {
            if (typeof hasPermission === 'function' && !hasPermission('purchases.import')) {
                showNotification('🔒 Solo quien puede importar compras puede usar el puente del portal');
                return { ok: false, motivo: 'sin_permiso' };
            }
            var conv = comprasFilasDesdePortal(entradas);
            if (!conv.filas.length) {
                showNotification('⚠️ El portal no trajo entradas para importar'
                    + (conv.omitidas.length ? ' (' + conv.omitidas.length + ' omitida(s))' : ''));
                return { ok: false, motivo: 'sin_entradas', omitidas: conv.omitidas };
            }
            var p0 = _parsearExcelCompras(conv.filas);
            (p0.grupos || []).forEach(function(g) { g.origen = 'portal'; });
            var folios = (p0.grupos || []).map(function(g) { return g.folio; }).filter(Boolean);
            var nombre = 'Portal de operaciones' + (folios.length ? ' · folio' + (folios.length > 1 ? 's ' : ' ') + folios.join(', ') : '');
            var parsed = comprasFusionarParseos([{ nombre: nombre, clave: 'portal|' + folios.join(','), parsed: p0 }]);
            parsed.desdeCarpeta = false;
            parsed.desdePortal = true;
            parsed.omitidasPortal = conv.omitidas;
            comprasAplicarFechaDocumento(parsed);   // v5.65 — fecha de ingreso = fecha del documento
            _comprasClasificacionInicial(parsed);   // v5.74
            parsed.verificando = true;
            _comprasImportPendiente = parsed;
            comprasImportView = 'vista_previa';
            renderTab();
            if (conv.omitidas.length) {
                showNotification('⚠️ ' + conv.omitidas.length + ' entrada(s) del portal no se tomaron: '
                    + conv.omitidas.map(function(o) { return (o.id || '?') + ' ' + o.motivo; }).join('; '));
            }
            try {
                await comprasVerificarDuplicados(parsed);
            } catch (err) {
                console.warn('[Compras/puente] Verificación de duplicados falló:', err);
                parsed.verificando = false;
                parsed.verificacionCompleta = false;
            }
            if (_comprasImportPendiente === parsed) renderTab();
            return {
                ok: true,
                entradas: parsed.grupos.map(function(g) {
                    return { compraId: g.compraId, folio: g.folio, proveedor: g.proveedorNombre, fecha: g.fecha,
                             lineas: g.totalLineas, importe: g.importe,
                             bloqueada: !!(g.duplicado && g.duplicado.bloquea),
                             incidencias: (g.incidencias || []).length };
                }),
                omitidas: conv.omitidas
            };
        }

        window.comprasFilasDesdePortal = comprasFilasDesdePortal;
        window.comprasPrevisualizarDesdePortal = comprasPrevisualizarDesdePortal;

        // ══════════════════════════════════════════════════════════════════════
        //  v5.64 — EXPORTAR COMPRAS A EXCEL («Costos de compra»)
        //  ────────────────────────────────────────────────────────────────────
        //  Encargo de Eduardo (30-nov-2026): opción del menú ⋮ de Compras que
        //  descargue, en Excel, TODAS las líneas de insumos ingresadas, con el
        //  mismo formato que el reporte de ejemplo «costos_compra.xlsx»:
        //
        //    Hoja «Costos de compra», una fila por línea de compra:
        //      Fecha · Tipo · Documento · Proveedor · Código · Descripción ·
        //      Clasificación · Excluido · Almacén · Nombre almacén · Cantidad · Importe
        //    + fila final  K = «TOTAL»  ·  L = suma del Importe.
        //    Encabezado en negritas, blanco sobre azul #1E3A5F, centrado; fila 1
        //    fija; Fecha yyyy-mm-dd; Cantidad #,##0.00; Importe "$"#,##0.00;
        //    los mismos anchos de columna del ejemplo.
        //
        //  DE DÓNDE SALE CADA COLUMNA (el modelo de js/88-compras.js):
        //    Fecha           compra.fecha (fecha del documento SAP; la captura
        //                    manual guarda ahí su fecha de ingreso).
        //    Tipo            «Entrada» — la app solo registra entradas.
        //    Documento       Doc SAP; si no lo hay (captura manual o export sin
        //                    Doc SAP), el Folio. Siempre TEXTO.
        //    Proveedor       compra.proveedorNombre.
        //    Código          línea.productoId (código SAP). Siempre TEXTO: un
        //                    código «0012» no puede volverse 12.
        //    Descripción     línea.descripcionSap (lo que dijo SAP); si falta,
        //                    el nombre del catálogo.
        //    Clasificación   v5.74: «Inventario» (producto del catálogo), «Gasto» u «Otros» (fuera del catálogo; se elige al importar).
        //    Excluido        «No» — solo se exportan entradas vigentes.
        //    Almacén         «12» y «BARRA MOCHOMOS MONTERREY»: el único almacén
        //                    de SAP que BarInventory importa (D-2).
        //    Cantidad        línea.cantidadDocumento (factor 1 en esta fase).
        //    Importe         línea.importe; si falta, cantidad × costo unitario.
        //
        //  QUÉ ENTRA: exactamente el ALCANCE del resumen de la pantalla — el
        //  rango de fechas de ingreso elegido (o, sin rango, todo lo cargado en
        //  el dispositivo) y el proveedor elegido. La búsqueda de texto NO
        //  recorta el archivo (tampoco recorta el resumen). Las entradas
        //  CANCELADAS no se exportan: no suman al Total de la app y tampoco al
        //  del Excel. Así, el TOTAL del archivo = «Total compras» de la pantalla.
        //
        //  POR QUÉ EL XLSX SE ARMA A MANO: la edición gratuita de SheetJS
        //  (0.20.3, la que trae la app) escribe formatos numéricos pero NO
        //  negritas, colores de relleno ni paneles fijos. Para reproducir el
        //  formato del ejemplo, este módulo escribe el XML de la hoja y de los
        //  estilos y solo usa el compresor zip de SheetJS (XLSX.CFB).
        //
        //  SOLO LEE. No escribe en compras, movimientos, costos, localStorage
        //  ni Firestore. NUNCA un archivo incompleto en silencio: si el rango
        //  sigue consultándose, no se exporta; si quedó parcial o recortado,
        //  se pide confirmar y el archivo lleva una hoja «Información».
        // ══════════════════════════════════════════════════════════════════════

        var COMPRAS_EXPORT_COLUMNAS = ['Fecha', 'Tipo', 'Documento', 'Proveedor', 'Código', 'Descripción',
                                       'Clasificación', 'Excluido', 'Almacén', 'Nombre almacén', 'Cantidad', 'Importe'];
        // Mismos anchos que el ejemplo (unidades de carácter de Excel).
        var COMPRAS_EXPORT_ANCHOS = [12, 10, 12, 32, 14, 40, 14, 10, 12, 24, 12, 14];
        var COMPRAS_EXPORT_HOJA = 'Costos de compra';
        var COMPRAS_EXPORT_ALMACEN_NOMBRE = 'BARRA MOCHOMOS MONTERREY';
        var _cpExport = { enCurso: false, menu: false };

        function _cpRed(n, dec) {
            var f = Math.pow(10, dec);
            return Math.round((Number(n) || 0) * f) / f;
        }

        // ── Capa pura (se prueba aislada, sin DOM ni Firebase) ───────────────

        /**
         * comprasExportFilas(lista, catalogo)
         * Una fila por línea de cada compra vigente, en el orden de la
         * pantalla (fecha de ingreso más reciente primero) y, dentro de cada
         * compra, en el orden en que SAP trajo las líneas.
         * @returns {{ filas, total, documentos, canceladas, sinFecha }}
         */
        function comprasExportFilas(lista, catalogo) {
            var cat = Array.isArray(catalogo) ? catalogo : [];
            var porId = {};
            cat.forEach(function(p) { if (p && p.id !== undefined && p.id !== null) porId[String(p.id)] = p; });
            var base = Array.isArray(lista) ? lista.filter(function(c) { return !!c; }) : [];
            var vigentes = base.filter(function(c) { return c.cancelada !== true; });
            var ordenadas = (typeof _comprasOrdenadas === 'function') ? _comprasOrdenadas(vigentes) : vigentes.slice();
            var filas = [], totalCent = 0, sinFecha = 0, documentos = 0;

            ordenadas.forEach(function(c) {
                var lineas = Array.isArray(c.lineas) ? c.lineas : [];
                if (!lineas.length) return;
                documentos++;
                var fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(c.fecha || '')) ? String(c.fecha)
                          : (/^\d{4}-\d{2}-\d{2}$/.test(String(c.fechaIngreso || '')) ? String(c.fechaIngreso) : '');
                if (!fecha) sinFecha++;
                var docSap = (c.docSap !== undefined && c.docSap !== null) ? String(c.docSap).trim() : '';
                var documento = docSap || String(c.folio == null ? '' : c.folio).trim();
                lineas.forEach(function(l) {
                    if (!l) return;
                    var codigo = String(l.productoId == null ? '' : l.productoId).trim();
                    var p = porId[codigo];
                    var cantidad = Number(l.cantidadDocumento);
                    if (!isFinite(cantidad)) cantidad = Number(l.cantidadInventario);
                    if (!isFinite(cantidad)) cantidad = 0;
                    var importe = Number(l.importe);
                    if (l.importe === null || l.importe === undefined || l.importe === '' || !isFinite(importe)) {
                        importe = cantidad * (Number(l.costoUnitario) || 0);
                    }
                    importe = _cpRed(importe, 2);
                    totalCent += Math.round(importe * 100);
                    filas.push({
                        fecha:         fecha,
                        tipo:          'Entrada',
                        documento:     documento,
                        proveedor:     String(c.proveedorNombre || 'Sin proveedor'),
                        codigo:        codigo,
                        descripcion:   String(l.descripcionSap || (p && p.name) || codigo),
                        clasificacion: COMPRAS_CLASE_ETQ[compraClaseLinea(l)],   // v5.74 — Inventario · Gasto · Otros (antes fijo «Inventario»)
                        excluido:      'No',
                        almacen:       ALMACEN_BARRA_CODIGO,
                        almacenNombre: COMPRAS_EXPORT_ALMACEN_NOMBRE,
                        cantidad:      _cpRed(cantidad, 3),
                        importe:       importe
                    });
                });
            });
            return { filas: filas, total: totalCent / 100, documentos: documentos,
                     canceladas: base.length - vigentes.length, sinFecha: sinFecha };
        }

        /** Nombre del archivo: el periodo exportado, o la fecha LOCAL de hoy. */
        function comprasExportNombre(desde, hasta, hoy) {
            var d = hoy || new Date();
            var p = function(n) { return (n < 10 ? '0' : '') + n; };
            var ok = function(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); };
            var a = ok(desde) ? String(desde) : '', b = ok(hasta) ? String(hasta) : '';
            var periodo;
            if (a && b) periodo = a === b ? a : a + '_a_' + b;
            else if (a) periodo = 'desde_' + a;
            else if (b) periodo = 'hasta_' + b;
            else periodo = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
            return 'Costos_compra_' + periodo + '.xlsx';
        }

        /** 'YYYY-MM-DD' → número de serie de Excel (días desde 1899-12-30), sin husos horarios. */
        function _cpSerialExcel(iso) {
            var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
            if (!m) return null;
            return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569;
        }

        /** Texto seguro para XML: escapa y quita los caracteres de control que Excel rechaza. */
        function _cpXml(s) {
            return String(s == null ? '' : s)
                .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
                .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }

        function _cpCol(i) {
            var s = '', n = i + 1;
            while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
            return s;
        }

        /** Número como lo escribe el XML (sin notación científica para cifras normales). */
        function _cpNum(n) {
            var v = Number(n);
            return isFinite(v) ? String(v) : '0';
        }

        // Índices de cellXfs en _cpEstilosXml (el orden importa).
        var _CP_S = { normal: 0, encabezado: 1, fecha: 2, cantidad: 3, importe: 4, totalEtq: 5, totalImporte: 6, infoEtq: 7, texto: 8 };

        function _cpEstilosXml() {
            return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                + '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/>'
                + '<numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0.00"/></numFmts>'
                + '<fonts count="3">'
                +   '<font><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>'
                +   '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>'
                +   '<font><b/><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>'
                + '</fonts>'
                + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
                +   '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/><bgColor indexed="64"/></patternFill></fill></fills>'
                + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
                + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
                + '<cellXfs count="9">'
                +   '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
                +   '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
                +   '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
                +   '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
                +   '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
                +   '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
                +   '<xf numFmtId="165" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>'
                +   '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>'
                +   '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>'
                + '</cellXfs>'
                + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
                + '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"/>'
                + '</styleSheet>';
        }

        /**
         * comprasExportArchivos(filas, total, info)
         * Arma el contenido del .xlsx (sin comprimir): { ruta: textoXml }.
         * info: { generado, usuario, periodo, proveedor, avisos[] } — la hoja
         * «Información» solo se agrega si hay avisos (sin avisos, el archivo es
         * idéntico en estructura al ejemplo: una sola hoja).
         */
        function comprasExportArchivos(filas, total, info) {
            info = info || {};
            var avisos = Array.isArray(info.avisos) ? info.avisos : [];
            var sst = [], sstIdx = {}, sstUsos = 0;
            var str = function(s) {
                var k = String(s == null ? '' : s);
                sstUsos++;
                if (!Object.prototype.hasOwnProperty.call(sstIdx, k)) { sstIdx[k] = sst.length; sst.push(k); }
                return sstIdx[k];
            };
            var celdaS = function(ref, s, estilo) { return '<c r="' + ref + '" t="s"' + (estilo ? ' s="' + estilo + '"' : '') + '><v>' + str(s) + '</v></c>'; };
            var celdaN = function(ref, n, estilo) { return '<c r="' + ref + '"' + (estilo ? ' s="' + estilo + '"' : '') + '><v>' + _cpNum(n) + '</v></c>'; };

            // ── Hoja 1: Costos de compra ──
            var nCols = COMPRAS_EXPORT_COLUMNAS.length;
            var ultima = filas.length + 2;                       // encabezado + filas + TOTAL
            var x = [];
            x.push('<row r="1" spans="1:' + nCols + '">');
            COMPRAS_EXPORT_COLUMNAS.forEach(function(t, i) { x.push(celdaS(_cpCol(i) + '1', t, _CP_S.encabezado)); });
            x.push('</row>');
            filas.forEach(function(f, i) {
                var r = i + 2;
                var serial = _cpSerialExcel(f.fecha);
                x.push('<row r="' + r + '" spans="1:' + nCols + '">'
                    + (serial === null ? '' : celdaN('A' + r, serial, _CP_S.fecha))
                    + celdaS('B' + r, f.tipo) + celdaS('C' + r, f.documento) + celdaS('D' + r, f.proveedor)
                    + celdaS('E' + r, f.codigo) + celdaS('F' + r, f.descripcion) + celdaS('G' + r, f.clasificacion)
                    + celdaS('H' + r, f.excluido) + celdaS('I' + r, f.almacen) + celdaS('J' + r, f.almacenNombre)
                    + celdaN('K' + r, f.cantidad, _CP_S.cantidad) + celdaN('L' + r, f.importe, _CP_S.importe)
                    + '</row>');
            });
            // TOTAL: fórmula (se recalcula si alguien corrige una fila) con su
            // valor ya calculado, para que el visor del teléfono lo muestre igual.
            x.push('<row r="' + ultima + '" spans="1:' + nCols + '">'
                + celdaS('K' + ultima, 'TOTAL', _CP_S.totalEtq)
                + '<c r="L' + ultima + '" s="' + _CP_S.totalImporte + '">'
                + (filas.length ? '<f>SUM(L2:L' + (ultima - 1) + ')</f>' : '') + '<v>' + _cpNum(total) + '</v></c>'
                + '</row>');
            var cols = '<cols>' + COMPRAS_EXPORT_ANCHOS.map(function(w, i) {
                return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
            }).join('') + '</cols>';
            var hoja1 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                + '<dimension ref="A1:' + _cpCol(nCols - 1) + ultima + '"/>'
                + '<sheetViews><sheetView tabSelected="1" workbookViewId="0">'
                + '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
                + '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'
                + '<sheetFormatPr defaultRowHeight="14.4"/>' + cols
                + '<sheetData>' + x.join('') + '</sheetData>'
                + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
                + '</worksheet>';

            // ── Hoja 2 (solo con avisos): Información ──
            var hoja2 = null;
            if (avisos.length) {
                var inf = [['Concepto', 'Valor'],
                    ['Generado', info.generado || ''],
                    ['Usuario', info.usuario || ''],
                    ['Periodo', info.periodo || ''],
                    ['Proveedor', info.proveedor || 'Todos'],
                    ['Líneas exportadas', String(filas.length)],
                    ['Total', '$' + Number(total || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })]];
                avisos.forEach(function(a, i) { inf.push(['Aviso ' + (i + 1), a]); });
                var y = inf.map(function(par, i) {
                    var r = i + 1;
                    return '<row r="' + r + '">' + celdaS('A' + r, par[0], i === 0 ? _CP_S.encabezado : _CP_S.infoEtq)
                         + celdaS('B' + r, par[1], i === 0 ? _CP_S.encabezado : _CP_S.texto) + '</row>';
                }).join('');
                hoja2 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                    + '<dimension ref="A1:B' + inf.length + '"/><sheetViews><sheetView workbookViewId="0"/></sheetViews>'
                    + '<sheetFormatPr defaultRowHeight="14.4"/><cols><col min="1" max="1" width="22" customWidth="1"/><col min="2" max="2" width="100" customWidth="1"/></cols>'
                    + '<sheetData>' + y + '</sheetData>'
                    + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
            }

            var hojas = [{ nombre: COMPRAS_EXPORT_HOJA, xml: hoja1 }];
            if (hoja2) hojas.push({ nombre: 'Información', xml: hoja2 });

            var sharedStrings = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + sstUsos + '" uniqueCount="' + sst.length + '">'
                + sst.map(function(s) { return '<si><t xml:space="preserve">' + _cpXml(s) + '</t></si>'; }).join('')
                + '</sst>';

            var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                + '<Default Extension="xml" ContentType="application/xml"/>'
                + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                + hojas.map(function(h, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('')
                + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
                + '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
                + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
                + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
                + '</Types>';
            var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
                + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
                + '</Relationships>';
            var workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                + '<bookViews><workbookView activeTab="0"/></bookViews><sheets>'
                + hojas.map(function(h, i) { return '<sheet name="' + _cpXml(h.nombre) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('')
                + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';
            var wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                + hojas.map(function(h, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('')
                + '<Relationship Id="rId' + (hojas.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
                + '<Relationship Id="rId' + (hojas.length + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
                + '</Relationships>';
            var ahoraIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
            var core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
                + '<dc:title>Costos de compra</dc:title><dc:creator>' + _cpXml(info.usuario || 'BarInventory') + '</dc:creator>'
                + '<dcterms:created xsi:type="dcterms:W3CDTF">' + ahoraIso + '</dcterms:created>'
                + '<dcterms:modified xsi:type="dcterms:W3CDTF">' + ahoraIso + '</dcterms:modified></cp:coreProperties>';
            var app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
                + '<Application>BarInventory</Application></Properties>';

            var archivos = {
                '[Content_Types].xml': ct,
                '_rels/.rels': rels,
                'docProps/core.xml': core,
                'docProps/app.xml': app,
                'xl/workbook.xml': workbook,
                'xl/_rels/workbook.xml.rels': wbRels,
                'xl/styles.xml': _cpEstilosXml(),
                'xl/sharedStrings.xml': sharedStrings
            };
            hojas.forEach(function(h, i) { archivos['xl/worksheets/sheet' + (i + 1) + '.xml'] = h.xml; });
            return archivos;
        }

        /** Comprime los archivos en un .xlsx con el zip de SheetJS. X = la librería XLSX. */
        function comprasExportBytes(X, archivos) {
            if (!X || !X.CFB || !X.CFB.utils) throw new Error('La librería de Excel no está disponible');
            var enc = new TextEncoder();
            var z = X.CFB.utils.cfb_new();
            Object.keys(archivos).forEach(function(ruta) { X.CFB.utils.cfb_add(z, '/' + ruta, enc.encode(archivos[ruta])); });
            return X.CFB.write(z, { fileType: 'zip', type: 'array', compression: true });
        }

        // ── Capa de aplicación (lee el estado de la pantalla; no escribe datos) ─

        // ── v5.64 · Menú ⋮ del encabezado de Compras ─────────────────────────
        // Pedido de Eduardo (30-nov-2026): la exportación vive en el menú de tres
        // puntos del encabezado, no como botón suelto. Mismo componente que el ⋮
        // de Recetario, Inventario y Control de negativos (rec-menu): se abre y
        // cierra con el botón, con Esc o tocando fuera; las flechas recorren las
        // opciones. Sin purchases.read el menú no existe.
        function _cpBoton() { return document.getElementById('cpExportarBtn'); }

        function _cpPintarBoton(ocupado) {
            var b = _cpBoton();
            if (!b) return;
            b.disabled = !!ocupado;
            b.setAttribute('aria-busy', ocupado ? 'true' : 'false');
            var ico = b.querySelector('i'), txt = b.querySelector('span');
            if (ico) ico.className = ocupado ? 'fa-solid fa-arrows-rotate fa-spin' : 'fa-solid fa-file-excel';
            if (txt) txt.textContent = ocupado ? 'Generando Excel…' : 'Exportar a Excel';
        }

        function _cpTerminar() { _cpExport.enCurso = false; _cpPintarBoton(false); }

        /** HTML del menú ⋮ (lo inserta renderComprasTab en el encabezado). Vacío sin permiso de ver compras. */
        function comprasMenuHtml() {
            if (typeof hasPermission !== 'function' || !hasPermission('purchases.read')) return '';
            var oc = _cpExport.enCurso, ab = !!_cpExport.menu;
            return '<div class="rec-menu cp-menu" data-cp-menu-wrap>'
                 + '<button type="button" class="rec-menu__btn" id="cpMenuBtn" data-cp-menu aria-haspopup="menu" aria-controls="cpMenuLista"'
                 + ' aria-expanded="' + (ab ? 'true' : 'false') + '" aria-label="Más opciones de Compras" title="Más opciones">'
                 + '<i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>'
                 + '<div class="rec-menu__lista" id="cpMenuLista" role="menu" aria-label="Compras"' + (ab ? '' : ' hidden') + '>'
                 + '<button type="button" role="menuitem" class="rec-menu__item" id="cpExportarBtn" data-cp-accion="exportar"'
                 + (oc ? ' disabled aria-busy="true"' : ' aria-busy="false"')
                 + ' title="Descarga «Costos de compra»: una fila por insumo de las entradas del periodo y proveedor elegidos, con el TOTAL">'
                 + '<i class="fa-solid ' + (oc ? 'fa-arrows-rotate fa-spin' : 'fa-file-excel') + '" aria-hidden="true"></i>'
                 + '<span>' + (oc ? 'Generando Excel…' : 'Exportar a Excel') + '</span></button>'
                 + '</div></div>';
        }

        /**
         * v5.65 — el ⋮ (y con él «Exportar a Excel») solo existe con un rango de
         * fechas elegido (pedido de Eduardo, 30-nov-2026). Al poner o quitar
         * fechas, la pantalla no se reconstruye: esto lo agrega o lo quita del
         * encabezado sin tocar los campos de fecha.
         */
        function comprasMenuSincronizar() {
            if (typeof document === 'undefined' || !document.querySelector) return;
            var w = document.querySelector('[data-cp-menu-wrap]');
            var debe = comprasRangoActivo() && typeof hasPermission === 'function' && hasPermission('purchases.read');
            if (!debe) {
                _cpExport.menu = false;
                if (w && w.parentNode) w.parentNode.removeChild(w);
                return;
            }
            if (w) return;
            var res = document.getElementById('cp-resumen');
            var raiz = res ? res.parentNode : null;
            var cab = raiz ? raiz.querySelector('.pg-cab') : null;
            if (cab) cab.insertAdjacentHTML('beforeend', comprasMenuHtml());
        }

        function _cpMenuPintar(enfocar) {
            var w = document.querySelector('[data-cp-menu-wrap]');
            if (!w) return;
            var l = w.querySelector('.rec-menu__lista'), b = w.querySelector('[data-cp-menu]');
            if (l) l.hidden = !_cpExport.menu;
            if (b) b.setAttribute('aria-expanded', _cpExport.menu ? 'true' : 'false');
            if (_cpExport.menu && l) { var it = l.querySelector('[role="menuitem"]:not([disabled])'); if (it && it.focus) it.focus(); }
            else if (enfocar && b && b.focus) b.focus();
        }

        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('click', function(e) {
                var t = e.target && e.target.closest ? e.target : null;
                if (!t) return;
                if (t.closest('[data-cp-menu]')) { _cpExport.menu = !_cpExport.menu; _cpMenuPintar(false); return; }
                var item = t.closest('[data-cp-accion]');
                if (item) {
                    _cpExport.menu = false; _cpMenuPintar(false);
                    if (item.getAttribute('data-cp-accion') === 'exportar' && !item.disabled) exportarComprasExcel();
                    return;
                }
                if (_cpExport.menu && !t.closest('[data-cp-menu-wrap]')) { _cpExport.menu = false; _cpMenuPintar(false); }
            });
            document.addEventListener('keydown', function(e) {
                if (!_cpExport.menu) return;
                if (e.key === 'Escape') { _cpExport.menu = false; _cpMenuPintar(true); return; }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    var items = Array.prototype.slice.call(document.querySelectorAll('#cpMenuLista [role="menuitem"]'));
                    if (!items.length) return;
                    var i = items.indexOf(document.activeElement);
                    var j = e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
                    items[j].focus(); e.preventDefault();
                }
            });
        }

        function _cpDescargar(bytes, nombre) {
            if (typeof _exDescargar === 'function') { _exDescargar(bytes, nombre); return; }
            var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url; a.download = nombre; a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            setTimeout(function() { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
        }

        function _cpPeriodoPlano() {
            var corta = function(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
            var d = _comprasFiltroDesde, h = _comprasFiltroHasta;
            if (!d && !h) return 'Todo lo cargado en este dispositivo (semana en curso y anterior)';
            if (d && h) return d === h ? 'Ingresos del ' + corta(d) : 'Ingresos del ' + corta(d) + ' al ' + corta(h);
            return d ? 'Ingresos desde el ' + corta(d) : 'Ingresos hasta el ' + corta(h);
        }

        /**
         * Botón «Exportar a Excel» de Compras. Una exportación a la vez.
         * Devuelve una promesa (las pruebas la esperan) que resuelve con
         * { ok, motivo, nombre?, filas?, total?, avisos? }.
         */
        function exportarComprasExcel() {
            if (_cpExport.enCurso) { showNotification('⏳ Ya se está generando el Excel de compras'); return Promise.resolve({ ok: false, motivo: 'en_curso' }); }
            if (typeof hasPermission !== 'function' || !hasPermission('purchases.read')) {
                showNotification('⚠️ No tienes permiso para ver las compras');
                return Promise.resolve({ ok: false, motivo: 'sin_permiso' });
            }
            if (typeof XLSX === 'undefined' || !XLSX.CFB) {
                showNotification('⏳ Cargando la librería de Excel… intenta en unos segundos');
                return Promise.resolve({ ok: false, motivo: 'sin_xlsx' });
            }
            var rango = comprasRangoActivo();
            if (!rango) {
                // v5.65 — sin rango de fechas no se exporta (el menú tampoco aparece).
                showNotification('📅 Elige un rango de fechas (Desde / Hasta) para exportar las compras');
                return Promise.resolve({ ok: false, motivo: 'sin_rango' });
            }
            var cache = _comprasRangoCache;
            var cacheVigente = rango && cache.clave === _comprasClaveRango();
            if (cacheVigente && cache.estado === 'cargando') {
                showNotification('⏳ Las entradas del rango siguen consultándose. No se exportó; intenta en unos segundos.');
                return Promise.resolve({ ok: false, motivo: 'cargando' });
            }

            var r = comprasExportFilas(_comprasAlcance(), (typeof products !== 'undefined') ? products : []);
            if (!r.filas.length) {
                showNotification('⚠️ No hay líneas de compra para exportar en el periodo y proveedor elegidos');
                return Promise.resolve({ ok: false, motivo: 'sin_filas' });
            }

            var avisos = [];
            if (cacheVigente && cache.estado === 'parcial') {
                avisos.push('No se pudo consultar el servidor (' + (_COMPRAS_RANGO_MOTIVOS[cache.motivo] || _COMPRAS_RANGO_MOTIVOS.error)
                    + '): solo se incluyen las entradas guardadas en este dispositivo. El rango puede estar incompleto.');
            } else if (!cacheVigente) {
                avisos.push('El rango no se consultó al servidor: solo se incluyen las entradas guardadas en este dispositivo.');
            }
            if (cacheVigente && cache.truncado) {
                avisos.push('Hay más de ' + COMPRAS_RANGO_MAX + ' entradas en el rango: se incluyen las más recientes. Acota las fechas para exportar el resto.');
            }
            if (r.sinFecha) avisos.push(r.sinFecha + ' entrada(s) sin fecha válida: su celda Fecha queda vacía.');

            if (_comprasFiltroClase !== 'total') avisos.push('Solo se incluyen las líneas de «' + COMPRAS_CLASE_ETQ[_comprasFiltroClase] + '» (filtro Clasificación de la pantalla).');
            var prov = '';
            if (_comprasFiltroProveedor) {
                var pv = comprasProveedores(_comprasListaBase()).find(function(p) { return p.clave === _comprasFiltroProveedor; });
                prov = pv ? pv.nombre : _comprasFiltroProveedor;
            }
            var ahora = new Date();
            var cuenta = (typeof _auth !== 'undefined' && _auth && _auth.currentUser) ? _auth.currentUser : null;
            var info = {
                generado: ahora.toLocaleString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
                usuario:  cuenta ? (cuenta.email || cuenta.uid) : ((typeof currentUserUid !== 'undefined' && currentUserUid) ? currentUserUid : 'BarInventory'),
                periodo:  _cpPeriodoPlano(),
                proveedor: prov || 'Todos',
                avisos:   avisos
            };
            var nombre = comprasExportNombre(_comprasFiltroDesde, _comprasFiltroHasta, ahora);

            _cpExport.enCurso = true;
            _cpPintarBoton(true);

            var generar = function() {
                try {
                    var bytes = comprasExportBytes(XLSX, comprasExportArchivos(r.filas, r.total, info));
                    _cpDescargar(bytes, nombre);
                    showNotification('✅ ' + nombre + ' — ' + r.filas.length + ' línea(s) de ' + r.documentos + ' entrada(s) · ' + _dineroMX(r.total)
                        + (r.canceladas ? ' · ' + r.canceladas + ' cancelada(s) no incluida(s)' : '')
                        + (avisos.length ? ' · revisa la hoja Información' : ''));
                    _cpTerminar();
                    return { ok: true, motivo: null, nombre: nombre, filas: r.filas, total: r.total, documentos: r.documentos,
                             canceladas: r.canceladas, avisos: avisos, bytes: bytes };
                } catch (e) {
                    console.error('[ExportarCompras] Error al generar el Excel:', e);
                    showNotification('❌ No se pudo generar el Excel de compras: ' + (e && e.message ? e.message : e));
                    _cpTerminar();
                    return { ok: false, motivo: 'error_generar' };
                }
            };

            if (!avisos.length) return Promise.resolve(generar());
            // Datos posiblemente incompletos: se dice ANTES de descargar.
            return new Promise(function(resolve) {
                var msg = 'El Excel se puede generar, pero:\n\n• ' + avisos.join('\n• ')
                        + '\n\nLos avisos quedan en la hoja «Información» del archivo. ¿Exportar de todos modos?';
                showConfirm(msg, function() { resolve(generar()); });
                var vigilar = setInterval(function() {
                    if (!document.getElementById('_confirmOverlay')) {
                        clearInterval(vigilar);
                        if (_cpExport.enCurso) {
                            _cpTerminar();
                            showNotification('Exportación cancelada');
                            resolve({ ok: false, motivo: 'cancelada', avisos: avisos });
                        }
                    }
                }, 200);
            });
        }

        if (typeof window !== 'undefined') {
            window.exportarComprasExcel   = exportarComprasExcel;
            window.comprasMenuHtml        = comprasMenuHtml;
            window.comprasMenuSincronizar = comprasMenuSincronizar;
            window.comprasExportFilas     = comprasExportFilas;
            window.comprasExportNombre    = comprasExportNombre;
            window.comprasExportArchivos  = comprasExportArchivos;
            window.comprasExportBytes     = comprasExportBytes;
        }

/**
 * _parrot-simulado.js — portal "Parrot" FALSO, solo para probar descargar.js.
 * ═══════════════════════════════════════════════════════════════════════════
 * NO es Parrot ni imita su marca: es una página mínima con login, filtro de
 * fechas y descarga, para ejercitar el flujo del script sin red y sin
 * credenciales reales. Los datos son ficticios y se generan aquí mismo; el
 * Excel replica la FORMA documentada en js/93-ventas.js (hojas Resumen,
 * Detalle y Cargos) y mete a propósito una columna con datos personales
 * ficticios en "Resumen" para comprobar que el script la elimina.
 * ═══════════════════════════════════════════════════════════════════════════
 */
'use strict';
const http = require('http');
const XLSX = require('../js/xlsx.full.min.js');

const USUARIO = 'usuario-de-prueba';
const CLAVE = 'clave-de-prueba';

function excelFicticio() {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
        { Concepto: 'Ventas', Total: 1000, Cliente: 'CLIENTE FICTICIO UNO', Telefono: '555-000-0001' },
        { Concepto: 'Propinas', Total: 100, Cliente: 'CLIENTE FICTICIO DOS', Telefono: '555-000-0002' }
    ]), 'Resumen');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
        { Nombre: 'MARGARITA', 'Tipo de artículo': 'Cocteles', Cantidad: 10, 'Venta neta': 1500, SKU: 'PVB0000001' },
        { Nombre: 'St Germain Spritz', 'Tipo de artículo': 'Cocteles', Cantidad: 13, 'Venta neta': 2000, SKU: 'PVB0000002' },
        { Nombre: 'St Germain Spritz promo 2x1', 'Tipo de artículo': 'Cocteles', Cantidad: 3, 'Venta neta': 0, SKU: 'PVB0000002' },
        { Nombre: 'Nota: Esta tabla no toma en cuenta los descuentos de orden.' }
    ]), 'Detalle');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ Cargo: 'Servicio', Monto: 50 }]), 'Cargos');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/** opciones.vacios: fechas ISO sin ventas. opciones.sinDetalle: el Excel no trae la hoja Detalle. */
function iniciar(opciones, cb) {
    const o = opciones || {};
    const peticiones = [];
    const srv = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://x');
        peticiones.push(req.method + ' ' + url.pathname);
        const logueado = /sesion=ok/.test(req.headers.cookie || '');
        const html = (s) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(s); };
        if (url.pathname === '/signin' && req.method === 'GET') {
            return html('<form method="post" action="/signin"><input id="usuario" name="u"><input id="clave" name="p" type="password">'
                      + '<button id="entrar" type="submit">Entrar</button></form>' + (url.searchParams.get('err') ? '<p id="err">Credenciales inválidas</p>' : ''));
        }
        if (url.pathname === '/signin' && req.method === 'POST') {
            let cuerpo = '';
            req.on('data', d => cuerpo += d);
            req.on('end', () => {
                const q = new URLSearchParams(cuerpo);
                if (q.get('u') === USUARIO && q.get('p') === CLAVE) {
                    res.writeHead(302, { 'set-cookie': 'sesion=ok; Path=/', location: '/reporte' });
                } else {
                    res.writeHead(302, { location: '/signin?err=1' });
                }
                res.end();
            });
            return;
        }
        if (url.pathname === '/reporte') {
            if (!logueado) { res.writeHead(302, { location: '/signin' }); return res.end(); }
            return html('<div id="sesion">sesión</div><input id="desde"><input id="hasta"><button id="aplicar">Aplicar</button>'
                + '<p id="vacio" hidden>Sin resultados</p><a id="descargar" href="#">Descargar Excel</a>'
                + '<script>' + 'var V=' + JSON.stringify(o.vacios || []) + ';'
                + 'function iso(s){var p=s.split("/");return p[2]+"-"+p[1]+"-"+p[0]}'
                + 'document.getElementById("aplicar").onclick=function(){var d=iso(document.getElementById("desde").value),h=iso(document.getElementById("hasta").value);'
                + 'document.getElementById("vacio").hidden=V.indexOf(d)===-1;'
                + 'document.getElementById("descargar").href="/descargar?desde="+d+"&hasta="+h;};</script>');
        }
        if (url.pathname === '/descargar') {
            if (!logueado) { res.writeHead(401); return res.end(); }
            let buf = excelFicticio();
            if (o.sinDetalle) {
                const wb = XLSX.read(buf, { type: 'buffer' });
                wb.SheetNames = wb.SheetNames.filter(n => n !== 'Detalle');
                delete wb.Sheets.Detalle;
                buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
            }
            res.writeHead(200, { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                 'content-disposition': 'attachment; filename="Ventas_descarga.xlsx"' });
            return res.end(buf);
        }
        res.writeHead(404); res.end('404');
    });
    srv.listen(0, '127.0.0.1', () => cb(srv, srv.address().port, peticiones));
}

module.exports = { iniciar, excelFicticio, USUARIO, CLAVE };

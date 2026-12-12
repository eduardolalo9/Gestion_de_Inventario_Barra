        function updateNetworkStatus() {
            const existing = document.getElementById('networkStatus');
            if (existing) existing.remove();
            if (!navigator.onLine) {
                const bar = document.createElement('div');
                bar.id = 'networkStatus';
                bar.className = 'net-aviso';
                bar.setAttribute('role', 'status');
                bar.innerHTML = '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span>Sin conexión — los datos están guardados localmente</span>';
                document.body.appendChild(bar);
                updateCloudSyncBadge('offline');
            } else {
                // FIX SYNC-5: Al reconectar, primero verificar si hay datos más recientes
                // en la nube (admin pudo haber guardado mientras estábamos offline)
                // y LUEGO subir los pendientes locales si aplica.
                if (_db) {
                    console.info('[Firebase] Reconectado — verificando cambios en la nube…');
                    // FIX BUG 2: resubir conteo de auditoría si quedó pendiente
                    if (_auditSyncPending) {
                        console.info('[AuditUser] Reintentando sync de conteo pendiente…');
                        syncMyAuditoriaToFirestore().catch(e =>
                            console.warn('[AuditUser] Reintento fallido:', e)
                        );
                    }
                    // FASE 5 (5B): reintentar el archivo de conteos huérfanos
                    // que quedaron pendientes por falta de señal.
                    if (typeof reintentarConteosHuerfanosPendientes === 'function') {
                        reintentarConteosHuerfanosPendientes().catch(e =>
                            console.warn('[AuditHuerfano] Reintento fallido:', e)
                        );
                    }
                    // FASE 8C (26/09/2026): aquí vivía el reintento de
                    // _pendingAreaSyncs para syncConteoAtomicoPorArea (colección
                    // heredada conteoAreas, retirada — ver js/40-firestore.js).
                    // _pendingAreaSyncs solo lo poblaba esa función: al
                    // retirarla, el Set nunca vuelve a tener elementos y este
                    // bloque quedaba muerto. Se quita entero.
                    //
                    // Nota honesta (no es objetivo de esta fase, queda anotado
                    // para no perderlo): syncConteoPorUsuarioToFirestore()
                    // —conteoMultiUsuario, sigue activo— no tiene hoy un
                    // reintento inmediato propio al reconectar; si falla, su
                    // único respaldo es el sync periódico general (3 min) vía
                    // _cloudSyncPending, que hoy tampoco activa en su catch().
                    // Antes de este retiro, ese reintento inmediato solo
                    // ocurría de rebote cuando el área TAMBIÉN fallaba en
                    // syncConteoAtomicoPorArea — nunca en un fallo aislado de
                    // syncConteoPorUsuarioToFirestore. No es una regresión
                    // nueva, pero conviene decirlo con nombre y apellido.
                    loadFromCloud().then(function() {
                        // D — los conteos que se hicieron sin señal se suben
                        // aquí. Va después de loadFromCloud a propósito: así
                        // el reintento compara contra lo que el servidor tiene
                        // AHORA y detecta si alguien más contó ese producto
                        // mientras este aparato estaba desconectado.
                        return drenarConteosPendientes();
                    }).then(function() {
                        // loadFromCloud ya llama syncToCloud() si local es más reciente
                        updateCloudSyncBadge(
                            (_cloudSyncPending || _outboxPendientes().length > 0) ? 'pending' : 'ok');
                    }).catch(function(e) {
                        console.warn('[Firebase] Error en loadFromCloud tras reconexión:', e);
                        if (_cloudSyncPending) syncToCloud();
                        drenarConteosPendientes().catch(function() {});
                    });
                } else {
                    updateCloudSyncBadge('none');
                }
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  MÓDULO: ROLES Y PERMISOS
        // ══════════════════════════════════════════════════════════════════════
        let currentUserRole = null;  // 'admin' | 'user' (legacy) — SIN CAMBIOS, se sigue asignando igual
        let currentUserUid  = null;

        // ══════════════════════════════════════════════════════════════════════
        //  ETAPA 14.1 — CATÁLOGO DE ROLES Y PERMISOS
        //  ────────────────────────────────────────────────────────────────────
        //  Esto EXTIENDE el modelo anterior, no lo reemplaza. currentUserRole
        //  sigue existiendo, se sigue asignando exactamente igual que antes
        //  (ver loadUserRole más abajo), y ninguno de los +65 llamadores de
        //  isAdmin() en este archivo necesita cambiar: isAdmin() conserva su
        //  firma y su contrato de siempre ("¿tiene privilegios administrativos
        //  totales?") — solo cambia SU implementación interna para delegar en
        //  el sistema nuevo.
        //
        //  Catálogo CERRADO de permisos: ningún código puede usar un string de
        //  permiso que no esté en esta lista — hasPermission() lo rechaza.
        // ══════════════════════════════════════════════════════════════════════
        const PERMISOS_CATALOGO = [
            'users.read', 'users.create', 'users.update', 'users.disable',
            'roles.read', 'roles.update',
            'permissions.read', 'permissions.update',
            'branches.read', 'branches.create', 'branches.update', 'branches.disable',
            'warehouses.read', 'warehouses.create', 'warehouses.update', 'warehouses.disable',
            'inventory.create', 'inventory.count', 'inventory.viewOwn', 'inventory.viewAll',
            'inventory.closeOwn', 'inventory.closeOther', 'inventory.closeGlobal', 'inventory.reopenArea',
            'inventory.export', 'inventory.history',
            'catalog.read', 'catalog.publish', 'catalog.edit',
            'reports.read', 'reports.export',
            // P1 — COMPRAS. El catalogo es CERRADO: hasPermission() rechaza
            // cualquier string que no este aqui, asi que registrar los permisos
            // es requisito para que la pestana pueda existir siquiera.
            'purchases.read', 'purchases.create', 'purchases.import', 'purchases.delete',
            'settings.read', 'settings.update',
            'adminLog.read',
            // FASE 2 — permisos nuevos. Los IDs tecnicos se escriben en ingles
            // por decision explicita del propietario (D1): renombrar el
            // catalogo a espanol obligaria a migrar los documentos roles/* ya
            // sembrados en Firestore y cualquier permissionOverrides guardado,
            // sin ganancia funcional. El espanol vive en PERMISOS_METADATOS.
            //
            //   inventory.post   — "Contabilizar": convertir el resultado
            //                      fisico de un inventario CERRADO en el
            //                      inventario inicial del siguiente ciclo.
            //                      Se registra AHORA (catalogo cerrado: sin
            //                      esto la FASE 3 no podria ni declararlo),
            //                      pero la operacion NO existe todavia.
            //   data.exportFull  — Exportacion del respaldo COMPLETO en JSON.
            //                      Es un permiso distinto de inventory.export
            //                      a proposito: el Excel de inventario lleva
            //                      el conteo consolidado, mientras que
            //                      exportFullData() arrastra ademas
            //                      auditoriaConteoPorUsuario, es decir el
            //                      conteo individual de OTRAS personas.
            'inventory.post',
            'data.exportFull',
            // RECETARIO-1 (2026-09-27) — recipe.read separado de recipe.edit
            // siguiendo exactamente el patron catalog.read/catalog.edit: la
            // decision del propietario fue "admin edita, todos consultan", y
            // este catalogo es CERRADO, asi que la capacidad de consulta
            // necesita su propio permiso explicito en vez de quedar implicita.
            'recipe.read', 'recipe.edit',
            // FASE 10 (2026-09-27) — VENTAS del POS. Mismo criterio que
            // compras: es informacion comercial, asi que NO entra en los roles
            // por defecto de subjefe ni bartender; se delega por override
            // desde la pantalla de permisos cuando haga falta.
            'sales.read', 'sales.import'
        ];
        const PERMISOS_CATALOGO_SET = new Set(PERMISOS_CATALOGO);

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 2 — PERMISOS_METADATOS
        //  ────────────────────────────────────────────────────────────────────
        //  Presentacion en espanol de cada permiso del catalogo. Es un mapa
        //  PURAMENTE DE INTERFAZ: no participa en ninguna decision de
        //  autorizacion (esa sigue siendo competencia exclusiva de
        //  hasPermission()). Separar ID tecnico de nombre visible es lo que
        //  permite cumplir "toda la interfaz en espanol" sin tocar un solo
        //  dato ya guardado en Firestore.
        //
        //  Campos:
        //    nombre      — etiqueta corta del checkbox
        //    descripcion — que habilita exactamente, en lenguaje de operacion
        //    grupo       — encabezado bajo el que se agrupa en la pantalla
        //    delegable   — si un ADMIN puede concederlo a Subjefe/Bartender
        //    sensible    — si conceder/revocar exige confirmacion explicita
        //    efectivo    — si HOY existe al menos un punto del codigo que lo
        //                  consulte. Un permiso con efectivo:false se dibuja
        //                  deshabilitado y rotulado: marcar una casilla que no
        //                  controla nada es exactamente el "ocultar el boton"
        //                  que la regla 4 del propietario prohibe.
        // ══════════════════════════════════════════════════════════════════════
        const PERMISOS_METADATOS = {
            // ── Usuarios, roles y permisos ──────────────────────────────────
            'users.read':            { nombre: 'Ver usuarios',                 descripcion: 'Consultar la lista de usuarios del sistema.',                                  grupo: 'Usuarios y permisos', delegable: false, sensible: true,  efectivo: true  },
            'users.create':          { nombre: 'Crear usuarios',               descripcion: 'Dar de alta cuentas nuevas.',                                                  grupo: 'Usuarios y permisos', delegable: false, sensible: true,  efectivo: false },
            'users.update':          { nombre: 'Modificar usuarios',           descripcion: 'Cambiar el rol o los datos de una cuenta.',                                    grupo: 'Usuarios y permisos', delegable: false, sensible: true,  efectivo: true  },
            'users.disable':         { nombre: 'Desactivar usuarios',          descripcion: 'Dar de baja una cuenta sin eliminarla.',                                       grupo: 'Usuarios y permisos', delegable: false, sensible: true,  efectivo: true  },
            'roles.read':            { nombre: 'Ver roles',                    descripcion: 'Consultar la definicion de los roles del sistema.',                            grupo: 'Usuarios y permisos', delegable: false, sensible: false, efectivo: true  },
            'roles.update':          { nombre: 'Modificar roles',              descripcion: 'Cambiar los permisos que hereda un rol completo.',                             grupo: 'Usuarios y permisos', delegable: false, sensible: true,  efectivo: true  },
            'permissions.read':      { nombre: 'Ver permisos efectivos',       descripcion: 'Consultar los permisos que tiene cada usuario.',                               grupo: 'Usuarios y permisos', delegable: false, sensible: true,  efectivo: true  },
            'permissions.update':    { nombre: 'Administrar permisos',         descripcion: 'Conceder o revocar permisos individuales a un usuario.',                       grupo: 'Usuarios y permisos', delegable: false, sensible: true,  efectivo: true  },

            // ── Inventario fisico ───────────────────────────────────────────
            // v5.26 (hallazgo #13) — delegable:false, NO true: la propia
            // accion (abrirModalNuevoInventario, js/75) exige isAdmin() ADEMAS
            // del permiso, y firestore.rules exige isAdminUser() para crear en
            // inventories/{id} sin mirar hasPerm() en absoluto. Delegarlo por
            // override jamas funciono: el boton no aparece, y si apareciera el
            // servidor lo rechazaria. Corregido aqui, no alli, porque alli es
            // donde realmente vive hoy — abrir un inventario fisico completo
            // sigue siendo, por decision explicita, exclusivo del admin.
            'inventory.create':      { nombre: 'Crear inventario',             descripcion: 'Abrir un inventario fisico nuevo para el ciclo.',                              grupo: 'Inventario fisico',   delegable: false, sensible: true,  efectivo: true  },
            'inventory.count':       { nombre: 'Contar',                       descripcion: 'Capturar cantidades en las areas asignadas.',                                  grupo: 'Inventario fisico',   delegable: true,  sensible: false, efectivo: true  },
            'inventory.viewOwn':     { nombre: 'Ver mi conteo',                descripcion: 'Consultar unicamente el conteo propio.',                                       grupo: 'Inventario fisico',   delegable: true,  sensible: false, efectivo: true  },
            'inventory.viewAll':     { nombre: 'Ver todos los conteos',        descripcion: 'Consultar la consolidacion y el conteo individual de cada persona. Rompe el conteo ciego: concedelo solo a supervision.', grupo: 'Inventario fisico', delegable: true, sensible: true, efectivo: true },
            'inventory.closeOwn':    { nombre: 'Finalizar conteo propio',      descripcion: 'Dar por terminado el conteo propio de un area.',                               grupo: 'Inventario fisico',   delegable: true,  sensible: false, efectivo: true  },
            'inventory.closeOther':  { nombre: 'Cerrar area completa',         descripcion: 'Marcar un area como terminada para TODAS las personas que cuentan en ella.',   grupo: 'Inventario fisico',   delegable: true,  sensible: true,  efectivo: true  },
            // v5.26 (hallazgo #13) — delegable:false: la Rule de
            // inventories/{id} exige isAdminUser() para la transicion a
            // CERRADO (firestore.rules ~719), sin mirar hasPerm('inventory.
            // closeGlobal'). cerrarInventarioFisico() (js/75) si usa solo
            // hasPermission(), pero el boton que la dispara (js/85
            // _renderZonaCerrarInventario) ya exigia isAdmin() tambien — ese
            // doble candado del cliente SI coincide con el servidor; lo que no
            // coincidia era la promesa del catalogo.
            'inventory.closeGlobal': { nombre: 'Cerrar inventario',            descripcion: 'Cerrar el inventario completo y congelar el historico.',                       grupo: 'Inventario fisico',   delegable: false, sensible: true,  efectivo: true  },
            'inventory.reopenArea':  { nombre: 'Reabrir area',                 descripcion: 'Devolver un area cerrada al estado de captura.',                               grupo: 'Inventario fisico',   delegable: true,  sensible: true,  efectivo: true  },
            'inventory.post':        { nombre: 'Contabilizar inventario',      descripcion: 'Convertir el resultado de un inventario cerrado en el inventario inicial del siguiente ciclo. Es irreversible: el inicial no se puede corregir. Reservado a administracion.', grupo: 'Inventario fisico', delegable: true, sensible: true, efectivo: true },
            'inventory.export':      { nombre: 'Exportar inventario',          descripcion: 'Descargar el Excel del inventario.',                                           grupo: 'Inventario fisico',   delegable: true,  sensible: false, efectivo: true  },
            'inventory.history':     { nombre: 'Ver historial',                descripcion: 'Consultar inventarios de ciclos anteriores.',                                  grupo: 'Inventario fisico',   delegable: true,  sensible: false, efectivo: true  },

            // ── Catalogo ────────────────────────────────────────────────────
            'catalog.read':          { nombre: 'Ver catalogo',                 descripcion: 'Consultar los productos del catalogo.',                                        grupo: 'Catalogo',            delegable: true,  sensible: false, efectivo: true  },
            'catalog.edit':          { nombre: 'Editar productos',             descripcion: 'Crear, modificar y eliminar productos del catalogo.',                          grupo: 'Catalogo',            delegable: true,  sensible: true,  efectivo: true  },
            'catalog.publish':       { nombre: 'Importar y publicar catalogo', descripcion: 'Importar el Excel de productos y publicar el catalogo a todos los dispositivos.', grupo: 'Catalogo',          delegable: true,  sensible: true,  efectivo: true  },

            // ── Areas de conteo ─────────────────────────────────────────────
            'warehouses.read':       { nombre: 'Ver areas',                    descripcion: 'Consultar las areas de conteo configuradas.',                                  grupo: 'Areas de conteo',     delegable: true,  sensible: false, efectivo: true  },
            'warehouses.create':     { nombre: 'Crear areas',                  descripcion: 'Dar de alta un area de conteo nueva.',                                         grupo: 'Areas de conteo',     delegable: false, sensible: true,  efectivo: true  },
            'warehouses.update':     { nombre: 'Editar areas',                 descripcion: 'Cambiar el nombre visible o el icono de un area.',                             grupo: 'Areas de conteo',     delegable: false, sensible: true,  efectivo: true  },
            'warehouses.disable':    { nombre: 'Eliminar areas',               descripcion: 'Retirar un area de conteo que no sea de sistema.',                             grupo: 'Areas de conteo',     delegable: false, sensible: true,  efectivo: true  },

            // ── Compras ─────────────────────────────────────────────────────
            'purchases.read':        { nombre: 'Ver compras',                  descripcion: 'Consultar la pestana de compras.',                                             grupo: 'Compras',             delegable: true,  sensible: false, efectivo: true  },
            'purchases.create':      { nombre: 'Registrar compras',            descripcion: 'Capturar una compra manualmente.',                                             grupo: 'Compras',             delegable: true,  sensible: false, efectivo: true  },
            'purchases.import':      { nombre: 'Importar compras',             descripcion: 'Cargar compras desde un archivo.',                                             grupo: 'Compras',             delegable: true,  sensible: true,  efectivo: true  },
            // v5.27 (decisión de Eduardo, 12-oct-2026) — el id se conserva
            // (ya existía en el catálogo cerrado y en los roles guardados en
            // Firestore), pero ahora SÍ hace algo: cancelar una entrada de
            // compra (se marca cancelada y deja de sumar al Total; no se
            // borra). Solo administración: delegable:false y las reglas
            // exigen isAdminUser() además del permiso.
            'purchases.delete':      { nombre: 'Cancelar entradas de compra',  descripcion: 'Cancelar una entrada ya ingresada: queda en el historial como cancelada y deja de sumar al Total.', grupo: 'Compras',             delegable: false, sensible: true,  efectivo: true  },

            // ── Reportes y datos ────────────────────────────────────────────
            'reports.read':          { nombre: 'Ver reportes',                 descripcion: 'Consultar los reportes globales publicados.',                                  grupo: 'Reportes y datos',    delegable: true,  sensible: false, efectivo: true  },
            // v5.26 (hallazgo #13) — delegable:false: firestore.rules exige
            // isAdminUser() para escribir en reportes/{id} (regla ~1184), sin
            // mirar hasPerm() en absoluto. A diferencia de los dos anteriores,
            // aqui el cliente (js/50 generarYPublicarReporte/resolverAjuste)
            // NO tenia ningun isAdmin() de mas — solo hasPermission() — asi
            // que un delegado SI veia el boton y SI lo intentaba: el servidor
            // lo rechazaba con un error de permisos sin explicacion. Marcarlo
            // no delegable deja de ofrecer un boton que nunca iba a funcionar.
            'reports.export':        { nombre: 'Generar reportes',             descripcion: 'Generar y publicar el reporte global del inventario.',                         grupo: 'Reportes y datos',    delegable: false, sensible: true,  efectivo: true  },
            'data.exportFull':       { nombre: 'Exportar respaldo completo',   descripcion: 'Descargar el respaldo JSON con TODOS los datos, incluido el conteo individual de cada persona.', grupo: 'Reportes y datos', delegable: false, sensible: true, efectivo: true },

            // ── Configuracion ───────────────────────────────────────────────
            'settings.read':         { nombre: 'Ver configuracion',            descripcion: 'Consultar la configuracion del sistema y el diagnostico.',                     grupo: 'Configuracion',       delegable: true,  sensible: false, efectivo: true  },
            'settings.update':       { nombre: 'Cambiar configuracion',        descripcion: 'Modificar configuracion, restaurar respaldos y pausar la sincronizacion.',     grupo: 'Configuracion',       delegable: false, sensible: true,  efectivo: true  },
            'adminLog.read':         { nombre: 'Ver historial de cambios',     descripcion: 'Consultar la bitacora de cambios administrativos.',                            grupo: 'Configuracion',       delegable: true,  sensible: true,  efectivo: false },

            // ── Sucursales (sin materia todavia) ────────────────────────────
            'branches.read':         { nombre: 'Ver sucursales',               descripcion: 'Reservado: el sistema todavia no maneja varias sucursales.',                   grupo: 'Sucursales',          delegable: false, sensible: false, efectivo: false },
            'branches.create':       { nombre: 'Crear sucursales',             descripcion: 'Reservado: el sistema todavia no maneja varias sucursales.',                   grupo: 'Sucursales',          delegable: false, sensible: true,  efectivo: false },
            'branches.update':       { nombre: 'Editar sucursales',            descripcion: 'Reservado: el sistema todavia no maneja varias sucursales.',                   grupo: 'Sucursales',          delegable: false, sensible: true,  efectivo: false },
            'branches.disable':      { nombre: 'Eliminar sucursales',          descripcion: 'Reservado: el sistema todavia no maneja varias sucursales.',                   grupo: 'Sucursales',          delegable: false, sensible: true,  efectivo: false },

            // ── Recetario (RECETARIO-1, 2026-09-27) ─────────────────────────
            'recipe.read':           { nombre: 'Ver recetario',                descripcion: 'Consultar recetas, ingredientes y costo por porcion.',                        grupo: 'Recetario',           delegable: true,  sensible: false, efectivo: true  },
            'recipe.edit':           { nombre: 'Editar recetario',             descripcion: 'Crear, modificar y publicar recetas a todos los dispositivos.',                grupo: 'Recetario',           delegable: true,  sensible: true,  efectivo: true  },
            'sales.read':            { nombre: 'Ver ventas',                   descripcion: 'Consultar las ventas del POS cargadas por semana.',                            grupo: 'Ventas',              delegable: true,  sensible: true,  efectivo: true  },
            'sales.import':          { nombre: 'Importar ventas',              descripcion: 'Cargar el reporte de ventas del POS de una semana desde Excel.',                grupo: 'Ventas',              delegable: true,  sensible: true,  efectivo: true  }
        };

        // Orden de los grupos en la pantalla de administracion.
        const PERMISOS_GRUPOS_ORDEN = [
            'Inventario fisico', 'Catalogo', 'Recetario', 'Areas de conteo', 'Compras', 'Ventas',
            'Reportes y datos', 'Configuracion', 'Usuarios y permisos', 'Sucursales'
        ];

        function permisoMeta(permiso) {
            return PERMISOS_METADATOS[permiso] || {
                nombre: permiso, descripcion: '', grupo: 'Otros',
                delegable: false, sensible: true, efectivo: false
            };
        }
        window.permisoMeta = permisoMeta;

        // Roles de sistema — semilla y fallback si Firestore no tiene (todavía)
        // los documentos roles/{roleId}, o si no hay conexión. ADMIN usa '*'
        // (comodín: todos los permisos del catálogo, presentes y futuros).
        //
        // FASE 2 — SUBJEFE_BARRA y BARTENDER YA NO SON IDENTICOS. Hasta la
        // etapa 14.1 ambos compartian exactamente el mismo array, de modo que
        // el rol "Subjefe de Barra" no tenia ningun efecto real: existia como
        // etiqueta y nada mas. La diferencia minima que se adopta aqui:
        //
        //   Bartender  → cuenta lo suyo y consulta historico.
        //   Subjefe    → todo lo del bartender, MAS cerrar el area completa
        //                (inventory.closeOther) y exportar el Excel del
        //                inventario (inventory.export).
        //
        // Cerrar el area completa es la operacion de supervision natural del
        // subjefe: da por terminada un area para TODAS las personas que
        // cuentan en ella, sin necesidad de ver el conteo individual de
        // nadie (inventory.viewAll sigue siendo exclusivo de administracion,
        // asi que el conteo ciego se mantiene intacto).
        //
        // Estos son solo los VALORES POR DEFECTO: desde la pantalla de
        // Usuarios y permisos el administrador puede conceder o revocar
        // cualquiera de ellos por usuario sin tocar codigo.
        const ROLES_SISTEMA_DEFECTO = {
            ADMIN: {
                nombre: 'Administrador',
                permissions: ['*'],
                esSistema: true
            },
            SUBJEFE_BARRA: {
                nombre: 'Subjefe de Barra',
                permissions: [
                    'inventory.count', 'inventory.viewOwn', 'inventory.closeOwn',
                    'inventory.history', 'catalog.read', 'warehouses.read',
                    'inventory.closeOther', 'inventory.export',
                    // RECETARIO-1 — "todos consultan" (decision del propietario,
                    // 2026-09-26): recipe.read va en los roles por defecto igual
                    // que catalog.read, no como una excepcion sin permiso.
                    'recipe.read'
                ],
                esSistema: true
            },
            BARTENDER: {
                nombre: 'Bartender',
                permissions: [
                    'inventory.count', 'inventory.viewOwn', 'inventory.closeOwn',
                    'inventory.history', 'catalog.read', 'warehouses.read',
                    'recipe.read'
                ],
                esSistema: true
            }
        };

        // Mapeo de compatibilidad: valores LEGACY de usuarios/{uid}.role hacia
        // un roleId canónico, SOLO para efectos de resolución de permisos EN
        // MEMORIA. Nunca reescribe el documento — el valor 'admin'/'user'
        // original permanece intacto en Firestore hasta que se ejecute
        // migrarRolesExistentes() de forma explícita (ver más abajo).
        const ROLE_LEGACY_A_CANONICO = { admin: 'ADMIN', user: 'BARTENDER' };
        function _roleCanonico(rawRole) {
            if (!rawRole) return 'BARTENDER'; // mismo default que el código legacy (|| 'user')
            return ROLE_LEGACY_A_CANONICO[rawRole] || rawRole; // ya canónico, o desconocido → se usa tal cual
        }

        // Caché en memoria de definiciones de rol leídas de Firestore
        // (roles/{roleId}) — evita una lectura por cada resolución de
        // permisos. Se reconstruye al recargar la página; no hay listener en
        // vivo sobre roles/ en esta etapa (ver "Riesgos restantes" en el
        // entregable) — coherente con "no agregar todavía un sistema
        // complejo de caché" pedido por el ticket.
        let _rolesCache = {};

        async function _resolverPermisosDeRol(roleId) {
            if (_rolesCache[roleId]) return _rolesCache[roleId];
            let permisos = null;
            if (_db) {
                try {
                    const snap = await _db.collection('roles').doc(roleId).get();
                    if (snap.exists && Array.isArray(snap.data().permissions)) {
                        permisos = snap.data().permissions;
                    }
                } catch (e) {
                    console.warn('[Permisos] No se pudo leer roles/' + roleId + ' — usando definición por defecto:', e);
                }
            }
            if (!permisos) {
                // Fallback: rol de sistema conocido, o BARTENDER si es un roleId
                // desconocido (nunca se otorga '*' por defecto ante lo desconocido).
                permisos = (ROLES_SISTEMA_DEFECTO[roleId] || ROLES_SISTEMA_DEFECTO.BARTENDER).permissions;
            }
            _rolesCache[roleId] = permisos;
            return permisos;
        }

        // Crea (idempotente, solo si faltan) los 3 documentos roles/{roleId}
        // de sistema en Firestore. Esto NO es "migración de datos de
        // usuario" — es asegurar que exista la configuración base del
        // sistema, tan seguro de repetir como publicarCatalogoFirestore().
        // Se ejecuta de forma perezosa la primera vez que un ADMIN resuelve
        // sus propios permisos; nunca se dispara para un usuario no-admin.
        async function _asegurarRolesSistemaEnFirestore() {
            if (!_db) return;
            try {
                const batch = _db.batch();
                let huboCambios = false;
                for (const roleId of Object.keys(ROLES_SISTEMA_DEFECTO)) {
                    const ref  = _db.collection('roles').doc(roleId);
                    const snap = await ref.get();
                    if (!snap.exists) {
                        const def = ROLES_SISTEMA_DEFECTO[roleId];
                        batch.set(ref, {
                            roleId:        roleId,
                            nombre:        def.nombre,
                            permissions:   def.permissions,
                            esSistema:     true,
                            creadoEn:      Date.now(),
                            actualizadoEn: Date.now()
                        });
                        huboCambios = true;
                    }
                }
                if (huboCambios) {
                    await batch.commit();
                    console.info('[Permisos] Roles de sistema creados en Firestore ✓');
                    _rolesCache = {}; // forzar relectura la próxima vez que se resuelvan permisos
                }
            } catch (e) {
                console.warn('[Permisos] No se pudieron crear los roles de sistema (no crítico, se usa el fallback local):', e);
            }
        }

        // Overrides válidos ÚNICAMENTE con valor 'allow' o 'deny' — cualquier
        // otro valor (true, false, null, strings arbitrarios) o cualquier
        // permiso fuera del catálogo se descarta silenciosamente y NO
        // participa en la resolución.
        function _sanitizarOverrides(raw) {
            const limpio = {};
            if (raw && typeof raw === 'object') {
                Object.keys(raw).forEach(function(perm) {
                    if (PERMISOS_CATALOGO_SET.has(perm) && (raw[perm] === 'allow' || raw[perm] === 'deny')) {
                        limpio[perm] = raw[perm];
                    }
                });
            }
            return limpio;
        }

        // ── Estado de autorización en memoria (caché de LA SESIÓN ACTUAL) ──
        // Se reconstruye POR COMPLETO (nunca se fusiona con el anterior) cada
        // vez que loadUserRole() corre, y se limpia por completo en logout —
        // así no sobreviven permisos de un usuario a la sesión del siguiente.
        let _authzState = {
            loaded:      false,
            uid:         null,
            legacyRole:  null,   // valor crudo tal cual está en Firestore hoy
            roleId:      null,   // roleId canónico resuelto (ADMIN/SUBJEFE_BARRA/BARTENDER/...)
            permissions: null,   // Set<string> — permisos del rol ya resueltos
            overrides:   {},     // permissionOverrides ya saneados
            disabled:    false   // ETAPA 14.1.1: true si usuarios/{uid}.status === 'inactivo'
        };
        function _resetAuthzState() {
            _authzState = { loaded: false, uid: null, legacyRole: null, roleId: null, permissions: null, overrides: {}, disabled: false };
        }

        // ══════════════════════════════════════════════════════════════════════
        //  hasPermission() — ÚNICA autoridad de resolución de permisos del
        //  frontend. No crear hasPermissionAdmin()/hasPermissionUser()/etc. —
        //  toda decisión de permiso pasa por aquí.
        //
        //  Orden de resolución:
        //    1. El permiso no existe en el catálogo             → DENEGADO
        //    2. No hay usuario autenticado / permisos sin cargar → DENEGADO
        //    3. El rol resuelto tiene '*' (ADMIN)                → PERMITIDO
        //       (EXCEPCIÓN DELIBERADA Y DOCUMENTADA: ADMIN es autoridad
        //       absoluta — ningún override de usuario, ni siquiera un 'deny'
        //       explícito, puede degradar a un ADMIN. Ver prueba obligatoria
        //       "Override deny + ADMIN" del ticket de esta etapa.)
        //    4. Override 'deny' explícito del usuario            → DENEGADO
        //    5. Override 'allow' explícito del usuario           → PERMITIDO
        //    6. El permiso está en la lista de permisos del rol  → PERMITIDO
        //    7. Ninguna coincidencia                              → DENEGADO
        //
        //  NOTA ETAPA 14.1.1: no fue necesario tocar esta función. Cuando la
        //  cuenta está desactivada (_authzState.disabled), _actualizarAuthzState()
        //  ya deja permissions como un Set VACÍO (sin '*') — así que el paso 3
        //  nunca se cumple para una cuenta desactivada y el resto de los pasos
        //  tampoco encuentran coincidencia. Un solo lugar decide la regla.
        // ══════════════════════════════════════════════════════════════════════
        function hasPermission(permission) {
            if (!PERMISOS_CATALOGO_SET.has(permission)) {
                console.warn('[Permisos] Permiso fuera de catálogo, denegado:', permission);
                return false;
            }
            if (!currentUserUid || !_authzState.loaded || !_authzState.permissions) return false;
            if (_authzState.permissions.has('*')) return true; // ADMIN: autoridad absoluta
            const ov = _authzState.overrides;
            if (ov[permission] === 'deny')  return false;
            if (ov[permission] === 'allow') return true;
            return _authzState.permissions.has(permission);
        }
        window.hasPermission = hasPermission; // testeable desde consola — mismo patrón que window._db/_auth

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 2 — permisosEfectivos(userData)
        //  ────────────────────────────────────────────────────────────────────
        //  Resuelve los permisos efectivos de CUALQUIER usuario a partir de su
        //  documento, aplicando EXACTAMENTE la misma precedencia que
        //  hasPermission() aplica sobre el usuario de la sesion. Existe para
        //  que la pantalla de administracion pueda mostrar "que tiene
        //  realmente esta persona" sin reimplementar la regla — si hubiera dos
        //  implementaciones, la pantalla podria ensenar algo distinto de lo que
        //  el sistema aplica, que es justo lo que el principio de fuente de
        //  verdad unica prohibe.
        //
        //  Devuelve, por permiso del catalogo, uno de estos estados:
        //    'heredado'  — lo da el rol
        //    'asignado'  — override 'allow' individual
        //    'revocado'  — override 'deny' individual
        //    'ninguno'   — no lo tiene
        //    'comodin'   — el rol es ADMIN ('*'): lo tiene todo y ningun
        //                  override puede degradarlo
        // ══════════════════════════════════════════════════════════════════════
        function permisosEfectivos(userData) {
            const legacyRole = (userData && userData.role) || 'user';
            const roleId     = _roleCanonico(legacyRole);
            const activo     = ((userData && userData.status) || 'activo') !== 'inactivo';
            const delRol     = _rolesCache[roleId] ||
                (ROLES_SISTEMA_DEFECTO[roleId] || ROLES_SISTEMA_DEFECTO.BARTENDER).permissions;
            const setRol     = new Set(activo ? delRol : []);
            const overrides  = activo ? _sanitizarOverrides(userData && userData.permissionOverrides) : {};
            const comodin    = setRol.has('*');

            const estados = {};
            PERMISOS_CATALOGO.forEach(function(p) {
                if (comodin)                      estados[p] = 'comodin';
                else if (overrides[p] === 'deny')  estados[p] = 'revocado';
                else if (overrides[p] === 'allow') estados[p] = 'asignado';
                else if (setRol.has(p))            estados[p] = 'heredado';
                else                               estados[p] = 'ninguno';
            });

            return {
                roleId:      roleId,
                legacyRole:  legacyRole,
                activo:      activo,
                comodin:     comodin,
                permisosRol: Array.from(setRol),
                overrides:   overrides,
                estados:     estados,
                concedidos:  PERMISOS_CATALOGO.filter(function(p) {
                    return estados[p] === 'comodin' || estados[p] === 'asignado' || estados[p] === 'heredado';
                })
            };
        }
        window.permisosEfectivos = permisosEfectivos;

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 2 (D3) — AREAS ASIGNADAS POR USUARIO
        //  ────────────────────────────────────────────────────────────────────
        //  Decision del propietario: el campo AUSENTE significa TODAS las
        //  areas, nunca "ninguna". Cualquier otra interpretacion dejaria sin
        //  poder contar, el dia del despliegue, a todo el personal existente
        //  —ningun documento usuarios/{uid} tiene hoy este campo—.
        //  La restriccion solo empieza a existir cuando un administrador fija
        //  una lista explicita.
        //
        //  Un array vacio SI significa "ninguna area": es una decision
        //  deliberada del administrador, distinta de la ausencia del campo.
        // ══════════════════════════════════════════════════════════════════════
        function areasDeUsuario(userData) {
            const raw = userData && userData.areasAsignadas;
            if (!Array.isArray(raw)) return null; // null = sin restriccion = todas
            return raw.filter(function(a) { return typeof a === 'string' && a; });
        }
        window.areasDeUsuario = areasDeUsuario;

        // ¿Puede el usuario de ESTA sesion operar sobre el area indicada?
        // Un administrador (comodin) nunca queda restringido por areas.
        function puedeOperarArea(area) {
            if (!area) return false;
            if (isAdmin()) return true;
            const permitidas = areasDeUsuario(_lastUserData);
            if (permitidas === null) return true; // campo ausente = todas
            return permitidas.indexOf(area) !== -1;
        }
        window.puedeOperarArea = puedeOperarArea;

        // ══════════════════════════════════════════════════════════════════════
        //  FASE 2B — CONTEO CIEGO
        //  ────────────────────────────────────────────────────────────────────
        //  Predicado ÚNICO de privacidad. Todo render, toda consulta y todo
        //  volcado de datos que pueda contener el conteo de OTRA persona pasa
        //  por aquí. Antes esa decisión estaba repartida en una docena de
        //  isAdmin() sueltos, y algunos sitios simplemente no la tomaban.
        //
        //  Un administrador lo cumple siempre por el comodín '*'. Puede
        //  delegarse a un supervisor concediéndole inventory.viewAll, que la
        //  pantalla de permisos marca como sensible justamente porque rompe el
        //  conteo ciego.
        // ══════════════════════════════════════════════════════════════════════
        function puedeVerConteosAjenos() {
            return hasPermission('inventory.viewAll');
        }
        window.puedeVerConteosAjenos = puedeVerConteosAjenos;

        // ══════════════════════════════════════════════════════════════════════
        //  _purgarConteosAjenosLocales()
        //  ────────────────────────────────────────────────────────────────────
        //  Cerrar las reglas de Firestore no basta. Los conteos ajenos ya
        //  viajaron al teléfono de cada bartender y quedaron guardados en
        //  localStorage y en IndexedDB, donde sobreviven a reinicios y de donde
        //  el respaldo JSON los podía sacar. Mientras esa copia siga ahí, la
        //  privacidad sería solo visual.
        //
        //  Se ejecuta en cada resolución del contexto de autorización y es
        //  idempotente: si el usuario SÍ puede ver conteos ajenos, no hace
        //  nada. Mismo patrón que el vaciado de allUsersAuditoria que ya
        //  existía en _reconciliarListenersPorAutorizacion().
        // ══════════════════════════════════════════════════════════════════════
        function _purgarConteosAjenosLocales() {
            if (!_authzState.loaded) return;   // sin contexto resuelto no se decide nada
            if (puedeVerConteosAjenos()) return;

            let habia = false;
            try {
                if (typeof auditoriaConteoPorUsuario !== 'undefined' &&
                    auditoriaConteoPorUsuario && Object.keys(auditoriaConteoPorUsuario).length) {
                    habia = true;
                    Object.keys(auditoriaConteoPorUsuario).forEach(function(k) {
                        delete auditoriaConteoPorUsuario[k];
                    });
                }
                // auditoriaConteo es el agregado de TODOS los dispositivos. Un
                // no-admin nunca lo muestra (siempre lee myAuditoriaConteo),
                // así que vaciarlo no le quita nada propio.
                if (typeof auditoriaConteo !== 'undefined' &&
                    auditoriaConteo && Object.keys(auditoriaConteo).length) {
                    habia = true;
                    Object.keys(auditoriaConteo).forEach(function(k) {
                        delete auditoriaConteo[k];
                    });
                }
            } catch (_) {}

            try {
                localStorage.removeItem('inventarioApp_auditoriaConteoPorUsuario');
                localStorage.removeItem('inventarioApp_auditoriaConteo');
            } catch (_) {}

            try {
                if (typeof _idbSet === 'function') {
                    _idbSet('auditoriaConteoPorUsuario', {}).catch(function() {});
                    _idbSet('auditoriaConteo', {}).catch(function() {});
                }
            } catch (_) {}

            if (habia) {
                console.info('[Privacidad] Conteos ajenos purgados del dispositivo ' +
                             '(este usuario no tiene inventory.viewAll).');
            }
        }
        window._purgarConteosAjenosLocales = _purgarConteosAjenosLocales;

        // ══════════════════════════════════════════════════════════════════════
        //  ETAPA 14.1.1 — SINCRONIZACIÓN EN TIEMPO REAL DEL CONTEXTO DE
        //  AUTORIZACIÓN
        //  ────────────────────────────────────────────────────────────────────
        //  Dos listeners, MISMO patrón de desduplicación que el resto de la
        //  app (_unsubX + guard "si ya existe, no crear otro" — ver
        //  subscribeNotificacionesUsuario/subscribeAjustesPendientes, etc.):
        //
        //    usuarios/{uid}   (SIEMPRE el propio uid, nunca otros usuarios)
        //    roles/{roleId}   (SOLO el rol actualmente resuelto de ESTE
        //                      usuario — nunca todos los roles del catálogo)
        //
        //  Ambos convergen en UNA sola función de reconciliación,
        //  _actualizarAuthzState(), que es la única que escribe _authzState.
        //  No existe una segunda ruta de resolución de permisos.
        // ══════════════════════════════════════════════════════════════════════
        let _unsubUsuarioPropio   = null;
        let _unsubRolActual       = null;
        let _rolEscuchadoActualId = null;
        let _lastUserData         = null; // último perfil conocido de usuarios/{uid} — fuente para reconciliar

        // Huella comparable del estado de autorización — permite detectar si
        // un nuevo cálculo realmente cambió algo antes de re-renderizar
        // (PASO 3.9 / PASO 11: evitar reconstrucciones y renders innecesarios).
        function _huellaAuthz(state) {
            if (!state || !state.loaded) return 'unloaded';
            const perms = state.permissions ? Array.from(state.permissions).sort().join(',') : '';
            const overr = state.overrides ? Object.keys(state.overrides).sort().map(function(k) { return k + ':' + state.overrides[k]; }).join(',') : '';
            return state.roleId + '|' + perms + '|' + overr + '|' + (state.disabled ? '1' : '0');
        }

        // ══════════════════════════════════════════════════════════════════════
        //  _actualizarAuthzState() — ÚNICA función de reconciliación del
        //  contexto de autorización. Se invoca desde tres disparadores
        //  posibles: carga inicial (loadUserRole), snapshot de usuarios/{uid},
        //  snapshot de roles/{roleId}.
        //
        //  SIEMPRE re-deriva TODO desde la fuente más fresca conocida
        //  (_lastUserData + _rolesCache) en vez de confiar en cuál de los dos
        //  listeners la disparó — así, sin importar el orden de llegada de
        //  los eventos, el resultado final es determinista (PASO 10: cambio
        //  de rol + cambio de permisos del rol casi simultáneo). Si el roleId
        //  resuelto cambió respecto al que se estaba escuchando, esta función
        //  reapunta el listener de rol automáticamente (PASO 5).
        // ══════════════════════════════════════════════════════════════════════
        function _actualizarAuthzState() {
            if (!currentUserUid || !_lastUserData) return;

            const legacyRole  = _lastUserData.role || 'user';
            const roleId      = _roleCanonico(legacyRole);
            const status      = _lastUserData.status || 'activo';
            const cuentaActiva = status !== 'inactivo';

            // PASO 5/10: si el rol resuelto cambió, reapuntar el listener de
            // rol ANTES de leer _rolesCache[roleId] (puede que todavía no
            // tengamos ese rol en caché — _resolverPermisosDeRol más abajo
            // cubre ese primer instante con su propio fallback).
            if (roleId !== _rolEscuchadoActualId) {
                _suscribirRolActual(roleId);
            }

            const permisosDelRol = _rolesCache[roleId] ||
                (ROLES_SISTEMA_DEFECTO[roleId] || ROLES_SISTEMA_DEFECTO.BARTENDER).permissions;

            // PASO 7 — status='inactivo': se invalida el contexto de
            // autorización (permisos VACÍOS) en vez de forzar logout. Ver
            // justificación en el entregable de esta etapa.
            const permisosEfectivos = cuentaActiva ? new Set(permisosDelRol) : new Set();
            const overridesEfectivos = cuentaActiva ? _sanitizarOverrides(_lastUserData.permissionOverrides) : {};

            const eraActivaAntes = _authzState.loaded && !_authzState.disabled;
            const huellaAnterior = _huellaAuthz(_authzState);

            _authzState = { // reemplazo ATÓMICO — nunca una mutación parcial
                loaded:      true,
                uid:         currentUserUid,
                legacyRole:  legacyRole,
                roleId:      roleId,
                permissions: permisosEfectivos,
                overrides:   overridesEfectivos,
                disabled:    !cuentaActiva
            };

            // FASE 2B — la purga va ANTES de la salida temprana: es
            // idempotente y barata, y tiene que ejecutarse aunque la huella
            // no haya cambiado (p. ej. al rehidratar la sesión con conteos
            // ajenos ya cacheados de una versión anterior de la app).
            _purgarConteosAjenosLocales();

            if (_huellaAuthz(_authzState) === huellaAnterior) return; // nada cambió de verdad → no re-renderizar

            console.info('[Permisos] Contexto de autorización actualizado:', {
                roleId: roleId,
                permisos: permisosEfectivos.has('*') ? '*' : permisosEfectivos.size,
                disabled: !cuentaActiva
            });

            if (!cuentaActiva && eraActivaAntes) {
                showNotification('⚠️ Tu cuenta fue desactivada por un administrador. Algunas acciones ya no están disponibles.');
            } else if (cuentaActiva && !eraActivaAntes && _authzState.loaded) {
                showNotification('✅ Tu cuenta fue reactivada.');
            }

            applyRoleUI(); // re-renderiza badge/nav/tab actual con las restricciones vigentes

            // MICROFASE P0.2 (REQUISITO P1): tras aplicar la UI, reconciliar
            // qué CONJUNTO de listeners de datos debe estar activo. Antes,
            // esta decisión se tomaba UNA sola vez dentro de loadUserRole() y
            // nunca se revisaba de nuevo — un cambio de rol en tiempo real
            // (14.1.1) actualizaba _authzState/la UI correctamente, pero un
            // admin degradado seguía recibiendo en segundo plano los datos
            // de subscribeAllUsersAuditoria()/subscribeAjustesPendientes().
            _reconciliarListenersPorAutorizacion();
        }

        // ══════════════════════════════════════════════════════════════════════
        //  _reconciliarListenersPorAutorizacion() — MICROFASE P0.2 (REQUISITO
        //  P1.1: "un solo punto de reconciliación")
        //  ────────────────────────────────────────────────────────────────────
        //  ÚNICA función que decide qué conjunto de listeners de datos debe
        //  estar activo, según isAdmin() YA RESUELTO por _actualizarAuthzState()
        //  o por el bootstrap síncrono de loadUserRole(). Se invoca:
        //    1. Al final de loadUserRole() (arranque de sesión) — reemplaza al
        //       bloque if(isAdmin()){...}else{...} que antes vivía ahí inline,
        //       para que exista un único camino, no dos que puedan divergir.
        //    2. Al final de _actualizarAuthzState() en cada reconciliación de
        //       autorización en tiempo real (14.1.1).
        //
        //  Idempotente (REQUISITO P1.7): si el modo (admin/usuario) no
        //  cambió respecto a la última llamada, no hace nada — no
        //  desuscribe ni vuelve a suscribir nada innecesariamente, sin
        //  importar cuántas veces se invoque.
        // ══════════════════════════════════════════════════════════════════════
        let _modoListenersActual = null; // null | 'admin' | 'usuario' — qué conjunto está activo AHORA MISMO

        function _reconciliarListenersPorAutorizacion() {
            if (!currentUserUid) return; // sin sesión, nada que reconciliar

            const modoNuevo = isAdmin() ? 'admin' : 'usuario';
            if (modoNuevo === _modoListenersActual) { _reconciliarConteosAjenosNoAdmin(); return; } // modo igual → solo el permiso viewAll

            const modoAnterior = _modoListenersActual;
            _modoListenersActual = modoNuevo;

            if (modoNuevo === 'admin') {
                // Se ganó autorización de admin (o es el arranque inicial ya
                // siendo admin): apagar listeners de "usuario" que ya no
                // corresponden, encender los de "admin".
                if (typeof _unsubMyAuditoria === 'function') { _unsubMyAuditoria(); _unsubMyAuditoria = null; }
                if (typeof _unsubNotifs      === 'function') { _unsubNotifs();      _unsubNotifs      = null; }
                // subscribeCatalogoAdmin() es un no-op (el admin publica el
                // catálogo, no necesita escucharlo) — se apaga igualmente el
                // listener de catálogo de usuario para no dejarlo huérfano.
                if (typeof _unsubCatalogo === 'function') { _unsubCatalogo(); _unsubCatalogo = null; }
                // RECETARIO-1 — a diferencia del catálogo, subscribeRecetarioAdmin()
                // SÍ es un listener real (ver comentario en su definición).
                if (typeof _unsubRecetario === 'function') { _unsubRecetario(); _unsubRecetario = null; }

                subscribeAjustesPendientes();
                subscribeCatalogoAdmin();
                subscribeRecetarioAdmin();
                subscribeAllUsersAuditoria(); // Admin ve todos los conteos en tiempo real

                console.info('[Permisos] Listeners reconciliados → modo ADMIN' + (modoAnterior ? ' (antes: ' + modoAnterior + ')' : ' (arranque)'));
            } else {
                // Se perdió autorización de admin (degradación en tiempo
                // real) o es el arranque inicial como no-admin: apagar
                // listeners administrativos INMEDIATAMENTE y limpiar los
                // datos ya recibidos que ya no corresponde conservar.
                if (typeof _unsubAllUsers === 'function') { _unsubAllUsers(); _unsubAllUsers = null; }
                if (typeof _unsubAjustes  === 'function') { _unsubAjustes();  _unsubAjustes  = null; }
                if (typeof _unsubCatalogo === 'function') { _unsubCatalogo(); _unsubCatalogo = null; }
                if (typeof _unsubRecetario === 'function') { _unsubRecetario(); _unsubRecetario = null; }

                // REQUISITO P1.2 (pasos 6-7-9 del ticket): sin esto, los
                // conteos de TODOS los usuarios y los ajustes administrativos
                // seguirían siendo accesibles en memoria (allUsersAuditoria,
                // _ajustes) aunque los listeners ya estén apagados.
                allUsersAuditoria = {};
                _ajustes = [];
                // FASE 2B — allUsersAuditoria ya se vaciaba aquí, pero los
                // conteos ajenos también vivían en auditoriaConteo y
                // auditoriaConteoPorUsuario, que sí se persisten.
                _purgarConteosAjenosLocales();

                subscribeCatalogoUsuario();
                subscribeRecetarioUsuario();
                subscribeNotificacionesUsuario();
                subscribeMyAuditoria(); // Usuario escucha sus propios desbloqueos

                console.info('[Permisos] Listeners reconciliados → modo USUARIO' + (modoAnterior ? ' (antes: ' + modoAnterior + ')' : ' (arranque)'));
                _reconciliarConteosAjenosNoAdmin();
            }
        }

        // ══════════════════════════════════════════════════════════════════════
        //  v5.68 — CONTEOS DE TODOS EN VIVO PARA inventory.viewAll (no admin)
        //  ────────────────────────────────────────────────────────────────────
        //  Un Subjefe con "ver todos los conteos" abría Físico vs Sistema en el
        //  teléfono y no veía a los demás: el listener de todos los conteos solo
        //  se encendía en modo admin (y las reglas no le dejaban leer). El
        //  permiso puede concederse o retirarse en tiempo real sin que cambie
        //  el modo admin/usuario, así que se reconcilia aparte, en cada llamada.
        //  Idempotente. El modo admin ya enciende el listener por su cuenta.
        // ══════════════════════════════════════════════════════════════════════
        function _reconciliarConteosAjenosNoAdmin() {
            if (!currentUserUid || isAdmin()) return;
            const quiere = typeof puedeVerConteosAjenos === 'function' && puedeVerConteosAjenos();
            const escucha = typeof _unsubAllUsers === 'function';
            if (quiere && !escucha) {
                subscribeAllUsersAuditoria();
                console.info('[Permisos] inventory.viewAll → conteos de todos en vivo');
            } else if (!quiere && escucha) {
                _unsubAllUsers(); _unsubAllUsers = null;
                allUsersAuditoria = {};
                _purgarConteosAjenosLocales();
                console.info('[Permisos] Sin inventory.viewAll → se apaga el listener de conteos ajenos');
            }
        }

        // Listener en vivo del PROPIO documento usuarios/{uid} — única fuente
        // de verdad para role/status/permissionOverrides/displayName de este
        // usuario. Nunca se suscribe al doc de otro usuario.
        function _suscribirUsuarioPropio(uid) {
            if (!_db || !uid || _unsubUsuarioPropio) return; // desduplicación (PASO 11)
            _unsubUsuarioPropio = _db.collection('usuarios').doc(uid).onSnapshot(function(snap) {
                if (snap.exists) {
                    _lastUserData = snap.data();
                } else {
                    _lastUserData = _lastUserData || { role: 'user' };
                }
                _actualizarAuthzState();
            }, function(err) {
                console.warn('[Permisos] Error en listener de usuarios/' + uid + ':', err);
                // PASO 16 (offline): un error de listener NO borra _lastUserData
                // ni _authzState — se conserva el último contexto conocido de
                // forma segura hasta que el SDK reconecte por su cuenta.
            });
        }

        // Listener en vivo del documento roles/{roleId} ACTUALMENTE en uso
        // por este usuario — SOLO ese, nunca una suscripción a todos los
        // roles del catálogo (PASO 2). Si el roleId del usuario cambia, este
        // listener se destruye y se vuelve a crear apuntando al nuevo roleId.
        function _suscribirRolActual(roleId) {
            if (!_db || !roleId) return;
            if (_unsubRolActual && _rolEscuchadoActualId === roleId) return; // ya escuchando este mismo rol
            if (typeof _unsubRolActual === 'function') { _unsubRolActual(); _unsubRolActual = null; }
            _rolEscuchadoActualId = roleId;
            _unsubRolActual = _db.collection('roles').doc(roleId).onSnapshot(function(snap) {
                if (snap.exists && Array.isArray(snap.data().permissions)) {
                    _rolesCache[roleId] = snap.data().permissions;
                } else {
                    delete _rolesCache[roleId]; // fallback a ROLES_SISTEMA_DEFECTO
                }
                _actualizarAuthzState();
            }, function(err) {
                console.warn('[Permisos] Error en listener de roles/' + roleId + ':', err);
            });
        }

        let _syncEnabled    = true;
        let _unsubAjustes   = null;
        let _unsubCatalogo  = null;
        let _unsubNotifs    = null;
        let _unsubMainDoc   = null;  // FIX SYNC-3: listener del documento principal de inventario
        let _unsubRecetario = null;  // RECETARIO-1 — mismo patron que _unsubCatalogo

        // ══════════════════════════════════════════════════════════════════════
        //  FIX SYNC-3: LISTENER EN TIEMPO REAL DEL DOCUMENTO PRINCIPAL
        // ══════════════════════════════════════════════════════════════════════
        /**
         * subscribeMainDoc()
         * ───────────────────
         * Establece un onSnapshot en inventarioApp/{FIRESTORE_DOC_ID}.
         * Cuando admin (u otro dispositivo) escribe en Firestore, TODOS los
         * dispositivos reciben la actualización vía WebSocket en ~100-500ms,
         * sin necesidad de polling ni recarga manual.
         *
         * Anti-echo de 2 capas:
         *  1. hasPendingWrites = true → el cambio viene de este propio dispositivo
         *     (Firestore lo marca antes de confirmación del servidor) → ignorar.
         *  2. _lastWrittenBy === currentUserUid → confirmación de que escribió
         *     este mismo usuario → ignorar.
         *
         * Si ninguna capa bloquea → es un cambio externo (admin u otro bartender)
         * → llamar _applyCloudData() para actualizar estado y renderizar UI.
         */
        let _mainDocReconnectAttempts = 0;
        let _mainDocReconnectTimer = null;

        function subscribeMainDoc() {
            if (!_db) return;
            // Cancelar listener anterior si existía (ej. tras cierre de sesión)
            if (typeof _unsubMainDoc === 'function') { _unsubMainDoc(); _unsubMainDoc = null; }
            if (_mainDocReconnectTimer) { clearTimeout(_mainDocReconnectTimer); _mainDocReconnectTimer = null; }

            const docRef = _db.collection('inventarioApp').doc(FIRESTORE_DOC_ID);
            _unsubMainDoc = docRef.onSnapshot(
                { includeMetadataChanges: true },
                function(snapshot) {
                    _mainDocReconnectAttempts = 0; // snapshot recibido con éxito: resetear contador de reintentos
                    if (!snapshot.exists) return;

                    // Capa 1: ignorar escrituras propias aún en tránsito (optimistic updates)
                    if (snapshot.metadata.hasPendingWrites) return;

                    const data = snapshot.data();

                    // HOTFIX 4.18: la sesión vigente (y su Inventario Físico) se
                    // reconcilia ANTES de las capas siguientes. Capa 2 descarta lo
                    // escrito por el mismo uid (la laptop de la misma cuenta no se
                    // enteraba de lo creado en el teléfono) y la comparación de
                    // _lastModified descarta todo si lo local es igual o más nuevo
                    // (el inventario no reaparecía al reabrir la app). Idempotente:
                    // si la sesión es la misma solo asegura la suscripción.
                    _reconciliarSesionDesdeDocPrincipal(data, 'mainDoc');

                    // Capa 2: ignorar si fue este mismo usuario/dispositivo quien escribió
                    const writerUid = data._lastWrittenBy;
                    if (writerUid && writerUid === currentUserUid) return;

                    // Cambio externo confirmado: admin o bartender distinto.
                    // Si es del servidor (no del caché local) proceder siempre.
                    if (snapshot.metadata.fromCache) return; // caché local, esperar confirmación red

                    const cloudTs = data._lastModified || 0;
                    const localTs = parseInt(localStorage.getItem('inventarioApp_lastModified') || '0', 10);

                    if (cloudTs <= localTs) return; // no hay nada más nuevo que lo local

                    console.info('[RT-Sync] Cambio externo detectado por', writerUid || 'desconocido',
                                 '— aplicando datos de admin/red…');
                    updateCloudSyncBadge('syncing');

                    _applyCloudData(data).then(function() {
                        const quien = data._lastWrittenRole === 'admin' ? '👑 Admin' : '👤 Usuario';
                        showNotification('🔄 Inventario actualizado por ' + quien);
                    }).catch(function(err) {
                        console.error('[RT-Sync] Error aplicando datos externos:', err);
                        updateCloudSyncBadge('error');
                    });
                },
                function(err) {
                    // FIX-PROP-4: antes este error solo se registraba en consola y el
                    // listener quedaba muerto para el resto de la sesión — un dispositivo
                    // así nunca se enteraba de una nueva auditoría hasta recargar la
                    // página. Ahora se reintenta la suscripción con backoff acotado
                    // (hasta 5 intentos, 3s/6s/12s/24s/48s), y se refleja en el badge
                    // de sincronización para que no sea un fallo silencioso.
                    console.warn('[RT-Sync] Error en listener del documento principal:', err);
                    _unsubMainDoc = null;
                    if (_mainDocReconnectAttempts < 5) {
                        _mainDocReconnectAttempts++;
                        const espera = Math.min(3000 * Math.pow(2, _mainDocReconnectAttempts - 1), 48000);
                        updateCloudSyncBadge('error');
                        console.info('[RT-Sync] Reintentando suscripción en', espera, 'ms (intento', _mainDocReconnectAttempts, '/5)');
                        _mainDocReconnectTimer = setTimeout(function() {
                            if (navigator.onLine) subscribeMainDoc();
                        }, espera);
                    } else {
                        console.error('[RT-Sync] Listener del documento principal agotó sus reintentos — '
                            + 'se recuperará en la próxima recarga o reconexión de red.');
                    }
                }
            );

            console.info('[RT-Sync] Listener activo en inventarioApp/' + FIRESTORE_DOC_ID);
        }
        let _notificaciones = [];
        let _ajustes        = [];
        let _conteoSearchTerm = '';   // búsqueda dentro del conteo de inventario
        let _csSearchTimer    = null;  // debounce handle del buscador inteligente
        // FIX-BUSCADOR-PEDIDOS-HISTORIA (BarInventario): estado del buscador en
        // las pestañas de Pedidos e Historia — transitorio, no se persiste
        // (igual que _conteoSearchTerm), se reinicia en cada carga de la app.
        let _pedidosSearchTerm  = '';
        let _historiaSearchTerm = '';
        let _pedSearchTimer     = null;
        let _histSearchTimer    = null;
        // FASE 11B — búsqueda dentro de "Físico vs Sistema". Mismo patrón:
        // transitoria, se reinicia en cada carga de la app.
        let _fvsSearchTerm     = '';

        // ETAPA 14.1: isAdmin() conserva firma y contrato ("¿privilegios
        // administrativos totales?") — ya NO compara currentUserRole
        // directamente, delega en el wildcard '*' resuelto por el nuevo
        // sistema de permisos (ver _authzState/hasPermission arriba). Ningún
        // llamador (+65 sitios en este archivo) necesita cambiar.
        function isAdmin() {
            return _authzState.loaded && !!_authzState.permissions && _authzState.permissions.has('*');
        }

        async function loadUserRole(uid, authMeta) {
            if (!_db || !uid) { currentUserRole = 'user'; _resetAuthzState(); applyRoleUI(); return; }
            currentUserUid = uid;
            let userData = null;
            try {
                const ref  = _db.collection('usuarios').doc(uid);
                const snap = await ref.get();
                if (snap.exists) {
                    userData = snap.data();
                    currentUserRole = userData.role || 'user';
                } else {
                    // v5.26 (hallazgo #8, escalada/pérdida de control) — ANTES
                    // esta rama auto-creaba SIEMPRE con role:'user' (BARTENDER
                    // activo), sin distinguir un alta genuina de una cuenta que
                    // YA existía y a la que le borraron usuarios/{uid}. Un admin
                    // que borraba el documento para "dar de baja" a alguien
                    // conseguía justo lo contrario: al siguiente inicio de
                    // sesión, esta función la resucitaba sola con permisos de
                    // BARTENDER por defecto, sin los overrides/áreas que tuviera
                    // (esos sí se pierden para siempre al borrar el documento —
                    // nunca se pueden recuperar — pero al menos ya no vuelven
                    // permisos activos por accidente).
                    //
                    // user.metadata.creationTime === lastSignInTime SOLO en el
                    // primer inicio de sesión de una cuenta de Firebase Auth
                    // recién creada; en cualquier otro caso la cuenta YA
                    // existía, así que un documento ausente significa que se
                    // borró, no que nunca se creó. Sin esa distinción (llamadas
                    // viejas a loadUserRole(uid), sin authMeta) se mantiene el
                    // comportamiento anterior — alta genuina.
                    const esPrimeraVezDeVerdad = !authMeta || !authMeta.creationTime || !authMeta.lastSignInTime
                        || authMeta.creationTime === authMeta.lastSignInTime;
                    if (esPrimeraVezDeVerdad) {
                        await ref.set({ uid, role: 'user', creadoEn: Date.now() });
                        currentUserRole = 'user';
                        userData = { uid: uid, role: 'user' };
                    } else {
                        console.warn('[Roles] usuarios/' + uid + ' no existe pero la cuenta ya tenía sesiones previas — se recrea INACTIVA, no como BARTENDER activo.');
                        await ref.set({ uid, role: 'user', status: 'inactivo', creadoEn: Date.now(),
                                         notaSistema: 'Documento recreado tras no encontrarse — revisar y reactivar manualmente.' });
                        currentUserRole = 'user';
                        userData = { uid: uid, role: 'user', status: 'inactivo' };
                    }
                }
                console.info('[Roles] Rol:', currentUserRole);
            } catch (e) {
                console.warn('[Roles] Error leyendo rol:', e);
                currentUserRole = 'user';
                userData = { role: 'user' };
            }

            // ETAPA 14.1: resolver roles/permisos ANTES de que isAdmin() se
            // use más abajo — subscribeAllUsersAuditoria() vs
            // subscribeMyAuditoria() depende de un isAdmin() ya resuelto.
            const roleId = _roleCanonico(currentUserRole);
            let permisosArray;
            try {
                permisosArray = await _resolverPermisosDeRol(roleId);
            } catch (e) {
                console.warn('[Permisos] Fallback a permisos por defecto para', roleId, e);
                permisosArray = (ROLES_SISTEMA_DEFECTO[roleId] || ROLES_SISTEMA_DEFECTO.BARTENDER).permissions;
            }
            _rolesCache[roleId] = permisosArray; // ETAPA 14.1.1: comparte caché con el listener en vivo

            // ETAPA 14.1.1: _lastUserData es la fuente que usará
            // _actualizarAuthzState() en cada reconciliación futura — se
            // establece aquí ANTES de la primera construcción de _authzState
            // para que ambas rutas (bootstrap inicial y reconciliaciones en
            // vivo posteriores) apliquen exactamente la misma regla de
            // status='inactivo' (ver PASO 7).
            _lastUserData = userData;
            const cuentaActivaInicial = (userData && userData.status) !== 'inactivo';
            _authzState = {
                loaded:      true,
                uid:         uid,
                legacyRole:  currentUserRole,
                roleId:      roleId,
                permissions: cuentaActivaInicial ? new Set(permisosArray) : new Set(),
                overrides:   cuentaActivaInicial ? _sanitizarOverrides(userData && userData.permissionOverrides) : {},
                disabled:    !cuentaActivaInicial
            };

            // FASE 2B — en cuanto se sabe qué puede ver este usuario, se
            // borran del dispositivo los conteos ajenos que pudieran haber
            // quedado cacheados de una sesión anterior.
            _purgarConteosAjenosLocales();

            // Asegurar (perezoso, idempotente) que los 3 roles de sistema
            // existan en Firestore — solo si este usuario es ADMIN.
            if (isAdmin()) {
                _asegurarRolesSistemaEnFirestore();
            }

            applyRoleUI();

            // ETAPA 14.1.1: listeners en tiempo real — mantienen _authzState
            // sincronizado con Firestore sin necesidad de logout/reload.
            // Se activan DESPUÉS del bootstrap síncrono de arriba (que ya
            // garantiza que isAdmin() esté resuelto para las suscripciones
            // que siguen) — nunca antes, para no cambiar el orden/timing que
            // ya dependía de esa resolución síncrona inicial.
            _suscribirUsuarioPropio(uid);
            _suscribirRolActual(roleId);

            // FIX SYNC-4: iniciar listener en tiempo real del documento principal
            // DESPUÉS de cargar el rol, para que _applyCloudData sepa si somos admin o user.
            subscribeMainDoc();

            // MICROFASE P0.2 (REQUISITO P1.1): antes este bloque decidía
            // directamente aquí, en línea, cuáles de los 6 listeners de
            // datos activar (if(isAdmin()){...}else{...}). Esa decisión
            // nunca se volvía a evaluar tras el arranque, así que un cambio
            // de rol en tiempo real (14.1.1) dejaba el conjunto de
            // listeners desactualizado respecto al isAdmin() vigente. Ahora
            // existe UN SOLO lugar que decide esto —
            // _reconciliarListenersPorAutorizacion()— invocado tanto aquí
            // (arranque) como al final de _actualizarAuthzState() (cambios
            // en tiempo real), para que nunca puedan divergir entre sí.
            _reconciliarListenersPorAutorizacion();
        }

        // ══════════════════════════════════════════════════════════════════════
        //  migrarRolesExistentes() — ETAPA 14.1
        //  ────────────────────────────────────────────────────────────────────
        //  Acción ADMINISTRATIVA EXPLÍCITA — NUNCA se ejecuta automáticamente
        //  al abrir la app. Recorre usuarios/* y reescribe SOLO el campo
        //  'role' de los documentos que todavía usan un valor legacy
        //  ('admin'/'user') hacia su equivalente canónico
        //  ('ADMIN'/'BARTENDER'). Idempotente: un usuario ya migrado (role ya
        //  es ADMIN/SUBJEFE_BARRA/BARTENDER) se omite sin escribir nada. No
        //  toca permissionOverrides, displayName, ni ningún otro campo.
        // ══════════════════════════════════════════════════════════════════════
        async function migrarRolesExistentes() {
            if (!hasPermission('users.update')) {
                showNotification('⚠️ No tienes permiso para migrar roles de usuario');
                return;
            }
            if (!_db)              { showNotification('📴 Sin conexión a Firestore'); return; }
            if (!navigator.onLine) { showNotification('📴 Sin conexión — intenta de nuevo con internet'); return; }

            showConfirm(
                '🔁 Migrar roles legacy a nuevo modelo\n\n' +
                'Esto actualizará el campo "role" de los usuarios que todavía usan ' +
                "'admin'/'user' hacia 'ADMIN'/'BARTENDER'.\n\n" +
                'Los usuarios ya migrados se omiten (operación segura de repetir). ' +
                'No se modifica ningún otro dato del usuario.\n\n' +
                '¿Continuar?',
                async function() {
                    showNotification('⏳ Migrando roles…');
                    try {
                        const snap = await _db.collection('usuarios').get();
                        const ROLES_VALIDOS_CANONICOS = new Set(Object.keys(ROLES_SISTEMA_DEFECTO));
                        let migrados = 0, omitidos = 0;
                        const docsToUpdate = [];
                        snap.forEach(function(doc) {
                            const data    = doc.data();
                            const rawRole = data.role;
                            if (ROLES_VALIDOS_CANONICOS.has(rawRole)) {
                                omitidos++; // ya migrado — no tocar (idempotencia)
                                return;
                            }
                            const nuevo = ROLE_LEGACY_A_CANONICO[rawRole];
                            if (!nuevo) {
                                omitidos++; // valor desconocido/no mapeable — no se toca por seguridad
                                return;
                            }
                            // REGLA ESPECIAL PARA ADMIN del ticket: defensa
                            // explícita adicional — esta rama nunca puede
                            // degradar a un admin, porque el único mapeo
                            // posible desde 'admin' es hacia 'ADMIN' (una
                            // equivalencia, no una degradación). Se deja el
                            // check aquí de todos modos, para que sea
                            // imposible incluso si el mapeo cambiara.
                            if (rawRole === 'admin' && nuevo !== 'ADMIN') return;
                            docsToUpdate.push({ ref: doc.ref, nuevo: nuevo });
                        });

                        // Batches de máximo 400 operaciones (margen bajo el límite de 500 de Firestore)
                        for (let i = 0; i < docsToUpdate.length; i += 400) {
                            const chunk = docsToUpdate.slice(i, i + 400);
                            const batch = _db.batch();
                            chunk.forEach(function(item) {
                                batch.update(item.ref, {
                                    role:      item.nuevo,
                                    updatedAt: Date.now(),
                                    updatedBy: currentUserUid
                                });
                            });
                            await batch.commit();
                            migrados += chunk.length;
                        }

                        showNotification('✅ Migración completa — ' + migrados + ' actualizado(s), ' + omitidos + ' ya estaban al día');
                        console.info('[Migración roles]', { migrados: migrados, omitidos: omitidos });
                    } catch (err) {
                        console.error('[Migración roles] Error:', err);
                        showNotification('❌ Error durante la migración — revisa la conexión e intenta de nuevo');
                    }
                }
            );
        }
        window.migrarRolesExistentes = migrarRolesExistentes;


        function applyRoleUI() {
            const badge = document.getElementById('sbRoleBadge');
            if (badge) {
                badge.innerHTML = isAdmin() ? '<i class="fa-solid fa-user-shield" aria-hidden="true"></i> Admin' : '<i class="fa-solid fa-user" aria-hidden="true"></i> Usuario';
                badge.className   = 'role-badge ' + (isAdmin() ? 'admin' : 'user');
            }
            renderTab();
        }

        // ── Toggle sincronización ──────────────────────────────────────────
        function toggleSyncEnabled() {
            // FASE 2A — settings.update. No delegable fuera de administración:
            // pausar la sincronización deja conteos sin subir sin que nadie lo note.
            if (!hasPermission('settings.update')) {
                showNotification('⚠️ No tienes permiso para pausar la sincronización');
                return;
            }
            _syncEnabled = !_syncEnabled;
            const pill = document.getElementById('syncPill');
            if (pill) pill.classList.toggle('on', _syncEnabled);
            if (_syncEnabled) {
                showNotification('☁️ Sync activado — subiendo pendientes…');
                if (_db && navigator.onLine && _cloudSyncPending) syncToCloud();
            } else {
                showNotification('📴 Sync desactivado — datos se guardarán localmente');
            }
        }

        // ── v5.28 — ¿hay cambios del catálogo sin publicar? ───────────────
        // Pedido de Eduardo (15-oct-2026): el botón Publicar de Productos se
        // ve gris mientras el catálogo de este teléfono es igual al publicado
        // y verde cuando hay cambios pendientes. La huella usa solo campos del
        // CATÁLOGO: stock/stockByArea y campos internos (_x) cambian al contar
        // y no son "cambios por publicar".
        var CATALOGO_HUELLA_LS = 'inventarioApp_catalogPublicadoHuella';

        function catalogoHuella(lista) {
            var txt = (Array.isArray(lista) ? lista : []).map(function(p) {
                if (!p) return '';
                return Object.keys(p).filter(function(k) {
                    return k.charAt(0) !== '_' && k !== 'stock' && k !== 'stockByArea';
                }).sort().map(function(k) {
                    var v = p[k];
                    return k + '=' + (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));
                }).join('|');
            }).sort().join('\n');
            var h = 0x811c9dc5;                       // FNV-1a 32 bits: barato y suficiente para comparar
            for (var i = 0; i < txt.length; i++) {
                h ^= txt.charCodeAt(i);
                h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
            }
            return (Array.isArray(lista) ? lista.length : 0) + ':' + h.toString(16);
        }

        function _catalogoRecordarPublicado(lista) {
            try { localStorage.setItem(CATALOGO_HUELLA_LS, catalogoHuella(lista)); } catch (_) {}
        }

        /** true si el catálogo local difiere del último publicado que vio este teléfono (o no se sabe). */
        function catalogoTieneCambiosSinPublicar() {
            var guardada = null;
            try { guardada = localStorage.getItem(CATALOGO_HUELLA_LS); } catch (_) {}
            if (!guardada) return (typeof products !== 'undefined' && products.length > 0);
            return guardada !== catalogoHuella(typeof products !== 'undefined' ? products : []);
        }

        // ── MÓDULO: CATÁLOGO (admin publica, usuarios reciben) ────────────
        async function publicarCatalogoFirestore() {
            if (!_db || !hasPermission('catalog.publish')) return false;
            try {
                await _db.collection('catalogo').doc('productos').set({
                    productos:        products,
                    publicadoPor:     currentUserUid,
                    publicadoEn:      Date.now(),
                    version:          Date.now()
                });
                _catalogoRecordarPublicado(products);   // v5.28 — Publicar vuelve a gris
                await crearNotificacion('catalogo', 'Admin publicó catálogo actualizado (' + products.length + ' productos)', null, true);
                showNotification('✅ Catálogo publicado a todos los usuarios');
                if (typeof activeTab !== 'undefined' && activeTab === 'productos' && typeof renderTab === 'function') renderTab();
                return true;    // v5.18 — el módulo Importar necesita saber si se publicó
            } catch (e) {
                console.error('[Catalogo] Error publicando:', e);
                showNotification('❌ Error al publicar catálogo');
                return false;
            }
        }

        /**
         * _vaciarCatalogoPublicado()
         * ──────────────────────────
         * Deja `catalogo/productos` vacío y con una versión más nueva, para
         * que todos los dispositivos adopten el vaciado por el mismo camino
         * por el que adoptan una publicación normal.
         *
         * No se borra el documento: si se borrara, los listeners verían
         * `snap.exists === false`, saldrían sin hacer nada, y cada aparato se
         * quedaría con su copia local de los 424 productos. Un documento
         * vacío con versión mayor sí es una instrucción que el listener
         * entiende.
         */
        async function _vaciarCatalogoPublicado() {
            if (!_db || !hasPermission('catalog.publish')) return false;
            const version = Date.now();
            await _db.collection('catalogo').doc('productos').set({
                productos:    [],
                publicadoPor: currentUserUid,
                publicadoEn:  version,
                version:      version,
                vaciado:      true
            });
            try {
                localStorage.setItem('inventarioApp_catalogVersion', String(version));
            } catch(_) {}
            console.info('[Catalogo] Catálogo publicado vaciado (v' + version + ').');
            return true;
        }

        function subscribeCatalogoUsuario() {
            if (!_db || _unsubCatalogo) return;
            _unsubCatalogo = _db.collection('catalogo').doc('productos')
                .onSnapshot(function(snap) {
                    if (!snap.exists) return;
                    const data = snap.data();
                    if (!Array.isArray(data.productos)) return;
                    // v5.28 — esto ES lo publicado: base para "cambios sin publicar".
                    _catalogoRecordarPublicado(data.productos);
                    // Solo actualizar si la versión del servidor es más nueva
                    const serverVersion = data.version || 0;
                    const localVersion  = parseInt(localStorage.getItem('inventarioApp_catalogVersion') || '0', 10);
                    if (serverVersion <= localVersion) return;

                    // D — un catálogo vacío con versión más nueva es la señal
                    // de que el administrador lo vació. Antes se descartaba
                    // junto con los snapshots inválidos (`length === 0` salía
                    // sin hacer nada), así que el vaciado no llegaba a ningún
                    // dispositivo y cada uno seguía con sus 424 productos.
                    if (data.productos.length === 0 && data.vaciado) {
                        _marcarCatalogoPurgado(serverVersion);
                        products = [];
                        syncStockByAreaFromConteo();
                        localStorage.setItem('inventarioApp_catalogVersion', String(serverVersion));
                        saveToLocalStorage();
                        renderTab();
                        showNotification('🗑️ El administrador vació el catálogo');
                        return;
                    }
                    if (data.productos.length === 0) return;
                    // FIX-CONCURRENCIA: mismo merge que _applyCloudData — conserva
                    // cualquier producto local aún no sincronizado en vez de borrarlo.
                    products = _mergeArrayByIdPreferCloud(products, data.productos);
                    // FIX: recalcular stockByArea desde inventarioConteo local después de recibir
                    // el catálogo del admin. Sin esto, el stockByArea que venía del admin
                    // sobreescribe el conteo local aunque el usuario ya había contado ese producto.
                    syncStockByAreaFromConteo();
                    localStorage.setItem('inventarioApp_catalogVersion', String(serverVersion));
                    saveToLocalStorage();
                    renderTab();
                    showNotification('📦 Catálogo actualizado por el administrador');
                    console.info('[Catalogo] Catálogo recibido:', products.length, 'productos');
                }, function(err) { console.warn('[Catalogo] Error en listener:', err); });
        }

        // ETAPA 15: antes era un no-op ("el admin publica, no necesita
        // escuchar"). Pero esa suposición solo era válida con UN admin activo
        // a la vez — el ticket exige explícitamente que un SEGUNDO dispositivo
        // admin reciba en tiempo real los cambios de catálogo publicados por
        // OTRO admin, sin logout/reload. Mismo listener, misma variable
        // compartida _unsubCatalogo y el mismo merge (_mergeArrayByIdPreferCloud)
        // que ya usa subscribeCatalogoUsuario() — no se duplica el motor.
        function subscribeCatalogoAdmin() {
            if (!_db || _unsubCatalogo) return;
            _unsubCatalogo = _db.collection('catalogo').doc('productos')
                .onSnapshot(function(snap) {
                    if (!snap.exists) return;
                    const data = snap.data();
                    if (!Array.isArray(data.productos)) return;
                    // v5.28 — esto ES lo publicado: base para "cambios sin publicar".
                    _catalogoRecordarPublicado(data.productos);
                    const serverVersion = data.version || 0;
                    const localVersion  = parseInt(localStorage.getItem('inventarioApp_catalogVersion') || '0', 10);
                    if (serverVersion <= localVersion) return; // ya lo tenemos (incluye el caso "yo mismo lo publiqué")

                    // D — mismo caso que en el listener de usuario: el vaciado
                    // hecho por OTRO administrador tiene que llegar aquí, o
                    // este dispositivo devolvería los 424 productos a la nube
                    // en su siguiente sincronización.
                    if (data.productos.length === 0 && data.vaciado) {
                        _marcarCatalogoPurgado(serverVersion);
                        products = [];
                        syncStockByAreaFromConteo();
                        localStorage.setItem('inventarioApp_catalogVersion', String(serverVersion));
                        saveToLocalStorage();
                        renderTab();
                        showNotification('🗑️ Otro administrador vació el catálogo');
                        return;
                    }
                    if (data.productos.length === 0) return;
                    products = _mergeArrayByIdPreferCloud(products, data.productos);
                    syncStockByAreaFromConteo();
                    localStorage.setItem('inventarioApp_catalogVersion', String(serverVersion));
                    saveToLocalStorage();
                    renderTab();
                    showNotification('📦 Catálogo actualizado desde otro dispositivo administrador');
                    console.info('[Catalogo][Admin] Catálogo recibido de otra instancia admin:', products.length, 'productos');
                }, function(err) { console.warn('[Catalogo][Admin] Error en listener:', err); });
        }

        // ── MÓDULO: RECETARIO (RECETARIO-1, 2026-09-27) ────────────────────
        // Mismo patron de documento unico "publicar/suscribir" que el
        // catalogo (ver arriba) — probado ya en produccion con 424 productos,
        // sin Cloud Functions ni lecturas por documento. Unica diferencia de
        // fondo: la LECTURA no exige catalog.publish/catalog.edit para
        // suscribirse, solo recipe.read (decision del propietario: "admin
        // edita, todos consultan" — ver claude/recetario-diseno-tecnico-2026-09-26.md).
        async function publicarRecetarioFirestore() {
            if (!_db || !hasPermission('recipe.edit')) return;
            // v5.66 — nunca se publica una receta dos veces.
            if (typeof _consolidarRecetasDuplicadas === 'function') _consolidarRecetasDuplicadas(recetas, 'publicar');
            const version = Date.now();
            try {
                await _db.collection('recetario').doc('recetas').set({
                    recetas:      recetas,
                    publicadoPor: currentUserUid,
                    publicadoEn:  version,
                    version:      version
                });
                try {
                    localStorage.setItem('inventarioApp_recetarioVersion', String(version));
                    localStorage.removeItem('inventarioApp_recetasUnificadas');
                } catch (_) {}
                if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
                await crearNotificacion('recetario', 'Admin publicó el recetario actualizado (' + recetas.length + ' recetas)', null, true);
                showNotification('✅ Recetario publicado a todos los usuarios');
            } catch (e) {
                console.error('[Recetario] Error publicando:', e);
                showNotification('❌ Error al publicar recetario');
            }
        }
        window.publicarRecetarioFirestore = publicarRecetarioFirestore;

        /**
         * _vaciarRecetarioPublicado()
         * Mismo mecanismo que _vaciarCatalogoPublicado(): un documento vacio
         * con version mas nueva, nunca un delete (ver el comentario de esa
         * funcion para el porque — onSnapshot necesita snap.exists===true).
         */
        async function _vaciarRecetarioPublicado() {
            if (!_db || !hasPermission('recipe.edit')) return false;
            const version = Date.now();
            await _db.collection('recetario').doc('recetas').set({
                recetas:      [],
                publicadoPor: currentUserUid,
                publicadoEn:  version,
                version:      version,
                vaciado:      true
            });
            try {
                localStorage.setItem('inventarioApp_recetarioVersion', String(version));
            } catch(_) {}
            console.info('[Recetario] Recetario publicado vaciado (v' + version + ').');
            return true;
        }
        window._vaciarRecetarioPublicado = _vaciarRecetarioPublicado;
        window._recetarioNubeLista = function() { return !_db || _recetarioNubeRecibida; };

        // v5.66 — true cuando este dispositivo ya recibió el recetario de la nube (o supo que no existe). Antes de eso no
        // se importa: el importador compara contra la memoria y, vacía, daba todas por «Nuevas» con otro id (duplicados).
        let _recetarioNubeRecibida = false;
        function _aplicarSnapshotRecetario(snap, origenLog) {
            _recetarioNubeRecibida = true;
            if (!snap.exists) return;
            const data = snap.data();
            if (!Array.isArray(data.recetas)) return;
            const serverVersion = data.version || 0;
            const localVersion  = parseInt(localStorage.getItem('inventarioApp_recetarioVersion') || '0', 10);
            if (serverVersion <= localVersion) return; // ya lo tenemos (incluye "yo mismo lo publiqué")

            if (data.recetas.length === 0 && data.vaciado) {
                recetas = [];
                localStorage.setItem('inventarioApp_recetarioVersion', String(serverVersion));
                saveToLocalStorage();
                if (typeof activeTab !== 'undefined' && activeTab === 'recetario') renderTab();
                showNotification('🗑️ El administrador vació el recetario');
                return;
            }
            if (data.recetas.length === 0) return;
            recetas = _mergeArrayByIdPreferCloud(recetas, data.recetas);
            // v5.66 — la unión por id dejaba juntas dos copias de la misma receta (mismo PV, ids distintos).
            if (typeof _consolidarRecetasDuplicadas === 'function') _consolidarRecetasDuplicadas(recetas, 'nube');
            // Hotfix 4.14 — el documento publicado puede traer recetas del
            // esquema anterior (nombre dentro de `pv`). Se curan al recibirlas,
            // así cada dispositivo se arregla solo sin esperar a que el
            // administrador vuelva a publicar. Ver js/91-recetario.js.
            if (typeof _migrarRecetasNomenclatura === 'function') _migrarRecetasNomenclatura(recetas);
            localStorage.setItem('inventarioApp_recetarioVersion', String(serverVersion));
            saveToLocalStorage();
            if (typeof activeTab !== 'undefined' && activeTab === 'recetario') renderTab();
            showNotification('📖 Recetario actualizado');
            console.info('[Recetario]' + (origenLog ? '[' + origenLog + ']' : ''), 'Recetario recibido:', recetas.length, 'recetas');
        }

        function subscribeRecetarioUsuario() {
            if (!_db || _unsubRecetario) return;
            _unsubRecetario = _db.collection('recetario').doc('recetas')
                .onSnapshot(function(snap) { _aplicarSnapshotRecetario(snap); },
                            function(err) { console.warn('[Recetario] Error en listener:', err); });
        }
        window.subscribeRecetarioUsuario = subscribeRecetarioUsuario;

        // El admin tambien escucha (no es un no-op como en catalogo): un
        // segundo dispositivo admin necesita ver en tiempo real lo que OTRO
        // admin publica, igual que subscribeCatalogoAdmin().
        function subscribeRecetarioAdmin() {
            if (!_db || _unsubRecetario) return;
            _unsubRecetario = _db.collection('recetario').doc('recetas')
                .onSnapshot(function(snap) { _aplicarSnapshotRecetario(snap, 'Admin'); },
                            function(err) { console.warn('[Recetario][Admin] Error en listener:', err); });
        }
        window.subscribeRecetarioAdmin = subscribeRecetarioAdmin;

        // ── MÓDULO: NOTIFICACIONES ─────────────────────────────────────────
        async function crearNotificacion(tipo, texto, destinatarioUid, broadcast) {
            if (!_db) return;
            try {
                const notif = {
                    tipo,
                    texto,
                    broadcast:        !!broadcast,
                    destinatarioUid:  destinatarioUid || null,
                    remitenteUid:     currentUserUid || null,
                    creadoEn:         Date.now(),
                    leido:            false
                };
                await _db.collection('notificaciones').add(notif);
            } catch (e) { console.warn('[Notif] Error creando notificación:', e); }
        }

        function subscribeNotificacionesUsuario() {
            if (!_db || !currentUserUid || _unsubNotifs) return;
            const uid = currentUserUid;
            // v5.82 — solo los últimos 14 días (mismo índice leido+creadoEn) y hasta 50; el «leído» es por dispositivo.
            _unsubNotifs = _db.collection('notificaciones')
                .where('leido', '==', false)
                .where('creadoEn', '>=', Date.now() - 14 * 86400000)
                .orderBy('creadoEn', 'desc')
                .limit(50)
                .onSnapshot(function(snap) {
                    _notificaciones = snap.docs
                        .map(function(d) { return Object.assign({ id: d.id }, d.data()); })
                        .filter(function(n) { return n.broadcast || n.destinatarioUid === uid; });
                    actualizarBadgeNotif();
                    if (activeTab === 'notificaciones') renderTab();
                }, function(err) { console.warn('[Notif] Error listener:', err); });
        }

        // v5.26 (hallazgo #12) — pintado del número de la campanita, separado
        // del conteo en sí para poder reusarlo desde subscribeAjustesPendientes()
        // (ver abajo): misma pastilla, dos fuentes distintas según el rol.
        function _pintarBadgeNotif(n) {
            const badge = document.getElementById('sbNotifBadge');
            if (!badge) return;
            if (n > 0) {
                badge.textContent = n > 9 ? '9+' : String(n);
                badge.style.display = '';
            } else {
                badge.style.display = 'none';
            }
        }
        // v5.82 — la campanita suma lo que cada rol puede atender: avisos sin leer (de la nube y de conteo,
        // este dispositivo) y, para administración, los ajustes pendientes de aprobar.
        function _notifItemsTodos() {
            const corte = Date.now() - 14 * 86400000;
            const nube = _notificaciones.filter(function(n) { return n.creadoEn >= corte; });
            const locales = (typeof avisosConteoLista === 'function') ? avisosConteoLista() : [];
            return nube.concat(locales).sort(function(a, b) { return (b.creadoEn || 0) - (a.creadoEn || 0); });
        }
        function _notifEsLeida(n) {
            return !!n.leido || (typeof notifEsLeida === 'function' && notifEsLeida(n.id));
        }
        function _ajustesPendientesN() {
            return _ajustes.filter(function(a) { return a.estado === 'pendiente'; }).length;
        }
        function actualizarBadgeNotif() {
            const sinLeer = _notifItemsTodos().filter(function(n) { return !_notifEsLeida(n); }).length;
            _pintarBadgeNotif(sinLeer + (isAdmin() ? _ajustesPendientesN() : 0));
        }

        function marcarNotifLeida(id) {
            if (!id) return;
            if (typeof notifMarcarLeidas === 'function') notifMarcarLeidas([id]);
            actualizarBadgeNotif();
            renderTab();
        }

        function marcarTodasLeidas() {
            if (typeof notifMarcarLeidas === 'function') notifMarcarLeidas(_notifItemsTodos().map(function(n) { return n.id; }));
            actualizarBadgeNotif();
            renderTab();
        }

        // ── MÓDULO: AJUSTES ────────────────────────────────────────────────
        function subscribeAjustesPendientes() {
            if (!_db || _unsubAjustes) return;
            _unsubAjustes = _db.collection('ajustes')
                .orderBy('creadoEn', 'desc')
                .limit(50)
                .onSnapshot(function(snap) {
                    _ajustes = snap.docs.map(function(d) { return Object.assign({ id: d.id }, d.data()); });
                    const pending = _ajustes.filter(function(a) { return a.estado === 'pendiente'; }).length;
                    if (pending > 0) showNotification('🔔 ' + pending + ' ajuste(s) pendiente(s) de aprobar');
                    // v5.26 (hallazgo #12) — el toast de arriba es efímero: se
                    // pierde si el admin no estaba mirando la pantalla en ese
                    // instante. solicitarAjuste() además escribía una
                    // notificación en 'notificaciones' con destinatarioUid:null
                    // y broadcast:false — invisible SIEMPRE, ni para el admin ni
                    // para nadie (ver _notificaciones, filtrado por n.broadcast ||
                    // n.destinatarioUid === uid), y el admin ni siquiera escucha
                    // esa colección (_reconciliarListenersPorAutorizacion la
                    // apaga en modo admin). Un ajuste pendiente ahora deja un
                    // rastro PERSISTENTE en la misma campanita del sidebar — no
                    // solo el toast del momento — así que sigue ahí aunque el
                    // admin estuviera desconectado cuando se solicitó.
                    actualizarBadgeNotif();   // v5.82: pendientes + avisos sin leer
                    if (activeTab === 'ajustes' || activeTab === 'notificaciones') renderTab();
                }, function(err) { console.warn('[Ajustes] Error listener:', err); });
        }

        async function solicitarAjuste(productoId, productoNombre, motivo, cantidadSugerida) {
            if (!_db || !currentUserUid) { showNotification('⚙️ Firebase requerido'); return; }
            if (!motivo || !motivo.trim()) { showNotification('⚠️ Escribe el motivo del ajuste'); return; }
            // FASE 7 (S2) — mismos límites que valida firestore.rules. Mejor
            // avisar aquí que ver "Error al enviar ajuste" sin explicación.
            if (motivo.trim().length > 500) { showNotification('⚠️ El motivo no puede pasar de 500 caracteres'); return; }
            // Antes: `cantidadSugerida || null` convertía un 0 sugerido en
            // "sin sugerencia". Un 0 es un dato válido (se acabó el producto).
            const sugerida = (typeof cantidadSugerida === 'number' && isFinite(cantidadSugerida)) ? cantidadSugerida : null;
            try {
                await _db.collection('ajustes').add({
                    productoId:       String(productoId || '').slice(0, 100),
                    productoNombre:   String(productoNombre || productoId || '').slice(0, 200),
                    motivo:           motivo.trim(),
                    cantidadSugerida: sugerida,
                    solicitanteUid:   currentUserUid,
                    estado:           'pendiente',
                    creadoEn:         Date.now()
                });
                // v5.26 (hallazgo #12) — este crearNotificacion() con
                // destinatarioUid:null y broadcast:false escribía un documento
                // que NADIE iba a leer nunca: ni el admin (no escucha
                // 'notificaciones' en ese modo — ver _reconciliarListenersPorAutorizacion),
                // ni nadie más (el filtro de _notificaciones exige
                // n.broadcast || n.destinatarioUid === uid, y ninguno de los
                // dos se cumplía). El aviso real al admin es
                // subscribeAjustesPendientes(), que ya corre en vivo mientras
                // administra y ahora además deja la campanita encendida — se
                // quita el escritura muerta en vez de mantener un rastro que
                // no le llega a nadie.
                showNotification('✅ Ajuste enviado al administrador');
            } catch (e) {
                console.error('[Ajustes] Error:', e);
                showNotification('❌ Error al enviar ajuste');
            }
        }

        async function resolverAjuste(ajusteId, accion) {
            // FASE 2A — SE DEJA DELIBERADAMENTE EN isAdmin(). Resolver una
            // solicitud de ajuste no tiene ningún permiso equivalente en el
            // catálogo, y protegerla con uno existente (closeOther, que el
            // Subjefe recibe por defecto) ampliaría en silencio lo que un
            // Subjefe puede hacer. Queda documentado como pendiente de
            // permiso propio; hasta entonces, administración exclusiva.
            if (!_db || !isAdmin()) return;
            try {
                await _db.collection('ajustes').doc(ajusteId).update({ estado: accion, resolvidoEn: Date.now(), resolvidoPor: currentUserUid });
                const aj = _ajustes.find(function(a) { return a.id === ajusteId; });
                if (aj) {
                    const txt = accion === 'aprobado' ? '✅ Ajuste aprobado: ' : '❌ Ajuste rechazado: ';
                    await crearNotificacion('ajuste', txt + aj.productoNombre, aj.solicitanteUid, false);
                }
                showNotification(accion === 'aprobado' ? '✅ Ajuste aprobado' : '❌ Ajuste rechazado');
            } catch (e) {
                console.error('[Ajustes] Error resolviendo:', e);
                showNotification('❌ Error al resolver ajuste');
            }
        }

        // ── MÓDULO: REPORTES ──────────────────────────────────────────────
        async function generarYPublicarReporte() {
            // v5.26 (hallazgo #13) — isAdmin() ademas de hasPermission(): la
            // Rule de reportes/{id} exige isAdminUser() sin mirar hasPerm(),
            // asi que un delegado que llegara a esta funcion (p. ej. si algun
            // dia se expone el boton fuera del bloque isAdmin() que ya lo
            // envuelve en 70/85) terminaria con un permission-denied del
            // servidor despues de ver "Generando reporte global…". Mismo
            // candado que ya tenian inventory.create e inventory.closeGlobal.
            if (!isAdmin() || !hasPermission('reports.export')) return;
            showNotification('⏳ Generando reporte global…');
            try {
                const AREAS = AREAS_CONTEO;

                // ── FASE 8 · EL REPORTE Y LA PANTALLA CUENTAN LO MISMO ────────
                //
                //  Antes esta función releía conteoAreas/{area}/dispositivos y
                //  PROMEDIABA las cuentas de cada aparato. La pantalla de
                //  auditoría, en cambio, usa auditoriaConteo, que aplica otra
                //  regla: si el admin contó ese producto en esa área, su conteo
                //  MANDA (ya vio el del bartender y corrigió encima); solo si
                //  ningún admin contó se resuelve entre usuarios por el más
                //  reciente (_recalcAdminAggregatedConteo, 45-inventario-datos).
                //
                //  Con dos reglas distintas sobre los mismos datos, el Excel
                //  descargable podía dar una cifra y la pantalla otra, para el
                //  mismo producto y en el mismo instante. El reporte, que es lo
                //  que se archiva y con lo que se discute, era el que mentía.
                //
                //  Además aquella colección se borraba entera al abrir cada
                //  nueva auditoría, así que el reporte dependía de datos que
                //  otro proceso vaciaba.
                //
                //  Ahora se lee auditoriaConteo, que ya está en memoria: misma
                //  regla que la pantalla, cero lecturas nuevas a Firestore y el
                //  dato de conflicto viaja al reporte en vez de perderse.
                //
                //  FASE 8C (26/09/2026): conteoAreas se retiró por completo
                //  (ver js/40-firestore.js). La función que la borraba en cada
                //  reinicio de auditoría se renombró a
                //  resetConteoMultiUsuarioEnFirestore() — ya solo limpia
                //  conteoMultiUsuario, que sigue activo.
                const fuente = (typeof auditoriaConteo !== 'undefined' && auditoriaConteo) ? auditoriaConteo : {};
                const conteoGlobal = {}; // { prodId: { area: { enteras, abiertas, numConteos, hayConflicto } } }
                let conDatos = 0;

                Object.keys(fuente).forEach(function(prodId) {
                    conteoGlobal[prodId] = {};
                    AREAS.forEach(function(area) {
                        const d = fuente[prodId] && fuente[prodId][area];
                        if (!d) {
                            conteoGlobal[prodId][area] = { enteras: 0, abiertas: [], numConteos: 0, hayConflicto: false };
                            return;
                        }
                        const abiertas = Array.isArray(d.abiertas)
                            ? d.abiertas.filter(function(v) { return typeof v === 'number' && v > 0; })
                            : [];
                        const enteras = typeof d.enteras === 'number' ? d.enteras : 0;
                        if (enteras > 0 || abiertas.length > 0) conDatos++;
                        conteoGlobal[prodId][area] = {
                            enteras:      enteras,
                            abiertas:     abiertas,
                            numConteos:   typeof d._usuarios === 'number' ? d._usuarios : 0,
                            hayConflicto: d._hayConflicto === true
                        };
                    });
                });

                // Un reporte con todo en cero no es un reporte: es una foto de
                // que nadie ha contado todavía, o de que este dispositivo no ha
                // recibido los conteos. Publicarlo en silencio haría que alguien
                // lo descargue y lo tome por bueno.
                if (conDatos === 0) {
                    showNotification('⚠️ No hay conteos para reportar todavía');
                    return;
                }

                const productosReporte = products.map(function(p) {
                    const porArea = {};
                    let totalEnteras = 0;
                    let totalAbiertas = 0;
                    AREAS.forEach(function(area) {
                        const d = (conteoGlobal[p.id] && conteoGlobal[p.id][area]) || { enteras: 0, abiertas: [], numConteos: 0 };
                        porArea[area] = d;
                        totalEnteras += d.enteras || 0;
                        (d.abiertas || []).forEach(function(oz) { totalAbiertas += (oz || 0); });
                    });
                    // Conservar datos técnicos del catálogo para la conversión oz→puntos
                    return {
                        id: p.id, nombre: p.name, unidad: p.unit || '',
                        grupo: p.group || 'General',
                        capacidadMl: p.capacidadMl || null,
                        pesoBotellaLlenaOz: p.pesoBotellaLlenaOz || null,
                        // R1 (regla 14) — el modo de conteo viaja con el producto.
                        // Sin esto, al reconstruir el reporte la casilla llegaria
                        // undefined, se leeria como "producto anterior a R1" y un
                        // producto configurado SIN conteo en oz se reinterpretaria
                        // como si lo tuviera. null = no definido, y asi se conserva.
                        conteoOzHabilitado: (typeof p.conteoOzHabilitado === 'boolean') ? p.conteoOzHabilitado : null,
                        porArea, totalEnteras, totalAbiertas
                    };
                });

                const reporte = {
                    id:             'REP-' + Date.now(),
                    fecha:          new Date().toLocaleString('es-MX'),
                    fechaTs:        Date.now(),
                    generadoPor:    currentUserUid,
                    productos:      productosReporte,
                    totalProductos: products.length
                };

                await _db.collection('reportes').doc(reporte.id).set(reporte);
                await crearNotificacion('reporte', '📊 Reporte global publicado — disponible para descarga', null, true);
                showNotification('✅ Reporte publicado. Los usuarios pueden descargarlo.');
                renderTab();
            } catch (e) {
                console.error('[Reporte] Error:', e);
                showNotification('❌ Error al generar reporte');
            }
        }

        // FIX #6 — descargarReporte: usar la misma lógica de exportToExcel('AUDITORIA')
        // con hoja "Auditoría", columnas completas (CapacidadML, PesoBotellaOz, Estado),
        // subtotales por grupo y Gran Total.
        async function descargarReporte(reporteId) {
            if (!_db) return;
            try {
                const snap = await _db.collection('reportes').doc(reporteId).get();
                if (!snap.exists) { showNotification('⚠️ Reporte no encontrado'); return; }
                const rep = snap.data();
                if (typeof XLSX === 'undefined') { showNotification('⏳ Cargando exportador Excel…'); return; }

                // Reconstruir el objeto de conteo compatible con exportToExcel
                const conteoReporte = {};
                (rep.productos || []).forEach(function(p) {
                    conteoReporte[p.id] = {};
                    AREAS_CONTEO.forEach(function(area) {
                        const d = p.porArea && p.porArea[area] ? p.porArea[area] : { enteras: 0, abiertas: [] };
                        conteoReporte[p.id][area] = {
                            enteras:  d.enteras  || 0,
                            abiertas: d.abiertas || []
                        };
                    });
                });

                // Reconstruir lista de productos con datos técnicos
                const productosConDatos = (rep.productos || []).map(function(p) {
                    const catalog = products.find(function(cp) { return cp.id === p.id; }) || {};
                    return Object.assign({}, catalog, {
                        id: p.id, name: p.nombre, unit: p.unidad, group: p.grupo,
                        capacidadMl:       p.capacidadMl       || catalog.capacidadMl,
                        pesoBotellaLlenaOz: p.pesoBotellaLlenaOz || catalog.pesoBotellaLlenaOz,
                        // R1 — manda lo que quedo grabado en el reporte; el catalogo
                        // pudo cambiar despues y el reporte es una fotografia.
                        conteoOzHabilitado: (typeof p.conteoOzHabilitado === 'boolean')
                                            ? p.conteoOzHabilitado : catalog.conteoOzHabilitado
                    });
                });

                exportToExcelConDatos('AUDITORIA', conteoReporte, productosConDatos,
                    'reporte_auditoria_' + rep.fechaTs + '.xlsx');
                showNotification('✅ Reporte descargado con formato Auditoría');
            } catch (e) {
                console.error('[Reporte] Error descargando:', e);
                showNotification('❌ Error al descargar reporte');
            }
        }

        /**
         * eliminarReporte(reporteId)
         * Solo admin puede eliminar un reporte global publicado de Firestore.
         * Pide confirmación antes de borrar y recarga la lista al terminar.
         */
        async function eliminarReporte(reporteId) {
            // v5.26 (hallazgo #13) — mismo candado doble que generarYPublicarReporte().
            if (!isAdmin() || !hasPermission('reports.export')) {
                showNotification('⚠️ No tienes permiso para eliminar reportes');
                return;
            }
            if (!_db) { showNotification('❌ Sin conexión a base de datos'); return; }
            showConfirm('¿Eliminar este reporte publicado?\n\nLos usuarios ya no podrán descargarlo. Queda una copia en la Papelera (administración puede restaurarlo).', async function() {
                try {
                    // v5.19 — PAPELERA: copia del reporte y borrado en el MISMO
                    // batch. Si la copia no se puede escribir, no se borra.
                    const repRef = _db.collection('reportes').doc(reporteId);
                    const repSnap = await repRef.get();
                    const batch = _db.batch();
                    if (repSnap.exists && typeof papeleraRegistroReporte === 'function') {
                        const reg = papeleraRegistroReporte(reporteId, repSnap.data(), { uidActor: currentUserUid });
                        batch.set(_db.collection('inventarioApp').doc(FIRESTORE_DOC_ID).collection('papelera').doc(reg.id), reg.data);
                    }
                    batch.delete(repRef);
                    await batch.commit();
                    showNotification('🗑️ Reporte eliminado (queda una copia en la Papelera)');
                    // Refrescar la lista de reportes en pantalla
                    const el = document.getElementById('historiaReportesList');
                    if (el) {
                        el.innerHTML = '<p class="ui-nota">Actualizando…</p>';
                        setTimeout(function() { renderTab(); }, 300);
                    }
                } catch (e) {
                    console.error('[Reporte] Error eliminando:', e);
                    showNotification('❌ Error al eliminar el reporte');
                }
            });
        }

        /**
         * exportToExcelConDatos(modo, conteoData, productsList, fileName)
         * FIX #6/#8 — Versión paramétrica de exportToExcel que acepta los datos
         * directamente en lugar de leer variables globales. Elimina el swap inseguro
         * de inventarioConteo = auditoriaConteo.
         * @param {string}  modo         'AUDITORIA' | 'INVENTARIO'
         * @param {object}  conteoData   Mapa { prodId: { area: { enteras, abiertas } } }
         * @param {Array}   productsList Lista de productos a exportar
         * @param {string}  [fileName]   Nombre del archivo de salida (opcional)
         */
function exportToExcelConDatos(modo, conteoData, productsList, fileName, areasOverride) {
    if (!Array.isArray(productsList) || productsList.length === 0) {
        showNotification('⚠️ No hay productos para exportar');
        return;
    }
    // FIX-1: Bloquear _applyCloudData durante el swap para que ningún
    // onSnapshot de Firestore lea los globals temporales.
    const _backupConteo = inventarioConteo;
    const _backupProducts = products;
    const _wasApplying = _applyingCloudData;
    _applyingCloudData = true;
    inventarioConteo = conteoData;
    products = productsList;
    try {
        exportToExcel(modo, fileName, areasOverride);
    } finally {
        inventarioConteo = _backupConteo;
        products = _backupProducts;
        _applyingCloudData = _wasApplying;
    }
}
        // ── RENDER: NOTIFICACIONES ─────────────────────────────────────────
        // R7d — el icono sale del TIPO de la notificación, no de un emoji dentro
        // del texto. Las notificaciones ya guardadas en Firestore (y las que
        // todavía se crean con emoji) se limpian solo al pintarlas: el dato
        // guardado no se modifica.
        function _notifIcono(tipo) {
            var mapa = { ajuste: 'pen-to-square', reporte: 'file-chart-column', catalogo: 'boxes-stacked', recetario: 'book', 'conteo-inicio': 'pen-to-square', 'conteo-fin': 'circle-check', 'conteo-cierre': 'lock', conteo: 'clipboard-list' };
            return '<i class="fa-solid fa-' + (mapa[tipo] || 'bell') + '" aria-hidden="true"></i>';
        }
        function _notifTextoLimpio(texto) {
            return String(texto == null ? '' : texto).replace(/^[\s\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\uFE0F\u200D]+/u, '');
        }
        // B14 (rediseño 2026-11) — Notificaciones agrupadas por día con hora relativa (la fecha exacta queda en el
        // title). Solo presentación: misma lista, mismo orden, mismos botones.
        function _notifDia(ms) {
            const d = new Date(ms); if (isNaN(d.getTime())) return 'Sin fecha';
            const hoy = new Date(); const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).getTime();
            const dia = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
            if (dia === base) return 'Hoy';
            if (dia === base - 86400000) return 'Ayer';
            return d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        }
        function _notifRelativa(ms) {
            const d = new Date(ms); if (isNaN(d.getTime())) return '';
            const min = Math.floor((Date.now() - d.getTime()) / 60000);
            if (min < 1 && min > -1) return 'ahora';
            if (min > 0 && min < 60) return 'hace ' + min + ' min';
            if (min >= 60 && min < 24 * 60) return 'hace ' + Math.floor(min / 60) + ' h';
            return d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
        }
        // v5.82 — Notificaciones: «Sin leer | Anteriores», fila completa tocable (marca leído y abre el módulo), avisos de conteo
        // y, para administración, los ajustes pendientes. El «leído» es por dispositivo (un aviso general ya no se oculta a todos).
        var _notifFiltro = 'nuevas';
        function notifFiltro(v) { _notifFiltro = (v === 'anteriores') ? 'anteriores' : 'nuevas'; renderTab(); }
        function notifAbrir(id) {
            const n = _notifItemsTodos().find(function(x) { return x.id === id; });
            if (typeof notifMarcarLeidas === 'function') notifMarcarLeidas([id]);
            actualizarBadgeNotif();
            const tipo = n ? String(n.tipo || '') : '';
            if (tipo === 'ajuste') { cfgAbrirSeccion('solicitudes'); switchTab('ajustes'); }
            else if (tipo === 'catalogo') switchTab('productos');
            else if (tipo === 'reporte') switchTab('historia');
            else if (tipo === 'recetario') switchTab('recetario');
            else if (tipo.indexOf('conteo') === 0) switchTab('inventario');
            else renderTab();
        }
        function notifIrAAjustes() { cfgAbrirSeccion('solicitudes'); switchTab('ajustes'); }
        window.notifFiltro = notifFiltro; window.notifAbrir = notifAbrir; window.notifIrAAjustes = notifIrAAjustes;

        function renderNotificacionesTab() {
            let html = '<div class="max-w-2xl mx-auto">';
            html += UI.cabecera('Notificaciones', 'Avisos del inventario y de tu equipo.');
            const items = _notifItemsTodos();
            const sinLeer = items.filter(function(n) { return !_notifEsLeida(n); });
            const anteriores = items.filter(_notifEsLeida);
            const verAnt = (_notifFiltro === 'anteriores');
            const visibles = verAnt ? anteriores : sinLeer;

            // Avisos del sistema en este teléfono (solo quien recibe avisos de conteo)
            if (typeof avisosConteoElegible === 'function' && avisosConteoElegible()) {
                const est = (typeof avisosPermisoEstado === 'function') ? avisosPermisoEstado() : 'nosoporta';
                html += '<div class="no-sis">';
                if (est === 'default') {
                    html += '<p class="ui-nota">Recibe un aviso del sistema cuando alguien empiece o termine de contar y cuando se cierre un área.</p>'
                          + '<button type="button" class="adm-btn primary" onclick="avisosPedirPermiso()"><i class="fa-solid fa-bell" aria-hidden="true"></i> Activar avisos en este teléfono</button>';
                } else if (est === 'granted') {
                    html += '<p class="ui-nota"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Avisos del sistema activos. Llegan con la app abierta o en segundo plano; con la app cerrada no.</p>';
                } else if (est === 'denied') {
                    html += '<p class="ui-nota ui-nota--error">Los avisos del sistema están bloqueados. Actívalos en los ajustes del navegador para este sitio.</p>';
                } else {
                    html += '<p class="ui-nota">Este navegador no admite avisos del sistema; los verás aquí dentro de la app.</p>';
                }
                html += '</div>';
            }

            // Administración: ajustes por aprobar
            const pend = (isAdmin() && !verAnt) ? _ajustesPendientesN() : 0;
            if (pend > 0) {
                html += '<button type="button" class="notif-item unread no-fila no-ajustes" onclick="notifIrAAjustes()">'
                      + '<span class="nt-icono"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i></span>'
                      + '<span class="notif-body"><span class="notif-text">' + pend + (pend === 1 ? ' ajuste pendiente de aprobar' : ' ajustes pendientes de aprobar') + '</span></span>'
                      + '<span class="bi-badge bi-badge--warn num">' + pend + '</span></button>';
            }

            const tab = function(id, texto, n, on) {
                return '<button type="button" role="tab" class="fvs-tab' + (on ? ' fvs-tab--on' : '') + '" aria-selected="' + (on ? 'true' : 'false') + '"'
                     + ' onclick="notifFiltro(\'' + jsArg(id) + '\')"><span>' + texto + '</span><span class="fvs-tab__n num">' + n + '</span></button>';
            };
            html += '<div class="fvs-tabs" role="tablist" aria-label="Avisos">' + tab('nuevas', 'Sin leer', sinLeer.length, !verAnt) + tab('anteriores', 'Anteriores', anteriores.length, verAnt) + '</div>';
            if (!verAnt && sinLeer.length) {
                html += '<div class="pg-acc"><button type="button" class="bt bt--secundario" onclick="marcarTodasLeidas()">'
                      + '<i class="fa-solid fa-check" aria-hidden="true"></i> Marcar todas leídas</button></div>';
            }

            if (visibles.length === 0) {
                html += '<div class="ui-vacio ui-vacio--caja"><i class="fa-solid fa-bell" aria-hidden="true"></i>'
                      + (verAnt ? 'Sin avisos anteriores (se guardan 14 días)' : 'Todo al día') + '</div>';
            } else {
                html += '<div class="notif-wrap">';
                let diaPrevio = null;
                visibles.forEach(function(n) {
                    const ts = n.creadoEn ? new Date(n.creadoEn).toLocaleString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
                    const dia = n.creadoEn ? _notifDia(n.creadoEn) : 'Sin fecha';
                    if (dia !== diaPrevio) { html += '<h3 class="notif-dia">' + escapeHtml(dia) + '</h3>'; diaPrevio = dia; }
                    // El id se valida (alfanumérico) antes de ir dentro de un onclick: sin id válido la fila no es tocable.
                    const idSeg = /^[A-Za-z0-9]{1,40}$/.test(String(n.id || '')) ? n.id : '';
                    const leida = _notifEsLeida(n);
                    const texto = _notifTextoLimpio(n.texto);
                    const ins = /^Ajuste aprobado/i.test(texto) ? '<span class="bi-badge bi-badge--ok">Aprobado</span>'
                              : /^Ajuste rechazado/i.test(texto) ? '<span class="bi-badge bi-badge--danger">Rechazado</span>' : '';
                    html += (idSeg ? '<button type="button" onclick="notifAbrir(\'' + jsArg(idSeg) + '\')"' : '<div')
                          + ' class="notif-item no-fila' + (leida ? '' : ' unread') + '">';
                    html += '<span class="notif-dot' + (leida ? ' read' : '') + '" aria-hidden="true"></span>';
                    html += '<span class="nt-icono">' + _notifIcono(n.tipo) + '</span>';
                    html += '<span class="notif-body"><span class="notif-text">' + escapeHtml(texto) + '</span><span class="notif-time ui-mono" title="' + escapeHtml(ts) + '">'
                          + escapeHtml(_notifRelativa(n.creadoEn)) + '</span></span>' + ins;
                    html += idSeg ? '</button>' : '</div>';
                });
                html += '</div>';
            }
            html += '</div>';
            return html;
        }

        // ── RENDER: AJUSTES ────────────────────────────────────────────────
        /**
         * v5.53 — «Enviar solicitud» del formulario de ajustes. Antes era una función anónima escrita dentro
         * del onclick; ahora es una función con nombre (una política sin 'unsafe-inline' no ejecuta eso).
         * Misma lógica: valida el producto, lee motivo y cantidad, envía y limpia el formulario.
         */
        function solicitarAjusteDesdeFormulario() {
            var s = document.getElementById('ajusteProductoSel'), m = document.getElementById('ajusteMotivoTxt'), c = document.getElementById('ajusteCantidadIn');
            if (!s || !m || !c) return;
            if (!s.value) { showNotification('⚠️ Selecciona un producto'); return; }
            var p = products.find(function(x) { return x.id === s.value; });
            solicitarAjuste(s.value, p ? p.name : s.value, m.value, (c.value.trim() === '' ? null : parseFloat(c.value)));
            m.value = ''; c.value = ''; s.value = '';
        }

        // v5.80 — Ajustes: filtro Pendientes | Resueltas y estado de la sección de áreas. Solo estado de vista (en memoria).
        var _ajustesFiltro = 'pendiente';
        function ajustesFiltro(v) { _ajustesFiltro = (v === 'resueltas') ? 'resueltas' : 'pendiente'; renderTab(); }
        window.ajustesFiltro = ajustesFiltro;
        // «toggle» no burbujea: se escucha en captura, sin manejador en línea (el despachador CSP solo admite eventos de usuario).
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('toggle', function(e) {
                if (e.target && e.target.getAttribute && e.target.getAttribute('data-cfg')) _cfgAbiertas[e.target.getAttribute('data-cfg')] = !!e.target.open;
            }, true);
        }

        // v5.81 — CONFIGURACIÓN: reúne Mi cuenta, Solicitudes de ajuste, Áreas, Equipo y permisos,
        // Papelera y Mantenimiento (antes «Panel Admin» + «Mi perfil» + «Ajustes»). Cada sección se muestra según el
        // PERMISO que exige su acción (ya no según «ser admin»). Solo estado de vista en memoria.
        var _cfgAbiertas = {};
        function cfgAbrirSeccion(id) { _cfgAbiertas[id] = true; }
        window.cfgAbrirSeccion = cfgAbrirSeccion;
        function _cfgSec(id, icono, titulo, cuerpo, abiertaPorDefecto, insignia) {
            const abierta = (_cfgAbiertas[id] === undefined) ? !!abiertaPorDefecto : !!_cfgAbiertas[id];
            return '<details id="cfg-' + id + '" class="sa-areas sa-cfg" data-cfg="' + id + '"' + (abierta ? ' open' : '') + '>'
                 + '<summary><i class="fa-solid ' + icono + '" aria-hidden="true"></i> <span class="sa-cfg__tit">' + titulo + '</span>'
                 + (insignia || '') + '</summary>' + cuerpo + '</details>';
        }

        function renderAjustesTab() {
            let html = '<div class="max-w-2xl mx-auto">';
            html += UI.cabecera('Configuración', 'Tu cuenta, solicitudes de ajuste y herramientas según tus permisos.');
            const pendAjustes = _ajustes.filter(function(a) { return a.estado === 'pendiente' && (isAdmin() || a.solicitanteUid === currentUserUid); }).length;

            // Pantalla de gestión de equipo (antes dentro del Panel Admin): ocupa toda la pestaña.
            if (_adminSubvista === 'permisos') return renderUsuariosPermisosTab();

            // ── Mi cuenta ──
            html += _cfgSec('cuenta', 'fa-user', 'Mi cuenta', (typeof renderMiCuentaHtml === 'function') ? renderMiCuentaHtml() : '', false);

            // ── Solicitudes de ajuste ──
            let sol = '';
            if (!isAdmin()) {
                sol += '<div class="adm-card aj-nuevo">';
                sol += '<h3><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Solicitar ajuste de producto</h3>';
                sol += '<label class="ui-etiqueta" for="ajusteProductoSel">Producto</label>';
                sol += '<select id="ajusteProductoSel" class="ui-campo" aria-label="Producto">';
                sol += '<option value="">— Selecciona un producto —</option>';
                products.forEach(function(p) { sol += '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + '</option>'; });
                sol += '</select>';
                sol += '<label class="ui-etiqueta" for="ajusteMotivoTxt">Motivo</label>';
                sol += '<textarea id="ajusteMotivoTxt" class="ui-campo sa-motivo" placeholder="Ej. conteo real vs sistema" aria-label="Motivo del ajuste" rows="3"></textarea>';
                sol += '<label class="ui-etiqueta" for="ajusteCantidadIn">Cantidad sugerida (opcional)</label>';
                sol += '<input type="number" id="ajusteCantidadIn" class="ui-campo" placeholder="0" aria-label="Cantidad sugerida" min="0" step="0.01" inputmode="decimal">';
                sol += '<button class="adm-btn primary" onclick="solicitarAjusteDesdeFormulario()">';
                sol += '<i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Enviar solicitud</button>';
                sol += '</div>';
            }

            const lista = isAdmin() ? _ajustes : _ajustes.filter(function(a) { return a.solicitanteUid === currentUserUid; });
            // Lo que no es aprobado ni rechazado (incluido un estado desconocido) cuenta como pendiente, igual que al pintar.
            const resuelto = function(a) { return a.estado === 'aprobado' || a.estado === 'rechazado'; };
            const nRes  = lista.filter(resuelto).length;
            const nPend = lista.length - nRes;
            const verRes = (_ajustesFiltro === 'resueltas');
            const visibles = lista.filter(function(a) { return verRes ? resuelto(a) : !resuelto(a); });

            sol += '<div>';
            const tab = function(id, texto, n, on) {
                return '<button type="button" role="tab" class="fvs-tab' + (on ? ' fvs-tab--on' : '') + '" aria-selected="' + (on ? 'true' : 'false') + '"'
                     + ' onclick="ajustesFiltro(\'' + jsArg(id) + '\')"><span>' + texto + '</span><span class="fvs-tab__n num">' + n + '</span></button>';
            };
            sol += '<div class="fvs-tabs" role="tablist" aria-label="Estado de las solicitudes">'
                  + tab('pendiente', 'Pendientes', nPend, !verRes) + tab('resueltas', 'Resueltas', nRes, verRes) + '</div>';

            if (visibles.length === 0) {
                sol += '<div class="ui-vacio"><i class="fa-solid fa-circle-check" aria-hidden="true"></i>'
                      + (verRes ? 'Sin solicitudes resueltas' : 'Sin ajustes pendientes') + '</div>';
            } else {
                visibles.forEach(function(a) {
                    const ts = a.creadoEn ? new Date(a.creadoEn).toLocaleString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
                    // FASE 7 (S2) — todo lo que viene del documento se escapa o
                    // se normaliza. Antes estado y cantidadSugerida se pintaban
                    // crudos (XSS almacenado que ejecutaba quien abría la
                    // pantalla: normalmente el admin) y el id iba sin escapar
                    // dentro de un onclick.
                    const estado = (['pendiente', 'aprobado', 'rechazado'].indexOf(a.estado) !== -1) ? a.estado : 'pendiente';
                    const sug    = (typeof a.cantidadSugerida === 'number' && isFinite(a.cantidadSugerida)) ? a.cantidadSugerida : null;
                    const idSeg  = /^[A-Za-z0-9]{1,40}$/.test(String(a.id || '')) ? a.id : '';
                    const cls = { pendiente: 'warn', aprobado: 'ok', rechazado: 'danger' }[estado];
                    const ico = { pendiente: 'fa-clock', aprobado: 'fa-circle-check', rechazado: 'fa-xmark' }[estado];
                    const etq = { pendiente: 'Pendiente', aprobado: 'Aprobado', rechazado: 'Rechazado' }[estado];
                    sol += '<div class="ajuste-card ' + estado + '">';
                    sol += '<div class="ajuste-meta"><b class="sa-prod">' + escapeHtml(a.productoNombre || a.productoId) + '</b>'
                          + '<span class="sa-sub"><span class="bi-badge bi-badge--' + cls + '"><i class="fa-solid ' + ico + '" aria-hidden="true"></i> ' + etq + '</span> ' + escapeHtml(ts) + '</span></div>';
                    sol += '<div class="ajuste-desc">' + escapeHtml(a.motivo || '') + (sug !== null ? ' (Sugerido: ' + escapeHtml(String(sug)) + ')' : '') + '</div>';
                    if (isAdmin() && estado === 'pendiente' && idSeg) {
                        sol += '<div class="ajuste-btns"><button type="button" class="ajuste-btn ok" onclick="resolverAjuste(\'' + jsArg(idSeg) + '\',\'aprobado\')"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Aprobar</button><button type="button" class="ajuste-btn nok" onclick="resolverAjuste(\'' + jsArg(idSeg) + '\',\'rechazado\')"><i class="fa-solid fa-xmark" aria-hidden="true"></i> Rechazar</button></div>';
                    }
                    sol += '</div>';
                });
            }
            sol += '</div>';

            html += _cfgSec('solicitudes', 'fa-list-check', isAdmin() ? 'Solicitudes de ajuste' : 'Mis solicitudes', sol, true,
                pendAjustes ? ' <span class="bi-badge bi-badge--warn sa-cont num" aria-label="' + pendAjustes + ' pendientes">' + pendAjustes + '</span>' : '');

            // ── Áreas de conteo (permiso warehouses.read, igual que antes) ──
            if (typeof renderAreasConteoAdmin === 'function') {
                const areasHtml = renderAreasConteoAdmin();
                if (areasHtml) {
                    const editando = (typeof _areaEditandoId !== 'undefined' && _areaEditandoId);
                    const defA = (typeof window !== 'undefined' && window.innerWidth >= 768);
                    html += _cfgSec('areas', 'fa-location-dot', 'Áreas de conteo', areasHtml, editando ? true : defA);
                    if (editando) _cfgAbiertas.areas = true;
                }
            }

            // ── Equipo y permisos ──
            if (hasPermission('permissions.read')) {
                const eq = '<p class="ui-nota">Personas con acceso, su rol, estado y permisos.</p>'
                         + '<button type="button" class="adm-btn" onclick="abrirUsuariosPermisos()"><i class="fa-solid fa-user-shield" aria-hidden="true"></i> Usuarios y permisos</button>';
                html += _cfgSec('equipo', 'fa-user-shield', 'Equipo y permisos', eq, false);
            }

            // ── Papelera (la pestaña solo la abre administración) ──
            if (isAdmin()) {
                const pap = '<p class="ui-nota">Elementos eliminados: restaurar o descargar.</p>'
                          + '<button type="button" class="adm-btn" onclick="switchTab(\'papelera\')"><i class="fa-solid fa-trash" aria-hidden="true"></i> Abrir papelera</button>';
                html += _cfgSec('papelera', 'fa-trash', 'Papelera', pap, false);
            }

            // ── Mantenimiento (plegado; se abre solo si el candado local está cerrado) ──
            const cand = (typeof estadoCandadoLocal === 'function') ? estadoCandadoLocal() : null;
            const puedeCand = !!cand && (hasPermission('settings.update') || cand.bloqueado);
            const puedeRoles = hasPermission('roles.update');
            const legacy = ['admin', 'user'];
            const hayLegacy = hasPermission('users.update') && (legacy.indexOf(String((_authzState && _authzState.legacyRole) || '')) !== -1 ||
                (Array.isArray(_permUsuarios) && _permUsuarios.some(function(u) { return legacy.indexOf(String(u.role || '')) !== -1; })));
            const diag = (typeof diagnosticoReanudarHtml === 'function' && isAdmin()) ? diagnosticoReanudarHtml() : '';
            if (puedeCand || puedeRoles || hayLegacy || diag) {
                let mant = '<p class="ui-nota">Cambian cómo funciona la app: úsalo con cuidado.</p>';
                if (puedeCand) {
                    mant += '<h4 class="adm-mant__sec"><i class="fa-solid fa-lock" aria-hidden="true"></i> Candado local de captura</h4>';
                    mant += '<p class="ui-nota ui-nota--chica">Candado propio de ESTE dispositivo. No es el estado del Inventario Físico ni afecta al histórico ni a otros aparatos.</p>';
                    mant += '<div class="adm-stat"><span>Estado en este dispositivo</span><b class="' + (cand.bloqueado ? 'ui-malo' : 'ui-ok') + '">' + escapeHtml(cand.estado || '—') + '</b></div>';
                    if (cand.bloqueado) {
                        mant += '<div class="adm-stat"><span>Bloqueado desde</span><b>' + (cand.cerradoTs ? escapeHtml(new Date(cand.cerradoTs).toLocaleString()) : '—') + '</b></div>';
                        mant += '<p class="ui-nota ui-nota--error"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Este dispositivo no puede guardar conteos mientras el candado esté cerrado.</p>';
                        mant += '<button type="button" class="adm-btn warn" onclick="desbloquearCandadoLocal()"><i class="fa-solid fa-unlock" aria-hidden="true"></i> Desbloquear captura en este dispositivo</button>';
                    }
                }
                if (puedeRoles || hayLegacy) {
                    mant += '<h4 class="adm-mant__sec">Roles</h4>';
                    if (puedeRoles) mant += '<button type="button" class="adm-btn" onclick="sincronizarRolesSistema()"><i class="fa-solid fa-code-branch" aria-hidden="true"></i> Actualizar roles de sistema</button>';
                    if (hayLegacy) mant += '<button type="button" class="adm-btn warn" onclick="migrarRolesExistentes()"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Migrar roles legacy a nuevo modelo</button>';
                }
                mant += diag;
                html += _cfgSec('mantenimiento', 'fa-sliders', 'Mantenimiento', mant, !!(cand && cand.bloqueado));
            }
            html += '</div>';
            return html;
        }

        // ── RENDER: PANEL ADMIN ────────────────────────────────────────────
        // ══════════════════════════════════════════════════════════════════════
        //  FASE 2A — PANTALLA "USUARIOS Y PERMISOS"
        //  ────────────────────────────────────────────────────────────────────
        //  Primera ruta de ESCRITURA que existe para usuarios/{uid}.role,
        //  .permissionOverrides, .status y .areasAsignadas. Hasta ahora el
        //  motor de permisos leía esos campos y las reglas los protegían, pero
        //  ninguna parte de la aplicación podía modificarlos: la única vía era
        //  editar el documento a mano en la consola de Firebase.
        //
        //  Semántica de cada casilla (el ciclo importa): marcar y desmarcar dos
        //  veces devuelve el permiso a lo que dicta el rol, nunca deja un
        //  override residual.
        //
        //    heredado  + desmarcar → override 'deny'   (revocado)
        //    revocado  + marcar    → se BORRA el override (vuelve a heredado)
        //    ninguno   + marcar    → override 'allow'  (asignado)
        //    asignado  + desmarcar → se BORRA el override (vuelve a ninguno)
        //
        //  Nada de lo que se ve aquí decide autorización: la pantalla lee el
        //  estado con permisosEfectivos(), que aplica la misma precedencia que
        //  hasPermission(). Una segunda implementación de la regla sería una
        //  segunda fuente de verdad.
        // ══════════════════════════════════════════════════════════════════════
        let _permUsuarios  = null;   // null = todavía no cargados
        let _permCargando  = false;
        let _permError     = null;
        let _permUidSel    = null;
        let _permEdicion   = null;   // { roleId, overrides:{}, areas:null|[], status }

        function abrirUsuariosPermisos() {
            if (!hasPermission('permissions.read')) {
                showNotification('⚠️ No tienes permiso para ver la administración de permisos');
                return;
            }
            _adminSubvista = 'permisos';
            _permUidSel  = null;
            _permEdicion = null;
            renderTab();
            _cargarUsuariosParaPermisos();
        }
        window.abrirUsuariosPermisos = abrirUsuariosPermisos;

        function cerrarUsuariosPermisos() {
            _adminSubvista = 'panel';
            _cfgAbiertas.equipo = true;
            _permUidSel  = null;
            _permEdicion = null;
            renderTab();
        }
        window.cerrarUsuariosPermisos = cerrarUsuariosPermisos;

        async function _cargarUsuariosParaPermisos(forzar) {
            if (_permCargando) return;
            if (_permUsuarios && !forzar) return;
            if (!_db) { _permError = 'Sin conexión a Firestore'; renderTab(); return; }
            _permCargando = true;
            _permError    = null;
            try {
                // v5.26 (hallazgo #14) — _rolesCache solo se mantiene VIVO
                // para el rol del propio admin (_suscribirRolActual: "SOLO
                // ese, nunca una suscripción a todos los roles"). Para los
                // otros roles del catálogo, permisosEfectivos() caía al
                // fallback ROLES_SISTEMA_DEFECTO (la constante del código) en
                // vez del documento real roles/{roleId} — la pantalla podía
                // mostrarle al admin unos permisos de Subjefe/Bartender que
                // ya no coinciden con lo que ese rol tiene de verdad en
                // Firestore (p. ej. tras "Actualizar roles de sistema" o una
                // edición directa). Catálogo de roles CERRADO (siempre son
                // estos tres) — resolverlos aquí es barato y deja la pantalla
                // honesta antes de pintar ningún usuario.
                const rolesAResolver = Object.keys(ROLES_SISTEMA_DEFECTO).filter(function(rid) {
                    return rid !== _rolEscuchadoActualId; // ese ya lo mantiene vivo el listener propio
                });
                if (forzar) rolesAResolver.forEach(function(rid) { delete _rolesCache[rid]; });
                await Promise.all(rolesAResolver.map(_resolverPermisosDeRol));

                const snap = await _db.collection('usuarios').get();
                const lista = [];
                snap.forEach(function(d) {
                    const data = d.data() || {};
                    lista.push(Object.assign({ uid: d.id }, data));
                });
                lista.sort(function(a, b) {
                    return String(a.email || a.uid).localeCompare(String(b.email || b.uid));
                });
                _permUsuarios = lista;
            } catch (e) {
                console.warn('[Permisos] No se pudo listar usuarios:', e);
                _permError = 'No se pudo leer la lista de usuarios. Revisa la conexión y tus permisos.';
            } finally {
                _permCargando = false;
                if (_adminSubvista === 'permisos') renderTab();
            }
        }
        window._cargarUsuariosParaPermisos = _cargarUsuariosParaPermisos;

        function _permUsuarioPorUid(uid) {
            if (!_permUsuarios) return null;
            for (let i = 0; i < _permUsuarios.length; i++) {
                if (_permUsuarios[i].uid === uid) return _permUsuarios[i];
            }
            return null;
        }

        // Documento "efectivo" = el guardado + los cambios todavía sin guardar.
        // Todo lo que la pantalla muestra se deriva de aquí, para que el
        // resumen de permisos efectivos refleje la edición en curso.
        function _permDocEditado() {
            const base = _permUsuarioPorUid(_permUidSel);
            if (!base) return null;
            if (!_permEdicion) return base;
            return Object.assign({}, base, {
                role:               _permEdicion.roleId,
                permissionOverrides: _permEdicion.overrides,
                status:             _permEdicion.status,
                areasAsignadas:     _permEdicion.areas === null ? undefined : _permEdicion.areas
            });
        }

        function permSeleccionarUsuario(uid) {
            const u = _permUsuarioPorUid(uid);
            if (!u) return;
            _permUidSel  = uid;
            _permEdicion = {
                roleId:    _roleCanonico(u.role),
                overrides: Object.assign({}, _sanitizarOverrides(u.permissionOverrides)),
                areas:     areasDeUsuario(u),            // null = todas
                status:    u.status || 'activo'
            };
            renderTab();
        }
        window.permSeleccionarUsuario = permSeleccionarUsuario;

        function permCambiarRol(roleId) {
            if (!_permEdicion) return;
            _permEdicion.roleId = roleId;
            renderTab();
        }
        window.permCambiarRol = permCambiarRol;

        function permToggleEstado() {
            if (!_permEdicion) return;
            _permEdicion.status = (_permEdicion.status === 'inactivo') ? 'activo' : 'inactivo';
            renderTab();
        }
        window.permToggleEstado = permToggleEstado;

        function permToggleArea(area) {
            if (!_permEdicion) return;
            if (_permEdicion.areas === null) {
                // Pasa de "todas" (campo ausente) a una lista explícita que
                // contiene todo MENOS la que se acaba de desmarcar.
                _permEdicion.areas = AREAS_CONTEO.filter(function(a) { return a !== area; });
            } else {
                const i = _permEdicion.areas.indexOf(area);
                if (i === -1) _permEdicion.areas.push(area);
                else          _permEdicion.areas.splice(i, 1);
                // Si vuelven a quedar TODAS marcadas, se restaura la ausencia
                // del campo: es más limpio que guardar la lista completa, y
                // significa exactamente lo mismo (D3).
                if (_permEdicion.areas.length === AREAS_CONTEO.length) _permEdicion.areas = null;
            }
            renderTab();
        }
        window.permToggleArea = permToggleArea;

        function permToggle(permiso) {
            if (!_permEdicion) return;
            if (!PERMISOS_CATALOGO_SET.has(permiso)) return;
            const doc    = _permDocEditado();
            const efec   = permisosEfectivos(doc);
            const estado = efec.estados[permiso];
            if (estado === 'comodin') return; // ADMIN: autoridad absoluta, no se toca
            if (estado === 'heredado')      _permEdicion.overrides[permiso] = 'deny';
            else if (estado === 'revocado') delete _permEdicion.overrides[permiso];
            else if (estado === 'ninguno')  _permEdicion.overrides[permiso] = 'allow';
            else if (estado === 'asignado') delete _permEdicion.overrides[permiso];
            renderTab();
        }
        window.permToggle = permToggle;

        // ── Protección de auto-bloqueo (principios 8 y 9 del propietario) ───
        // Dos garantías distintas:
        //   1. Un administrador no puede quitarse a sí mismo la autoridad.
        //   2. El sistema nunca puede quedarse sin ningún administrador.
        // La segunda se comprueba contra la lista real de usuarios, no contra
        // una suposición.
        function _permValidarNoAutobloqueo(uid, roleIdNuevo, statusNuevo) {
            const eraAdmin = _roleCanonico((_permUsuarioPorUid(uid) || {}).role) === 'ADMIN';
            const seraAdmin = roleIdNuevo === 'ADMIN' && statusNuevo !== 'inactivo';
            if (eraAdmin && !seraAdmin) {
                if (uid === currentUserUid) {
                    return 'No puedes quitarte a ti mismo la autoridad de administrador. ' +
                           'Pídele a otro administrador que lo haga.';
                }
                const otrosAdmins = (_permUsuarios || []).filter(function(u) {
                    return u.uid !== uid &&
                           _roleCanonico(u.role) === 'ADMIN' &&
                           (u.status || 'activo') !== 'inactivo';
                });
                if (otrosAdmins.length === 0) {
                    return 'Es el único administrador activo del sistema. ' +
                           'Nombra antes a otro administrador.';
                }
            }
            return null;
        }

        // ── Auditoría del cambio ────────────────────────────────────────────
        function registrarCambioPermisos(datos) {
            return _registrarEnSyncQueue({
                tipo:    'permisos',
                detalle: datos.usuarioAfectado + ': ' + datos.rolAnterior + ' → ' + datos.rolNuevo,
                estadoPermiso:       datos.estadoPermiso || 'APLICADO',
                usuarioAfectado:     datos.usuarioAfectado,
                emailAfectado:       datos.emailAfectado || null,
                rolAnterior:         datos.rolAnterior,
                rolNuevo:            datos.rolNuevo,
                permisosAnteriores:  datos.permisosAnteriores,
                permisosNuevos:      datos.permisosNuevos,
                overridesAnteriores: datos.overridesAnteriores,
                overridesNuevos:     datos.overridesNuevos,
                areasAnteriores:     datos.areasAnteriores,
                areasNuevas:         datos.areasNuevas,
                statusAnterior:      datos.statusAnterior,
                statusNuevo:         datos.statusNuevo,
                motivo:              datos.motivo || null
            });
        }
        window.registrarCambioPermisos = registrarCambioPermisos;

        async function permGuardar() {
            if (!_permEdicion || !_permUidSel) return;
            if (!hasPermission('permissions.update')) {
                showNotification('⚠️ No tienes permiso para modificar permisos');
                return;
            }
            if (!_db)              { showNotification('📴 Sin conexión a Firestore'); return; }
            if (!navigator.onLine) { showNotification('📴 Sin conexión — intenta de nuevo con internet'); return; }

            const original = _permUsuarioPorUid(_permUidSel);
            if (!original) return;

            const bloqueo = _permValidarNoAutobloqueo(_permUidSel, _permEdicion.roleId, _permEdicion.status);
            if (bloqueo) { showNotification('🛑 ' + bloqueo); return; }

            const efecAntes = permisosEfectivos(original);
            const efecAhora = permisosEfectivos(_permDocEditado());

            // ── Resumen del cambio, para que el administrador confirme sobre
            //    hechos y no sobre una sensación ────────────────────────────
            const lineas = [];
            if (efecAntes.roleId !== efecAhora.roleId) {
                lineas.push('• Rol: ' + efecAntes.roleId + ' → ' + efecAhora.roleId);
            }
            if ((original.status || 'activo') !== _permEdicion.status) {
                lineas.push('• Estado de la cuenta: ' + (original.status || 'activo') + ' → ' + _permEdicion.status);
            }
            const areasAntes = areasDeUsuario(original);
            const areasDesp  = _permEdicion.areas;
            const txtAreas = function(a) {
                return a === null ? 'todas las áreas'
                                  : (a.length ? a.map(function(x) { return areasAuditoria[x] || x; }).join(', ')
                                              : 'ninguna área');
            };
            if (JSON.stringify(areasAntes) !== JSON.stringify(areasDesp)) {
                lineas.push('• Áreas: ' + txtAreas(areasAntes) + ' → ' + txtAreas(areasDesp));
            }
            let sensibles = 0;
            PERMISOS_CATALOGO.forEach(function(p) {
                const a = efecAntes.estados[p], b = efecAhora.estados[p];
                if (a === b) return;
                const teniaA = (a === 'comodin' || a === 'asignado' || a === 'heredado');
                const teniaB = (b === 'comodin' || b === 'asignado' || b === 'heredado');
                if (teniaA === teniaB) return; // cambió el origen, no la capacidad real
                const meta = permisoMeta(p);
                if (meta.sensible) sensibles++;
                lineas.push('• ' + (teniaB ? 'CONCEDE' : 'RETIRA') + ': ' + meta.nombre +
                            (meta.sensible ? '  ⚠️ sensible' : ''));
            });

            if (lineas.length === 0) { showNotification('Sin cambios que guardar'); return; }

            const quien = original.email || original.displayName || _permUidSel.slice(0, 8);
            showConfirm(
                '🔐 Confirmar cambios de permisos\n\n' +
                'Usuario: ' + quien + '\n\n' +
                lineas.join('\n') + '\n\n' +
                (sensibles > 0
                    ? '⚠️ ' + sensibles + ' de estos permisos son sensibles.\n\n'
                    : '') +
                'El cambio quedará registrado en el historial permanente y se aplicará ' +
                'al dispositivo del usuario en cuanto tenga conexión.\n\n¿Continuar?',
                async function() {
                    try {
                        const payload = {
                            role:                _permEdicion.roleId,
                            permissionOverrides: _permEdicion.overrides,
                            status:              _permEdicion.status,
                            actualizadoEn:       Date.now(),
                            actualizadoPor:      currentUserUid
                        };
                        // D3: "todas las áreas" se representa por AUSENCIA del
                        // campo, así que se elimina en vez de escribir la lista
                        // completa. Son estados equivalentes y este es el
                        // canónico.
                        if (_permEdicion.areas === null) {
                            payload.areasAsignadas = firebase.firestore.FieldValue.delete();
                        } else {
                            payload.areasAsignadas = _permEdicion.areas.slice();
                        }

                        await _db.collection('usuarios').doc(_permUidSel).update(payload);

                        registrarCambioPermisos({
                            usuarioAfectado:     _permUidSel,
                            emailAfectado:       original.email || null,
                            rolAnterior:         efecAntes.roleId,
                            rolNuevo:            efecAhora.roleId,
                            permisosAnteriores:  efecAntes.concedidos,
                            permisosNuevos:      efecAhora.concedidos,
                            overridesAnteriores: efecAntes.overrides,
                            overridesNuevos:     efecAhora.overrides,
                            areasAnteriores:     areasAntes,
                            areasNuevas:         areasDesp,
                            statusAnterior:      original.status || 'activo',
                            statusNuevo:         _permEdicion.status,
                            estadoPermiso:       'APLICADO'
                        });

                        showNotification('✅ Permisos actualizados para ' + quien);
                        await _cargarUsuariosParaPermisos(true);
                        permSeleccionarUsuario(_permUidSel);
                    } catch (err) {
                        console.error('[Permisos] Error guardando:', err);
                        registrarCambioPermisos({
                            usuarioAfectado: _permUidSel,
                            emailAfectado:   original.email || null,
                            rolAnterior:     efecAntes.roleId,
                            rolNuevo:        _permEdicion.roleId,
                            permisosAnteriores: efecAntes.concedidos,
                            permisosNuevos:     efecAhora.concedidos,
                            estadoPermiso:   'RECHAZADO',
                            motivo:          String(err && err.code || err)
                        });
                        var _msgPerm = '❌ No se pudieron guardar los permisos — ' +
                                         (err && err.code === 'permission-denied'
                                            ? 'el servidor rechazó el cambio'
                                            : 'revisa la conexión');
                        if (typeof avisarErrorRecuperable === 'function') avisarErrorRecuperable(_msgPerm, 'permisos', function() { return permGuardar(); }, err); else showNotification(_msgPerm);
                    }
                }
            );
        }
        window.permGuardar = permGuardar;

        // ══════════════════════════════════════════════════════════════════════
        //  sincronizarRolesSistema() — acción administrativa EXPLÍCITA.
        //  _asegurarRolesSistemaEnFirestore() solo crea los roles que faltan;
        //  nunca actualiza uno existente, y con razón: sobrescribir en
        //  silencio la configuración de producción sería una modificación de
        //  datos sin autorización. Pero eso significa que un despliegue que ya
        //  tenga roles/BARTENDER sembrado con los valores antiguos no vería
        //  nunca los valores por defecto nuevos. Este botón cierra esa brecha
        //  mostrando primero, exactamente, qué cambiaría.
        // ══════════════════════════════════════════════════════════════════════
        async function sincronizarRolesSistema() {
            if (!hasPermission('roles.update')) {
                showNotification('⚠️ No tienes permiso para modificar roles');
                return;
            }
            if (!_db || !navigator.onLine) { showNotification('📴 Sin conexión'); return; }
            try {
                const cambios = [];
                for (const roleId of Object.keys(ROLES_SISTEMA_DEFECTO)) {
                    const snap = await _db.collection('roles').doc(roleId).get();
                    const actual = (snap.exists && Array.isArray(snap.data().permissions))
                                   ? snap.data().permissions : null;
                    const nuevo  = ROLES_SISTEMA_DEFECTO[roleId].permissions;
                    if (!actual) { cambios.push({ roleId: roleId, de: '(no existe)', a: nuevo, nuevo: nuevo }); continue; }
                    if (actual.slice().sort().join(',') !== nuevo.slice().sort().join(',')) {
                        cambios.push({ roleId: roleId, de: actual, a: nuevo, nuevo: nuevo });
                    }
                }
                if (cambios.length === 0) { showNotification('✅ Los roles ya coinciden con los valores por defecto'); return; }

                const detalle = cambios.map(function(c) {
                    const de = Array.isArray(c.de) ? (c.de.length + ' permiso(s)') : c.de;
                    return '• ' + c.roleId + ': ' + de + ' → ' + c.a.length + ' permiso(s)';
                }).join('\n');

                showConfirm(
                    '🔁 Actualizar roles de sistema\n\n' +
                    'Se reemplazarán los permisos heredados de estos roles por los valores ' +
                    'por defecto de esta versión:\n\n' + detalle + '\n\n' +
                    'Los permisos individuales de cada usuario (allow/deny) NO se tocan.\n\n¿Continuar?',
                    async function() {
                        try {
                            const batch = _db.batch();
                            cambios.forEach(function(c) {
                                batch.set(_db.collection('roles').doc(c.roleId), {
                                    roleId:        c.roleId,
                                    nombre:        ROLES_SISTEMA_DEFECTO[c.roleId].nombre,
                                    permissions:   c.nuevo,
                                    esSistema:     true,
                                    actualizadoEn: Date.now()
                                }, { merge: true });
                            });
                            await batch.commit();
                            _rolesCache = {};
                            cambios.forEach(function(c) {
                                registrarCambioPermisos({
                                    usuarioAfectado:    'rol:' + c.roleId,
                                    rolAnterior:        c.roleId,
                                    rolNuevo:           c.roleId,
                                    permisosAnteriores: Array.isArray(c.de) ? c.de : [],
                                    permisosNuevos:     c.nuevo,
                                    estadoPermiso:      'APLICADO',
                                    motivo:             'Sincronización de roles de sistema'
                                });
                            });
                            showNotification('✅ Roles de sistema actualizados');
                            renderTab();
                        } catch (e) {
                            console.error('[Permisos] Error sincronizando roles:', e);
                            showNotification('❌ No se pudieron actualizar los roles');
                        }
                    }
                );
            } catch (e) {
                console.warn('[Permisos] Error leyendo roles:', e);
                showNotification('❌ No se pudieron leer los roles');
            }
        }
        window.sincronizarRolesSistema = sincronizarRolesSistema;

        // ── Render de la pantalla ──────────────────────────────────────────
        function _permBadgeEstado(estado) {
            const mapa = {
                comodin:  ['Todos', 'comodin'],
                heredado: ['Del rol', 'heredado'],
                asignado: ['Asignado', 'asignado'],
                revocado: ['Revocado', 'revocado'],
                ninguno:  ['—', 'ninguno']
            };
            const m = mapa[estado] || mapa.ninguno;
            return '<span class="pr-estado pr-estado--' + m[1] + '">' + m[0] + '</span>';
        }

        // ══════════════════════════════════════════════════════════════════
        //  v5.28 — GESTIÓN DE EQUIPO (rediseño de "Usuarios y permisos")
        //  Decisión de Eduardo (15-oct-2026): mismo estilo que Pedido
        //  sugerido — cabecera, buscador y una tarjeta por persona con rol,
        //  estado y acceso a sus permisos. La LÓGICA de permisos no cambia:
        //  tocar una tarjeta llama a permSeleccionarUsuario() de siempre y el
        //  editor de abajo (rol, estado, áreas, permisos, Guardar) es el mismo.
        // ══════════════════════════════════════════════════════════════════
        function _equipoIniciales(u) {
            var base = String((u && (u.displayName || u.email || u.uid)) || '?').trim();
            var partes = base.split(/[\s@._-]+/).filter(Boolean);
            return ((partes[0] || '?').charAt(0) + ((partes[1] || '').charAt(0) || '')).toUpperCase();
        }

        function _equipoRolPill(u) {
            var rid = _roleCanonico(u.role);
            var nom = (ROLES_SISTEMA_DEFECTO[rid] && ROLES_SISTEMA_DEFECTO[rid].nombre) || rid;
            return '<span class="eq-rol eq-rol--' + escapeHtml(String(rid).toLowerCase()) + '">' + escapeHtml(nom) + '</span>';
        }

        function _equipoTarjeta(u) {
            var inactivo = u.status === 'inactivo';
            var nOv = Object.keys(_sanitizarOverrides(u.permissionOverrides) || {}).length;
            return '<button type="button" class="eq-card' + (inactivo ? ' eq-card--inactiva' : '') + '" data-sbx-item'
                 + ' onclick="permSeleccionarUsuario(this.getAttribute(\'data-uid\'))" data-uid="' + escapeHtml(u.uid) + '"'
                 + ' aria-label="Ver permisos de ' + escapeHtml(u.email || u.displayName || u.uid) + '">'
                 + '<span class="eq-avatar" aria-hidden="true">' + escapeHtml(_equipoIniciales(u)) + '</span>'
                 + '<span class="eq-card__info"><span class="eq-card__nom">' + escapeHtml(u.displayName || u.email || u.uid) + '</span>'
                 + (u.displayName && u.email ? '<span class="eq-card__mail">' + escapeHtml(u.email) + '</span>' : '')
                 + '<span class="eq-card__pills">' + _equipoRolPill(u)
                 + '<span class="eq-estado eq-estado--' + (inactivo ? 'inactiva' : 'activa') + '">' + (inactivo ? 'Inactiva' : 'Activa') + '</span>'
                 + (nOv ? '<span class="eq-ajustes">' + nOv + ' ajuste' + (nOv === 1 ? '' : 's') + '</span>' : '')
                 + '</span></span>'
                 + '<i class="fa-solid fa-chevron-right eq-card__flecha" aria-hidden="true"></i></button>';
        }

        function _renderEquipoResultados() {
            var lista = (_permUsuarios || []).slice().sort(function(a, b) {
                var ia = a.status === 'inactivo', ib = b.status === 'inactivo';
                if (ia !== ib) return ia ? 1 : -1;
                return String(a.email || a.uid).localeCompare(String(b.email || b.uid), 'es');
            });
            var q = (typeof _equipoBusqueda !== 'undefined') ? _equipoBusqueda : '';
            var items = (q && typeof _motorEquipo !== 'undefined') ? _motorEquipo.buscar(lista, q).items : lista;
            var activas = lista.filter(function(u) { return u.status !== 'inactivo'; }).length;
            var h = '<div class="ps-micro"><span>' + lista.length + ' persona' + (lista.length === 1 ? '' : 's') + ' • ' + activas + ' activa' + (activas === 1 ? '' : 's') + '</span>'
                  + '<button type="button" class="ps-micro__sel" onclick="_cargarUsuariosParaPermisos(true)"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Recargar</button></div>';
            if (!items.length) {
                h += '<div class="ps-vacio"><i class="fa-solid fa-users" aria-hidden="true"></i><div class="ps-vacio__t">'
                   + (q ? 'Sin coincidencias' : 'Sin usuarios') + '</div></div>';
            } else {
                h += '<div class="eq-lista">' + items.map(_equipoTarjeta).join('') + '</div>';
            }
            return { html: h, coincidencias: items.length, total: lista.length };
        }

        function permVolverALista() {
            _permUidSel = null;
            _permEdicion = null;
            renderTab();
        }
        window.permVolverALista = permVolverALista;

        function renderUsuariosPermisosTab() {
            if (!hasPermission('permissions.read')) {
                return '<p class="ui-nota">Acceso restringido</p>';
            }
            let html = '<div class="max-w-2xl mx-auto eq-pantalla">';
            var enDetalle = !!(_permUidSel && _permEdicion);
            html += (typeof moduloCabecera === 'function')
                ? moduloCabecera('Gestión de equipo', enDetalle ? 'permVolverALista()' : 'cerrarUsuariosPermisos()', 'ok',
                    enDetalle ? 'Rol y permisos de esta persona.' : 'Personas con acceso, su rol y sus permisos.')
                : '<button type="button" class="adm-btn" onclick="cerrarUsuariosPermisos()">Volver al panel</button>';

            if (_permCargando && !_permUsuarios) {
                html += '<p class="ui-nota"><i class="fa-solid fa-hourglass" aria-hidden="true"></i> Cargando usuarios…</p></div>';
                return html;
            }
            if (_permError) {
                html += '<p class="ui-nota ui-nota--error"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ' + escapeHtml(_permError) + '</p>';
                html += '<button class="adm-btn" onclick="_cargarUsuariosParaPermisos(true)">Reintentar</button>';
                html += '</div>';
                return html;
            }

            // ── Lista de personas ───────────────────────────────────────────
            if (!enDetalle) {
                html += BusquedaUI.barra('equipo', { placeholder: 'Buscar por nombre, correo o rol', etiqueta: 'Buscar en el equipo' });
                html += BusquedaUI.region('equipo', _renderEquipoResultados().html);
                html += '</div>';
                return html;
            }

            const doc  = _permDocEditado();
            const efec = permisosEfectivos(doc);
            const base = _permUsuarioPorUid(_permUidSel);

            // ── Rol, estado y áreas ─────────────────────────────────────────
            // v5.28 — resumen de la persona arriba del editor (mismo editor de siempre).
            html += '<div class="eq-resumen"><span class="eq-avatar eq-avatar--g" aria-hidden="true">' + escapeHtml(_equipoIniciales(base)) + '</span>'
                  + '<span class="eq-card__info"><span class="eq-card__nom">' + escapeHtml(base.displayName || base.email || base.uid) + '</span>'
                  + (base.displayName && base.email ? '<span class="eq-card__mail">' + escapeHtml(base.email) + '</span>' : '')
                  + '<span class="eq-card__pills">' + _equipoRolPill(base) + '</span></span></div>';
            html += '<div class="adm-card">';
            html += '<h3><i class="fa-solid fa-user" aria-hidden="true"></i> Rol y cuenta</h3>';
            html += '<label class="ui-etiqueta" for="permRolSel">Rol base</label>';
            html += '<select id="permRolSel" class="ui-campo" onchange="permCambiarRol(this.value)">';
            Object.keys(ROLES_SISTEMA_DEFECTO).forEach(function(rid) {
                html += '<option value="' + rid + '"' + (rid === _permEdicion.roleId ? ' selected' : '') + '>'
                      + escapeHtml(ROLES_SISTEMA_DEFECTO[rid].nombre) + ' (' + rid + ')</option>';
            });
            html += '</select>';

            html += '<div class="adm-stat"><span>Estado de la cuenta</span>'
                  + '<b class="' + (_permEdicion.status === 'inactivo' ? 'ui-malo' : 'ui-ok') + '">'
                  + (_permEdicion.status === 'inactivo' ? 'Inactiva' : 'Activa') + '</b></div>';
            html += '<button type="button" class="adm-btn ' + (_permEdicion.status === 'inactivo' ? 'success' : 'warn') + '" '
                  + 'onclick="permToggleEstado()">'
                  + (_permEdicion.status === 'inactivo' ? 'Reactivar cuenta' : 'Desactivar cuenta') + '</button>';

            html += '<h3 class="ui-fila--sep"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> Áreas autorizadas</h3>';
            html += '<p class="ui-nota ui-nota--chica">'
                  + (_permEdicion.areas === null
                      ? 'Sin restricción: puede contar en todas las áreas.'
                      : 'Restringido a las áreas marcadas.') + '</p>';
            AREAS_CONTEO.forEach(function(a) {
                const marcada = (_permEdicion.areas === null) || (_permEdicion.areas.indexOf(a) !== -1);
                html += '<label class="pr-area">'
                      + '<input type="checkbox" ' + (marcada ? 'checked' : '') + ' '
                      + 'onchange="permToggleArea(\'' + jsArg(a) + '\')"> '
                      + escapeHtml(areasAuditoria[a] || a) + '</label>';
            });
            html += '</div>';

            // ── Permisos efectivos, agrupados ───────────────────────────────
            html += '<div class="adm-card">';
            html += '<h3><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Permisos</h3>';
            if (efec.comodin) {
                html += '<p class="ui-nota ui-ok">'
                      + 'Este usuario es administrador: tiene autoridad absoluta sobre todos los permisos '
                      + 'y ninguna casilla individual puede degradarlo. Para limitarlo, cámbiale el rol.</p>';
            }
            html += '<div class="adm-stat"><span>Permisos concedidos</span><b>'
                  + (efec.comodin ? 'Todos' : efec.concedidos.length) + '</b></div>';

            const porGrupo = {};
            PERMISOS_CATALOGO.forEach(function(p) {
                const g = permisoMeta(p).grupo;
                (porGrupo[g] = porGrupo[g] || []).push(p);
            });
            const grupos = PERMISOS_GRUPOS_ORDEN.filter(function(g) { return porGrupo[g]; })
                .concat(Object.keys(porGrupo).filter(function(g) { return PERMISOS_GRUPOS_ORDEN.indexOf(g) === -1; }));

            grupos.forEach(function(g) {
                html += '<h4 class="pr-grupo">' + escapeHtml(g) + '</h4>';
                porGrupo[g].forEach(function(p) {
                    const meta   = permisoMeta(p);
                    const estado = efec.estados[p];
                    const tiene  = (estado === 'comodin' || estado === 'asignado' || estado === 'heredado');
                    // Motivos por los que la casilla no se puede tocar. Se
                    // muestran explícitamente: una casilla inerte sin
                    // explicación es peor que no tenerla.
                    let bloqueo = null;
                    if (estado === 'comodin')                          bloqueo = 'Administrador: autoridad absoluta';
                    else if (!meta.efectivo)                           bloqueo = 'Sin efecto todavía en esta versión';
                    else if (!meta.delegable && efec.roleId !== 'ADMIN') bloqueo = 'No delegable fuera de administración';

                    html += '<label class="pr-fila' + (bloqueo ? ' pr-fila--bloqueada' : '') + '">';
                    html += '<input type="checkbox" ' + (tiene ? 'checked' : '')
                          + (bloqueo ? ' disabled' : '')
                          + ' onchange="permToggle(\'' + jsArg(p) + '\')">';
                    html += '<span class="pr-fila__cuerpo">';
                    html += '<span class="pr-fila__nombre">' + escapeHtml(meta.nombre) + '</span> '
                          + _permBadgeEstado(estado);
                    if (meta.sensible) html += ' <span class="pr-estado ui-aviso-estado"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> sensible</span>';
                    html += '<span class="pr-fila__desc">' + escapeHtml(meta.descripcion) + '</span>';
                    if (bloqueo) {
                        html += '<span class="pr-fila__aviso"><i class="fa-solid fa-lock" aria-hidden="true"></i> ' + escapeHtml(bloqueo) + '</span>';
                    }
                    html += '<code class="pr-fila__cod">' + escapeHtml(p) + '</code>';
                    html += '</span></label>';
                });
            });
            html += '</div>';

            html += '<div class="adm-card">';
            html += '<button type="button" class="adm-btn success" onclick="permGuardar()">'
                  + '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Guardar cambios</button>';
            html += '<button type="button" class="adm-btn" onclick="permSeleccionarUsuario(\'' + jsArg(_permUidSel) + '\')">'
                  + '<i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Descartar cambios</button>';
            html += '</div>';

            html += '</div>';
            return html;
        }
        window.renderUsuariosPermisosTab = renderUsuariosPermisosTab;

        let _equipoBusqueda = '';   // v5.28 — buscador de Gestión de equipo

        // Subvista activa dentro de la pestaña Admin: 'panel' | 'permisos'
        let _adminSubvista = 'panel';

        // v5.81 — el «Panel Admin» se retiró: sus funciones viven en Configuración (renderAjustesTab). Se conserva el
        // nombre por compatibilidad con llamadas antiguas.
        function renderAdminTab() { return renderAjustesTab(); }

        // ── RENDER: HISTORIA — agregar reportes publicados ─────────────────
        // (se inyecta en renderHistoriaTab vía función wrapper)


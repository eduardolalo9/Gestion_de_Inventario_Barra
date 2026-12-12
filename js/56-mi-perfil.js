        // ══════════════════════════════════════════════════════════════════════
        //  v5.81 — MI CUENTA · sección de Configuración (antes overlay «Mi perfil»)
        //  ────────────────────────────────────────────────────────────────────
        //  Decisiones de Eduardo (26-oct-2026):
        //    · Es un overlay/modal. NO es una pestaña: no pasa por switchTab(),
        //      no toca activeTab, TABS_VALIDAS ni TABS_COMPARTIBLES, y renderTab()
        //      no tiene un case 'perfil'. Por eso no se guarda ni se sincroniza.
        //    · Nombre visible = usuarios/{uid}.displayName, campo deshabilitado.
        //    · Si se recarga con el overlay abierto, la app abre en Inicio: el
        //      estado del overlay vive solo en el DOM (nada en localStorage,
        //      IndexedDB ni Firestore).
        //    · Acceso: icono de persona en la cabecera y "Mi perfil" en Más.
        //    · Áreas de conteo: aquí solo se MUESTRAN. Crear/editar sigue en
        //      Ajustes hasta demostrar la consistencia entre dispositivos.
        //    · Unidades de medida (nivel 1): informativo — las que el catálogo
        //      ya usa, con cuántos productos. No hay catálogo editable.
        //
        //  Este módulo SOLO LEE: _lastUserData, currentUserRole, areasConteoDef,
        //  products y auditCurrentUser. No escribe en ninguno, no llama a
        //  saveToLocalStorage() ni a syncToCloud().
        // ══════════════════════════════════════════════════════════════════════

        // v5.81: ya no hay overlay. «Mi cuenta» es la primera sección de Configuración (pestaña 'ajustes').
        //  · abrirMiPerfil() abre Configuración con «Mi cuenta» desplegada (el icono de la cabecera y el menú siguen igual).
        //  · Solo LEE _lastUserData, currentUserRole y auditCurrentUser; no escribe nada.
        //  · Se retiran las listas de áreas y unidades (duplicaban Ajustes/Productos).
        function _pfT(v) { return escapeHtml(String(v == null ? '' : v)); }

        function _perfilEnLogin() {
            var l = document.getElementById('loginScreen');
            return !!l && !l.classList.contains('auth-hidden');
        }

        /** Reúne lo que se muestra. Cada lectura tolera que el dato aún no exista. */
        function _perfilDatos() {
            var u = (typeof _lastUserData !== 'undefined' && _lastUserData) ? _lastUserData : null;
            var authUser = null;
            try { authUser = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null; } catch (_) { authUser = null; }

            var email  = (u && u.email) || (authUser && authUser.email) || '';
            var nombre = (u && u.displayName) || email || '';
            var rolRaw = (u && u.role) || (typeof currentUserRole !== 'undefined' ? currentUserRole : null) || '';
            var rolId  = (rolRaw && typeof _roleCanonico === 'function') ? _roleCanonico(rolRaw) : '';
            var rolNom = (rolId && typeof ROLES_SISTEMA_DEFECTO !== 'undefined' && ROLES_SISTEMA_DEFECTO[rolId] && ROLES_SISTEMA_DEFECTO[rolId].nombre) || rolId || '';

            return {
                cargado:  !!(u || authUser),
                nombre:   nombre,
                email:    email,
                rolId:    rolId,
                rolNom:   rolNom,
                inactivo: !!(u && u.status === 'inactivo'),
                alias:    (typeof auditCurrentUser !== 'undefined' && auditCurrentUser && auditCurrentUser.userName) || ''
            };
        }

        function _perfilIniciales(texto) {
            var partes = String(texto || '?').trim().split(/[\s@._-]+/).filter(Boolean);
            return ((partes[0] || '?').charAt(0) + ((partes[1] || '').charAt(0) || '')).toUpperCase();
        }

        /** Sección «Mi cuenta» (HTML interno de un <details> de Configuración). */
        function renderMiCuentaHtml() {
            var d = _perfilDatos();
            var h = '';
            h += '<div class="pf-id">'
               + '<span class="eq-avatar eq-avatar--g" aria-hidden="true">' + _pfT(_perfilIniciales(d.nombre || d.email)) + '</span>'
               + '<div class="pf-id__txt"><div class="pf-id__nom">' + _pfT(d.nombre || 'Sin nombre') + '</div>'
               + (d.email && d.email !== d.nombre ? '<div class="pf-id__mail">' + _pfT(d.email) + '</div>' : '')
               + '</div></div>';
            if (!d.cargado) {
                h += '<p class="ui-nota">Aún no se cargan los datos de tu cuenta. Revisa tu conexión.</p>';
            }
            h += '<div class="adm-stat"><span>Rol</span><b>'
               + (d.rolNom ? '<span class="eq-rol eq-rol--' + _pfT(String(d.rolId).toLowerCase()) + '">' + _pfT(d.rolNom) + '</span>' : '—') + '</b></div>'
               + '<div class="adm-stat"><span>Estado</span><b>'
               + (d.cargado ? '<span class="eq-estado eq-estado--' + (d.inactivo ? 'inactiva' : 'activa') + '">' + (d.inactivo ? 'Inactiva' : 'Activa') + '</span>' : '—') + '</b></div>';
            if (d.alias) {
                h += '<div class="adm-stat"><span>Nombre en el conteo</span><b>' + _pfT(d.alias) + '</b></div>'
                   + '<p class="ui-nota ui-nota--chica">Es el nombre con el que se firman tus conteos en este dispositivo.</p>';
            }
            // Detalle técnico de permisos (antes en Administración → Roles y Permisos)
            if (typeof _authzState !== 'undefined' && _authzState) {
                var pm = _authzState.permissions ? (_authzState.permissions.has('*') ? 'Todos (*)' : _authzState.permissions.size) : 0;
                h += '<div class="adm-stat"><span>Permisos activos</span><b>' + _pfT(pm) + '</b></div>';
            }
            h += '<button type="button" class="adm-btn" onclick="signOutUser()"><i class="fa-solid fa-lock" aria-hidden="true"></i> Cerrar sesión</button>';
            return h;
        }

        /** Abre Configuración con «Mi cuenta» desplegada. */
        function abrirMiPerfil() {
            if (_perfilEnLogin()) return;
            if (typeof cfgAbrirSeccion === 'function') cfgAbrirSeccion('cuenta');
            if (typeof switchTab === 'function') switchTab('ajustes');
        }

        window.abrirMiPerfil       = abrirMiPerfil;
        window.renderMiCuentaHtml  = renderMiCuentaHtml;

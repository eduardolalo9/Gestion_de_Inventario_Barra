        // ══════════════════════════════════════════════════════════════════════
        //  v5.83 — FOCO EN MODALES (un solo mecanismo para todos los [role="dialog"])
        //  ────────────────────────────────────────────────────────────────────
        //  Al abrirse un diálogo: guarda quién tenía el foco, lo atrapa (Tab no escapa al fondo) y lo
        //  devuelve al cerrar. NO toca las funciones de abrir/cerrar de cada modal: observa su visibilidad
        //  (clase «hidden» / estilo display). Si un modal ya trae su propio atrapa-foco (_trapHandler),
        //  se respeta y no se duplica.
        // ══════════════════════════════════════════════════════════════════════
        (function() {
            if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
            var SEL = '[role="dialog"]';
            var FOCO = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
            var abiertos = new WeakMap();   // dialogo -> { abridor, tecla }

            function visible(d) { return !d.classList.contains('hidden') && d.style.display !== 'none' && document.body.contains(d); }
            function enfocables(d) { return [].slice.call(d.querySelectorAll(FOCO)).filter(function(e) { return e.offsetParent !== null || e === document.activeElement; }); }

            function abrir(d) {
                if (abiertos.has(d)) return;
                var est = { abridor: document.activeElement, tecla: null };
                est.tecla = function(e) {
                    if (e.key !== 'Tab' || e.defaultPrevented) return;
                    var f = enfocables(d); if (!f.length) return;
                    var a = document.activeElement, p = f[0], u = f[f.length - 1];
                    if (!d.contains(a)) { e.preventDefault(); p.focus(); }
                    else if (e.shiftKey && a === p) { e.preventDefault(); u.focus(); }
                    else if (!e.shiftKey && a === u) { e.preventDefault(); p.focus(); }
                };
                abiertos.set(d, est);
                setTimeout(function() {
                    if (!abiertos.has(d) || d._trapHandler) return;   // ya trae el suyo
                    d.addEventListener('keydown', est.tecla);
                    if (!d.contains(document.activeElement)) { var f = enfocables(d); if (f.length) { try { f[0].focus({ preventScroll: true }); } catch (_) {} } }
                }, 60);
            }
            function cerrar(d) {
                var est = abiertos.get(d); if (!est) return;
                abiertos.delete(d);
                d.removeEventListener('keydown', est.tecla);
                var a = est.abridor;
                if (a && a !== document.body && a.focus && document.body.contains(a) && a.offsetParent !== null) { try { a.focus({ preventScroll: true }); } catch (_) {} }
            }
            function revisar(d) { if (visible(d)) abrir(d); else cerrar(d); }

            var obs = new MutationObserver(function(muts) {
                muts.forEach(function(m) {
                    if (m.type === 'attributes' && m.target.matches && m.target.matches(SEL)) { revisar(m.target); return; }
                    [].forEach.call(m.addedNodes || [], function(n) { if (n.nodeType === 1) { if (n.matches(SEL)) revisar(n); [].forEach.call(n.querySelectorAll(SEL), revisar); } });
                    [].forEach.call(m.removedNodes || [], function(n) { if (n.nodeType === 1) { if (n.matches(SEL)) cerrar(n); [].forEach.call(n.querySelectorAll(SEL), cerrar); } });
                });
            });
            function iniciar() { obs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] }); }
            if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
        })();

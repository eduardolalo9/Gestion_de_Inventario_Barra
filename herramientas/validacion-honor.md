# Validación en el teléfono HONOR

Las pruebas de PC (Chromium a 360 y 412 px, teclado simulado, sin red) ya pasan. **Ninguna sustituye al teléfono real**: el teclado de Android, la instalación de la PWA, el modo avión y el rendimiento solo se comprueban en el HONOR.

**Cómo usar esta lista**
- Marca cada casilla. Si algo falla, anota el número de la prueba y lo que viste, y si puedes toma una captura.
- **Usa un inventario de prueba:** crea uno nuevo y anúlalo al final con ⋮ → Anular. No cuentes sobre el inventario real del bar.
- **Duración:** unos 40 minutos.

## 0 · Antes de empezar
- [ ] **0.1** Chrome actualizado (Play Store → Chrome → Actualizar).
- [ ] **0.2** Batería por encima del 30 %. Wi-Fi del bar o datos móviles.
- [ ] **0.3** Anota el modelo y la versión de Android: Ajustes → Acerca del teléfono.

## 1 · Instalación y actualización
- [ ] **1.1** Abre https://eduardolalo9.github.io/Gestion_de_Inventario_Barra/ en Chrome. Menú ⋮ → **Instalar aplicación** (o «Agregar a pantalla principal»). Aparece el ícono de BarInventory.
- [ ] **1.2** Abre la app desde el ícono: se ve a pantalla completa, sin la barra de direcciones.
- [ ] **1.3** Más → **Buscar actualización** dice que tienes la **5.62**. Si dice otra, acepta la actualización y vuelve a revisar.
- [ ] **1.4** Cierra la app por completo (deslízala fuera de recientes) y ábrela otra vez: carga en menos de 5 s.

## 2 · Inicio de sesión
- [ ] **2.1** Entra con tu usuario: llega a Inicio con tu nombre.
- [ ] **2.2** Sal (Más → Cerrar sesión) y entra con un usuario **bartender**: no ve Físico vs Sistema, Contabilizar ni ⋮ → Anular.
- [ ] **2.3** Vuelve a entrar como administrador.

## 3 · Navegación
- [ ] **3.1** Toca cada pestaña de la barra inferior (Inicio, Conteo, Pedidos, Compras, Más): ninguna tarda más de 1 s ni se queda en blanco.
- [ ] **3.2** El botón **Atrás** del teléfono cierra primero la ventana abierta (por ejemplo, la captura del conteo) y no saca de la app.
- [ ] **3.3** Gira el teléfono a horizontal y vuelve: nada se encima ni se sale de la pantalla.

## 4 · Conteo físico (lo más importante)
- [ ] **4.1** Inventario → crea un **inventario de prueba** → entra a **Barra Bar**.
- [ ] **4.2** Arriba se ven los tres botones de área (**Almacén · Barra Restaurante · Barra Bar**) con «n/total» capturados.
- [ ] **4.3** Toca un producto: abre la hoja de captura con su nombre y unidad.
- [ ] **4.4** El pie de la hoja muestra **Total del área**, la línea **«Siguiente: …»** y el botón **Guardar y siguiente**.
- [ ] **4.5** Toca ＋ tres veces y − una vez: enteras = 2 y el total se mueve.
- [ ] **4.6** «Agregar otra abierta» cinco veces: aunque la hoja crezca, el total y el botón siguen visibles abajo.
- [ ] **4.7** **Guardar y siguiente**: se abre el siguiente producto, el que anunciaba la línea «Siguiente:».
- [ ] **4.8** En el último producto de la lista, la línea dice «Es el último de la lista» y el botón dice **Guardar**.
- [ ] **4.9** Toca **Barra Restaurante** arriba: cambia de área. Vuelve a **Barra Bar**: lo que capturaste sigue ahí.
- [ ] **4.10** Cierra una hoja con la ✕ sin guardar: el valor de ese producto no cambia.

## 5 · Teclado y campos numéricos
- [ ] **5.1** Toca «Botellas enteras»: sale el teclado **numérico**, sin letras.
- [ ] **5.2** Con el teclado abierto se ven el campo que escribes, el **total** y **Guardar y siguiente**; el teclado no tapa nada de eso.
- [ ] **5.3** Toca la tecla **Siguiente** del teclado: el cursor pasa a la primera abierta. En el último campo, la tecla **cierra el teclado y no guarda**.
- [ ] **5.4** En una abierta escribe `24,5` (con coma): el total lo toma como 24.5 oz.
- [ ] **5.5** En un producto por cantidad (por ejemplo, limón en KG) escribe `1.245`: se guarda con los tres decimales.
- [ ] **5.6** Ajustes de Android → Pantalla → **Tamaño de fuente al máximo**. Abre la hoja otra vez: nada se corta ni se encima. Regresa la fuente a su tamaño.

## 6 · Sin conexión
- [ ] **6.1** Con un producto abierto en el conteo, activa el **modo avión**.
- [ ] **6.2** Guarda dos productos: dice «Guardado en el dispositivo» o «Sin conexión — subirá solo al reconectar». **No** dice que se perdió.
- [ ] **6.3** Cierra la app por completo y ábrela otra vez **en modo avión**: abre, y los dos conteos siguen ahí.

## 7 · Sincronización al volver la red
- [ ] **7.1** Quita el modo avión. En menos de 1 minuto el indicador de nube pasa a verde y aparece «Conteo confirmado» o «Conteo subido a la nube».
- [ ] **7.2** En la PC, abre el mismo inventario: se ven los dos conteos del paso 6.
- [ ] **7.3** Si apareció un aviso con **Reintentar**, tócalo una vez: dice «Reintentando…» y luego el resultado.

## 8 · Exportar a Excel
- [ ] **8.1** Ventas → menú ⋮ o botón Excel: el archivo se descarga o se abre el menú de compartir de Android.
- [ ] **8.2** Ábrelo con **Excel** o con **Google Sheets** en el teléfono: las columnas tienen encabezados y los números se pueden sumar (no son texto).
- [ ] **8.3** Repite con **Pedido sugerido** y con **Control de negativos** (⋮ → Exportar a Excel).

## 9 · Exportar a PDF
- [ ] **9.1** Inventario → «Exportar o compartir el conteo activo» → **PDF**: se genera en menos de 10 s.
- [ ] **9.2** Ábrelo: tiene encabezado, fecha, áreas y totales legibles, y no hay páginas en blanco.
- [ ] **9.3** **Compartir** → WhatsApp (a ti mismo): llega el PDF.

## 10 · Rendimiento y memoria
- [ ] **10.1** Con el catálogo completo, desplázate rápido por la lista del conteo: sin tirones fuertes ni pantallas en blanco.
- [ ] **10.2** Usa la app 10 minutos seguidos (conteo, cambiar de pestañas, exportar): no se cierra sola ni se recarga.
- [ ] **10.3** Ajustes de Android → Aplicaciones → Chrome → Almacenamiento: anota cuánto ocupa.

## 11 · Pantalla y controles táctiles
- [ ] **11.1** Todos los botones se pueden tocar a la primera con el pulgar, sin acertar al vecino. En especial: ＋/−, la ✕, «limpiar» del buscador, los botones de área y los encabezados de grupo en Físico vs Sistema.
- [ ] **11.2** En tema claro y oscuro (ícono de luna), todo el texto se lee bien bajo la luz del bar.
- [ ] **11.3** Ningún texto aparece cortado con «…» donde importe: nombres de producto en el conteo (hasta 2 líneas), cifras y botones.

## Al terminar
1. Anula el inventario de prueba: ⋮ → **Anular inventario**.
2. Mándame la lista con las casillas marcadas, lo que falló y las capturas.

**Con todo en verde, el HONOR queda validado.** Hasta entonces, el informe lo marca como **pendiente**.

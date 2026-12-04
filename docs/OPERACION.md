# Operación — guía del día del evento

## Antes del evento (con calma, días antes)

1. **Entra al panel:** `https://ruleta.constructorasd.com/admin/login` con `tecnologia@constructorasd.com`.
2. **Crea el sorteo** — *Sorteos → + Nuevo sorteo*. Déjalo en borrador mientras lo preparas.
   - **Permitir repetidos**: apagado (lo normal: quien gana sale de la rueda).
   - **Ruleta habilitada para girar**: apagada (se arma el día del evento, ver abajo).
   - **Bloquear después de cada giro**: encendida (la ruleta se vuelve a bloquear sola tras cada giro).
3. **Carga las categorías y sus premios** — *Categorías → + Nueva categoría*: nombre, color y la **lista de premios**.
   Cada premio tiene descripción, monto opcional y **cantidad**.
   > **Pregunta del formulario: “¿Cuántas veces se entrega este premio?”.** Con 2 unidades el premio se sortea **2 veces**
   > y **cada ganador recibe el premio completo** (no se reparte). Cada giro entrega **un** premio.
   Puedes añadir, reordenar y desactivar premios; un premio ya guardado no se borra, se desactiva.
4. **Carga los participantes** — *Participantes → elige la categoría → Importar lista*. Tres orígenes:
   - **Pegar texto**: un nombre por línea (también comas o punto y coma).
   - **Subir archivo**: Excel `.xlsx`, `.csv`, Word `.docx` o `.pdf`. Si el Excel tiene varias columnas eliges la de los
     nombres (se sugiere sola y se detecta la fila de encabezado). Los `.xls` antiguos hay que guardarlos como `.xlsx`.
   - **Subir foto** de una lista impresa (máx. 8 MB; se lee con un modelo de visión y solo funciona con sesión de admin).
   En **todos** los casos aparece una **pantalla de revisión**: puedes corregir cada nombre, quitar filas y marcar o
   desmarcar. Los que ya existen se excluyen solos (“3 ya existen, se omitirán”), los repetidos de la lista se colapsan y
   las filas sospechosas (encabezados, solo números…) se marcan pero siguen visibles para que decidas tú. No se inserta
   nada hasta pulsar **“Importar N nombres”**. Si la foto no se lee verás “No se pudieron leer nombres de esta imagen”
   y podrás pegar a mano.
5. **(Opcional) Preselecciona** — *Preselección*: elige **categoría → premio → participante**. Se consume con ese giro;
   para el siguiente hay que elegir otra vez.
6. **Prueba general:** hazla en un sorteo de prueba (actívalo, abre `/presentacion`, **habilita la ruleta**, gira y comprueba
   sonido y proyector). Al terminar usa **Sorteos → Reiniciar resultados** (los anula y deja el sorteo como lo configuraste;
   las categorías, premios y participantes no se tocan) o finalízalo.

## El día del evento

1. **Activa el sorteo** — *Sorteos → Activar*. Solo un sorteo puede estar activo; activarlo finaliza el anterior.
   El público solo ve el sorteo activo, y la pantalla lo detecta sola en ~5 s (no hace falta recargar).
2. **En la máquina de la TV/proyector:**
   - Abre `/presentacion`, pulsa `L` e inicia sesión (queda guardada aunque recargues o reinicies el navegador).
   - `F` → pantalla completa. `M` → sonido sí/no. `?` → lista de atajos.
   - `← →` cambian de categoría (con transición suave). Arriba verás la categoría, el premio en juego y sus unidades.
3. **En tu móvil** (para armar y decidir en vivo): abre `/admin/control` y deja la pantalla encendida.
   - **Interruptor grande “Ruleta BLOQUEADA / HABILITADA”** (siempre visible arriba): es lo que tocas delante de la gente.
     Con la ruleta bloqueada la pantalla **no muestra ningún botón**; al habilitarla aparece “¡Girar por RD$…!” en ~5 s.
   - Elige **categoría → premio** (ves “quedan N de M”; un premio agotado sale deshabilitado) y luego toca un nombre:
     ese gana el **próximo** giro. Tócalo de nuevo, o pulsa **Aleatorio**, para volver al azar.
   - La barra dice “Próximo giro: NOMBRE” y, tras el giro, “Giro consumido · ganó NOMBRE”.
   - Sin tu móvil: en la TV `R` → `1-9` elige, `0`/Esc = aleatorio, `R` = cerrar (aplica al premio en pantalla).
4. **Gira:** habilita la ruleta, y `Espacio` (o el botón). La rueda tarda entre 5,5 y 7,5 s; al terminar aparece la tarjeta
   con el ganador (con “(1 de 2)” si el premio tiene varias unidades). Con “Bloquear después de cada giro” la ruleta se
   bloquea sola: hay que **volver a habilitarla** para el siguiente giro.
5. Repite por premio / categoría. Los ganadores aparecen agrupados por premio en la vista pública.
6. **Quienes no llegaron:** *Participantes → marca las casillas → “No participan”* (acción masiva) o el interruptor
   “Participa / No participa” de cada fila. El contador dice “N de M participan”; hay filtro todos / activos / inactivos.

## Al terminar

1. *Sorteos → Finalizar* en el sorteo. Deja de ser visible para el público y ya no se puede girar.
2. *Resultados*: historial completo con premio y unidad (incluye la columna “Preselección”, solo para tu referencia).
   “Mostrar anulados” enseña los resultados que un reinicio anuló (tachados).
3. Cierra sesión en la máquina de la TV si no vas a dejarla desatendida (`/admin` → Salir).

## Reiniciar resultados (¡con cuidado!)

*Sorteos → Reiniciar resultados* (solo existe en esa pantalla, nunca en el control en vivo). Anula los resultados, devuelve
a todos la posibilidad de ganar, deja pendientes las preselecciones y **bloquea la ruleta**. **No** reactiva a los
participantes que marcaste como “No participa”. Si el sorteo ya está **finalizado** hay que escribir su nombre para
confirmar. No se borra nada: los resultados anulados siguen en *Resultados → Mostrar anulados*.

## Si algo falla

| Síntoma | Qué hacer |
|---------|-----------|
| “No hay un sorteo activo” | *Sorteos → Activar*. La pantalla lo recoge sola en ~5 s. |
| La pantalla no muestra el botón de girar | La ruleta está **bloqueada**: habilítala en *Control en vivo* o en *Sorteos*. Si acaba de girar y “Bloquear después de cada giro” está activo, es lo esperado. |
| “Todos los premios de esta categoría ya se entregaron” | Se agotaron las unidades. Sube la cantidad del premio en *Categorías*, añade otro premio o usa *Reiniciar resultados* si fue una prueba. |
| La rueda no muestra a alguien | Revisa en *Participantes* que **participe** y que no tenga “Ya ganó” (con repetidos apagado). |
| “No quedan participantes disponibles” | *Participantes → Reiniciar ganadores* o agrega más nombres. |
| Aviso “Sin conexión estable” | La app necesita internet para cargar y para girar. Se recupera sola cuando vuelve la red (reintenta cada 5 s); no se pierde nada ya registrado. |
| Un giro se hizo por error | Está en *Resultados*. Quita la marca “Ya ganó” a esa persona en *Participantes → Reiniciar*, o *Reiniciar resultados* si fue todo. |
| La lectura de foto falla | Revisa que la Edge Function esté desplegada y el secreto configurado (`docs/SUPABASE.md`). Mientras, pega los nombres a mano. |
| Hay una versión nueva | Aparece un aviso con **Actualizar**; hazlo entre giros, no durante uno. |

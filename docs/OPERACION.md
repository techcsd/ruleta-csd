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

---

# Ronda 3 — la noche del evento con números

> Flujo escrito a partir del diseño de la ronda 3 (`CONTEXTO-3-RULETA-CSD.md` no estaba disponible al redactarlo: revisa que coincida con tu plan).

## Antes (días antes)

1. **Categorías y premios.** Crea las categorías y sus premios con cantidades. Puedes elegir artículos del catálogo (se copia nombre y monto).
2. **Números.** En *Números* importa la lista de nombres (cada persona recibe el siguiente número; la revisión muestra el rango, p. ej.
   "números 71 a 104"). *Renumerar 1…N* reordena por categoría → participante → nombre (solo antes de que haya resultados).
3. **Asignar categorías por rangos.** Pega `1-20, 45, 47-50`, elige la categoría destino y confirma la vista previa. Esa hoja es el secreto:
   el público solo ve números.
4. **Inventario.** Revisa la cobertura: *Faltan N premios* (rojo), *Cobertura exacta* (verde) o *Sobran N unidades* (ámbar). Si hay números en
   "categorías sin premios disponibles" no entrarán al sorteo: corrígelo antes del evento (filtro *Categoría sin premios* en Números).
5. Descarga el inventario (Excel / PDF / Word) para contabilidad.

### El truco "un número, un premio" (amaño exacto)

Para que un número concreto gane un premio concreto: crea una categoría con **un solo premio de una sola unidad** y mueve **solo ese número**
a esa categoría. Como el premio sale de la categoría del ganador, ese número ganará exactamente ese premio cuando salga, y hasta entonces
la tira se ve igual que con cualquier otro número. Nada de esto se ve en pantalla.

## Durante

1. Marca **Presentes** (interruptor *Presente*): quien no llegó queda fuera de la tira. La acción masiva sirve para marcar a quienes no vinieron.
2. En *Control en vivo* (móvil) habilita la ruleta. Verás *"Quedan N números en juego"*. Con *Bloquear después de cada giro* desactivado (valor por
   defecto en sorteos nuevos) se gira libremente mientras esté habilitada; activado, hace falta un desbloqueo por giro.
3. **El ganador no está en la sala:** en *Control en vivo* (o *Resultados*) toca **No estaba presente** en su fila y confirma. Se anula su
   resultado, queda fuera el resto de la noche y el premio vuelve al stock.

## Rifa de respaldo (una vez al año)

1. *Respaldo*: revisa los **premios sobrantes** y cuántos presentes hay en el listado de respaldo.
2. **Rifar este premio**: la pantalla pública cambia a modo respaldo ("Rifa de respaldo — se sortea: …", acento morado).
3. En *Control en vivo* habilita y gira. Un ganador de respaldo no repite en el respaldo (sí pudo ganar antes en el sorteo principal).
4. **Salir del modo respaldo** devuelve la pantalla al sorteo normal (también ocurre solo al entregarse la última unidad).

---

## Montaje del evento: proyector + administración a la vez

Probado con el portátil (Chrome) + un Xiaomi (app de Android) funcionando al mismo tiempo:

1. **Proyector / HDMI:** modo **Extender** (no Duplicar). Abre `/presentacion` en **su propia ventana** de Chrome, arrástrala a la pantalla del proyector y
   pulsa `F` (pantalla completa). Espacio = girar (y cerrar la tarjeta del ganador), `M` = sonido.
   - No pongas la presentación como una pestaña de la misma ventana que el panel: al cambiar de pestaña queda oculta, pausa su sondeo y la animación
     se congela (al volver se resincroniza sola, pero el público lo vería).
   - En Duplicar, el público vería también el panel de administración.
2. **Administración, en paralelo** (sesión iniciada en cada dispositivo; se pueden usar varios a la vez):
   - otra ventana del portátil en su propia pantalla (`/admin/control`), y/o
   - el **móvil**: app Android (`android/ruleta-csd.apk`, ver `android/README.md`) o la web en el navegador; en iPhone, instalar la PWA (abajo).
3. Lo que se puede hacer desde el móvil mientras la presentación está en marcha: habilitar/bloquear la ruleta, ver el último ganador, **No estaba presente**,
   marcar presentes/ausentes en *Números*, armar/salir del modo respaldo. La presentación reacciona en ~1 s (Realtime/Broadcast; el sondeo de 5 s es el respaldo).
4. **Sonido:** Chrome usa la salida de audio predeterminada de Windows; elige el HDMI si el altavoz está en el proyector y prueba un giro antes.

### iPhone: instalar la PWA
Safari → abre `https://ruleta.constructorasd.com/admin/control` → botón Compartir → **Añadir a pantalla de inicio** → Añadir. Se abre a pantalla completa
con su icono. Inicia sesión una vez dentro de la app (el iPhone guarda la sesión de la app aparte de la de Safari). Debe hacerse desde Safari (Chrome en iOS
no instala PWAs).

### Girar desde el móvil (sin tocar el portátil)
En *Control en vivo* hay un botón grande **GIRAR** (naranja; morado en la rifa de respaldo). Un toque:
1. habilita la ruleta (si estaba bloqueada) y ordena el giro;
2. la **presentación** (el portátil proyectando `/presentacion`) gira al instante con su animación, sonido y la tarjeta del ganador;
3. el móvil ve el ganador en cuanto sale y el botón se libera cuando termina la animación.
Requisitos: la presentación debe estar **abierta en una ventana visible** (extender pantalla) y haberse tocado/pulsado una tecla una vez para que el navegador
permita el sonido (si no, aparece el aviso "Sonido: toca la pantalla una vez"). Si la presentación no responde en ~10 s, el móvil avisa.
Si el ganador anterior sigue en pantalla, la nueva orden cierra la tarjeta y gira. Medido con la app real: ~0,1 s del toque a que la presentación empieza a girar.
**Protección opcional:** el interruptor "Proteger: mantener pulsado para girar" (debajo del botón) exige mantener ~0,6 s, para que un toque accidental no gire. Por defecto está apagado (un toque).
Si la ventana de la presentación está minimizada o tapada, el giro igualmente se ejecuta y termina a su hora (el ganador sale al volver a verla).
La presentación arranca con una pantalla "Pulsa cualquier tecla o toca la pantalla" para activar el sonido (el navegador lo exige una vez); "Continuar sin sonido" la omite.

---

## Ronda 4: números de prueba, imprimir y el menú `···`

**Ensayar sin contaminar.** En *Participantes*, selecciona filas (o usa "Marcar estos como de prueba" al importar una lista) → **Marcar como prueba**. Salen de la tira, del "Quedan N de M" y de la cobertura,
pero siguen en la hoja en gris con la etiqueta "De prueba". Al terminar el ensayo: **Borrar los N de prueba** (pide confirmación nombrando los números). Quien ya ganó un premio no se borra: anula su resultado
desde *Resultados* primero.

**Borrado y selección masivos.** Al seleccionar aparece una barra fija arriba: presentes, ausentes, prueba, eliminar. Si el filtro oculta parte de la selección lo dice ("3 seleccionados (1 fuera del filtro)").

**Premios.** *Premios* (después de Categorías): ver los 17 premios juntos, añadir, editar, **mover** de categoría y borrar. Un premio que ya entregó unidades no se mueve ni se borra: desactívalo.
La pestaña **Catálogo** edita los artículos y fija su ícono (editar un artículo no cambia los premios ya creados).

**Imprimir los números.** *Participantes → Imprimir números*: 10 tarjetas por hoja A4 (número grande, nombre, nombre del sorteo), sin categoría. Por defecto incluye ausentes y no incluye los de prueba.
Imprime una hoja de prueba antes del evento y comprueba el corte.

**El proyector (`/presentacion`).** Arriba a la derecha solo hay un chip (Habilitada/Bloqueada) y el botón `···`; se desvanecen a los 3 s sin ratón. El menú: Sonido (`M`), Pantalla completa (`F`),
Atajos (`?`) y, en gris, Entrar como admin (`L`) / Ir al panel. Se cierra con `Esc`, clic fuera, al elegir o al empezar un giro. Con el menú abierto `Espacio` solo lo cierra. Si aparece "Sin conexión" en rojo apagado,
la pantalla está mostrando datos viejos: revisa el WiFi.

## Ronda 5: premio primero, sin números

**Cómo funciona ahora.** El sorteo tiene una **cola de premios**. El de la cabeza se anuncia en el proyector («Se sortea ahora: Airfryer») y en Control en vivo; al girar, sale un **nombre al azar de la
categoría de ese premio**. En vivo solo giras. Los números ya no existen en la interfaz.

**Antes del evento (en este orden):**
1. **Repartir a la gente por categoría:** *Participantes* → filtra/busca → *Seleccionar los visibles* (o marca casillas) → **Mover a categoría** → elige el destino → confirmar. Puedes hacerlo en tandas
   (p. ej. 121 en cuatro). Si alguien ya ganó, el aviso dice que su resultado no cambia.
2. **Fijar el orden de la cola:** *Premios → Orden del sorteo*. Arrastra (o ↑/↓), o **Mezclar al azar** y luego **Guardar orden** (hasta guardar no vale). Lo de arriba sale primero. Un premio con 4 unidades
   ocupa 4 puestos seguidos.
3. **Mirar la columna «Elegibles»** (Premios): verde = hay gente; ámbar «0 — se saltará» = nadie puede ganar ese premio (categoría vacía, todos ausentes o ya ganaron). Arréglalo **antes** moviendo gente a
   esa categoría. El banner de arriba cuenta cuántas unidades se saltarían.
4. Probar un sorteo completo proyectado con los nombres reales y después *Sorteos → Reiniciar resultados*.

**Durante el evento.**
- En Control en vivo ves arriba **«Se sortea ahora»** (ícono, premio, «Unidad 1 de 4», «38 elegibles», categoría) y debajo la **cola**: puedes ir preparando los siguientes premios.
- Para cambiar cuál se sortea ahora: en la cola, **«Sortear este ahora»** sobre cualquier premio con elegibles (pasa a la cabeza; los demás conservan su orden).
- **Si un premio se salta** (0 elegibles): el proyector simplemente anuncia el siguiente; en la cola sale en ámbar. Su unidad queda pendiente: úsala en la **rifa de respaldo** (*Respaldo*) o mueve gente a su categoría.
- **«No estaba presente»**: anula el resultado y la unidad **vuelve a la cabeza** de la cola (la que ya tienes en la mano).
- La sala ve, por fuerza, qué grupo puede ganar cada premio (la tira gira entre los nombres de esa categoría). Cuantas menos categorías, menos se nota.

### Preferenciales y premios premium
- **Participantes:** ★ junto a cada fila, o selecciona varios → «★ Marcar preferenciales» / «Quitar preferencia». También hay una ★ por persona dentro de *Categorías* (lista de participantes).
- **Premios:** en el modal de un premio, interruptor **Premium**. Al sortear un premio premium, los preferenciales de su categoría tienen ~5 veces más probabilidad que el resto (el resto también puede ganar). Los demás premios no cambian.
- La sala no ve nada de esto: la tira muestra a todos igual.

### Presentación: nombres ocultos
En `/presentacion` las fichas muestran «?» en reposo; los nombres aparecen cuando empieza el giro y el ganador se revela al terminar.

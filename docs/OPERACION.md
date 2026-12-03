# Operación — guía del día del evento

## Antes del evento (con calma, días antes)

1. **Entra al panel:** `https://ruleta.constructorasd.com/admin/login` con `tecnologia@constructorasd.com`.
2. **Crea el sorteo** — *Sorteos → + Nuevo sorteo*. Déjalo en borrador mientras lo preparas.
   - **Permitir repetidos**: apagado (lo normal: quien gana sale de la rueda).
   - **Cualquiera puede girar**: apagado (solo tú giras, con tu sesión).
3. **Carga las categorías y sus premios** — *Categorías → + Nueva categoría*: nombre, premio (descripción), monto
   opcional y color. Quien salga en la rueda recibe el premio de la categoría seleccionada.
4. **Pega los participantes** — *Participantes → elige la categoría → Pegar lista de nombres*. Un nombre por línea
   (también acepta comas o punto y coma). Revisa la vista previa (cuántos entran, cuántos duplicados se omiten) e importa.
5. **(Opcional) Preselecciona** — *Preselección*: elige quién gana el próximo giro de una categoría. Se consume con ese
   giro; para el siguiente hay que elegir otra vez.
6. **Prueba general:** hazla en un sorteo de prueba aparte (actívalo, abre `/presentacion`, gira y comprueba sonido y
   proyector) y *Finalízalo* al terminar. Así el historial del sorteo real empieza limpio.

## El día del evento

1. **Activa el sorteo** — *Sorteos → Activar*. Solo un sorteo puede estar activo; activarlo finaliza el anterior.
   El público solo ve el sorteo activo.
2. **En la máquina de la TV/proyector:**
   - Abre `/presentacion`, pulsa `L` e inicia sesión (queda guardada aunque recargues o reinicies el navegador).
   - `F` → pantalla completa. `M` → sonido sí/no. `?` → lista de atajos.
   - `← →` cambian de categoría. Comprueba el nombre de la categoría y el premio arriba de la rueda.
3. **En tu móvil** (opcional, para decidir en vivo): abre `/admin/control` y deja la pantalla encendida.
   - Toca un nombre → ese gana el **próximo** giro. Tócalo de nuevo, o pulsa **Aleatorio**, para volver al azar.
   - La barra de arriba dice “Próximo giro: NOMBRE” y, tras el giro, “Giro consumido · ganó NOMBRE”.
   - Sin tu móvil: en la TV pulsa `R` → `1-9` elige (escribe letras para filtrar), `0`/Esc = aleatorio, `R` = cerrar.
4. **Gira:** `Espacio` (o el botón). La rueda tarda entre 5,5 y 7,5 s; al terminar aparece la tarjeta con el ganador.
   Se cierra con clic, Esc, Espacio o sola a los 12 s.
5. Repite por categoría. Los ganadores aparecen en la franja de abajo y en la vista pública.

## Al terminar

1. *Sorteos → Finalizar* en el sorteo. Deja de ser visible para el público y ya no se puede girar.
2. *Resultados*: historial completo (incluye la columna “Preselección”, solo para tu referencia).
3. Cierra sesión en la máquina de la TV si no vas a dejarla desatendida (`/admin` → Salir).

## Si algo falla

| Síntoma | Qué hacer |
|---------|-----------|
| “No hay un sorteo activo” | *Sorteos → Activar*. |
| La rueda no muestra a alguien | Revisa en *Participantes* que esté **activo** y que no tenga “Ya ganó” (con repetidos apagado). |
| “No tienes permiso para girar” | Sesión caducada: `L` en `/presentacion` o `/admin/login`. |
| “No quedan participantes disponibles” | *Participantes → Reiniciar ganadores* o agrega más nombres. |
| Aviso rojo “Sin conexión” | La app necesita internet para cargar y para girar. Recupera la conexión y recarga; no se pierde nada ya registrado. |
| Un giro se hizo por error | Está en *Resultados*. Quita la marca “Ya ganó” a esa persona en *Participantes → Reiniciar*. |
| Hay una versión nueva | Aparece un aviso con **Actualizar**; hazlo entre giros, no durante uno. |

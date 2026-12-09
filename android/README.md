# App Android (APK) — Ruleta CSD

Envoltorio nativo mínimo (una `WebView` a pantalla completa) de https://ruleta.constructorasd.com, pensado para llevar el **panel de
administración en el móvil** (Control en vivo, Números, Respaldo…) mientras la presentación se proyecta desde el portátil.
No contiene lógica: todo vive en la web. Se actualiza solo (cada vez que se despliega la web).

- Paquete: `com.constructorasd.ruleta` · versión 1.1.0 (code 4) · minSdk 24
- `ruleta-csd.apk` (ignorado por git) ya está firmado. Instalar: `adb install -r android/ruleta-csd.apk`
  (en Xiaomi: *Opciones de desarrollador → Instalar vía USB* y aceptar el aviso en el teléfono).
- Qué hace: mantiene la pantalla encendida, conserva la sesión (almacenamiento propio de la app: hay que iniciar sesión una vez), botón Atrás,
  selector de fotos/archivos para el importador de listas, enlaces externos al navegador.
- Las descargas Excel/PDF/Word del inventario se guardan en la carpeta Descargas del teléfono (puente nativo `RuletaAndroid`) y se abren al terminar.

## Cómo se construyó (para repetirlo)
Se descartó el modo TWA (Bubblewrap): sin Chrome en el teléfono abría Brave en vez de una app. Pasos:

1. `npx @bubblewrap/cli init`/`update` con un `twa-manifest.json` solo para **generar** el proyecto Gradle (carpetas SIN espacios: p. ej. `C:\bw\ruleta`;
   JDK y SDK vía junctions sin espacios; Bubblewrap exige `tools/` o `bin/` en la raíz del SDK).
2. Sustituir `app/src/main/AndroidManifest.xml` y `app/src/main/java/com/constructorasd/ruleta/MainActivity.java` por los de `app-overrides/`
   y borrar `Application.java`, `DelegationService.java` y `LauncherActivity.java`.
3. `gradlew.bat assembleRelease` → `zipalign -p 4` → `apksigner sign` con `ruleta.keystore` (alias `ruleta`).

**Guarda la clave de firma** (`android/ruleta.keystore` + `android/.keystore-pass.local`, ambas ignoradas por git): con otra clave Android no permite
actualizar encima (`install -r`) y habría que desinstalar primero.

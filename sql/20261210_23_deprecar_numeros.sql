-- =====================================================================
-- Ruleta CSD - ronda 5, fase 10: los números dejan de usarse (RE-01, RE-03).
-- NO se borra nada: ni la columna, ni el índice único, ni el trigger, ni las funciones. Solo se marcan.
-- resultados.numero_participante se sigue escribiendo con lo que haya: el histórico no se empobrece.
-- Aditiva y repetible. Requiere 08, 10, 21.
-- =====================================================================

comment on column ruleta.participantes.numero is
  'DEPRECADO (ronda 5): los números se repartían al azar en la puerta y no coincidían con los del sistema. Se conserva el dato; la interfaz no lo usa.';
comment on column ruleta.resultados.numero_participante is
  'Snapshot del número del participante al girar (puede ser null). Ronda 5: ya no se muestra en ninguna pantalla; se sigue escribiendo para no empobrecer el histórico.';

comment on function ruleta.renumerar_sorteo(uuid, integer) is
  'DEPRECADO (ronda 5): los números ya no se usan en la interfaz. Sigue viva.';
comment on function ruleta.mover_numeros(uuid, integer[], uuid) is
  'DEPRECADO (ronda 5): mover gente de categoría se hace por selección (participantes.categoria_id). Sigue viva.';
comment on function ruleta.asignar_numero(uuid, integer) is
  'DEPRECADO (ronda 5): los números ya no se usan en la interfaz. Sigue viva.';
comment on function ruleta.numeros_en_juego(uuid) is
  'DEPRECADO (ronda 5): el pozo lo da estado_publico().elegibles. Sigue viva.';
comment on function ruleta.conteos_publicos(uuid) is
  'DEPRECADO (ronda 5): los contadores públicos se quitaron y estado_publico v2 ya no los devuelve. Sigue viva.';
comment on function ruleta.girar_numero(uuid) is
  'DEPRECADO (ronda 5): usar ruleta.girar_premio_actual(p_sorteo_id). Sigue viva para poder revertir el frontend.';

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SonidoService } from '../../core/audio/sonido.service';
import { AuthService } from '../../core/auth/auth.service';
import { RuletaSesion } from '../../core/data/ruleta-sesion.service';
import { Presentacion } from './presentacion';

function montar() {
  const s = {
    puedeGirar: signal(true),
    ocupado: signal(false),
    ganadorRevelado: signal(null),
    ganadores: signal([]),
    solicitudGiro: signal(0),
    activarSolicitudesRemotas: () => undefined,
    iniciar: () => Promise.resolve(),
    girar: () => Promise.resolve(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { esAdmin: signal(false) } },
      { provide: SonidoService, useValue: { desbloquear: () => undefined, listo: signal(true), silenciado: signal(false) } },
    ],
  });
  // sin plantilla ni hijos: solo se prueba el manejador de teclado
  TestBed.overrideComponent(Presentacion, { set: { imports: [], template: '', providers: [{ provide: RuletaSesion, useValue: s }] } });
  const comp = TestBed.createComponent(Presentacion).componentInstance as unknown as {
    menuAbierto: { set(v: boolean): void; (): boolean };
    tecla(ev: KeyboardEvent): void;
    girar(): void;
  };
  // el giro real necesita la tira (hijo); aquí basta con saber si el manejador lo pide
  const girar = vi.spyOn(comp, 'girar').mockImplementation(() => undefined);
  return { comp, girar };
}

const espacio = () => new KeyboardEvent('keydown', { key: ' ', cancelable: true });

describe('RD-01: menú ··· de la presentación', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('con el menú abierto, Espacio cierra el menú y NO gira', () => {
    const { comp, girar } = montar();
    comp.menuAbierto.set(true);
    const ev = espacio();
    comp.tecla(ev);
    expect(girar).not.toHaveBeenCalled();
    expect(comp.menuAbierto()).toBe(false);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('con el menú cerrado, Espacio gira como siempre', () => {
    const { comp, girar } = montar();
    comp.tecla(espacio());
    expect(girar).toHaveBeenCalledTimes(1);
  });

  it('Esc cierra el menú sin girar', () => {
    const { comp, girar } = montar();
    comp.menuAbierto.set(true);
    comp.tecla(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(comp.menuAbierto()).toBe(false);
    expect(girar).not.toHaveBeenCalled();
  });
});

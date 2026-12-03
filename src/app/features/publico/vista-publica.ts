import { DecimalPipe } from '@angular/common';
import { Component, effect, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SonidoService } from '../../core/audio/sonido.service';
import { AuthService } from '../../core/auth/auth.service';
import { RuletaSesion } from '../../core/data/ruleta-sesion.service';
import { Boton } from '../../shared/ui/boton/boton';
import { Confeti } from '../../shared/ui/confeti/confeti';
import { LoginModal } from '../../shared/ui/login-modal/login-modal';
import { RuletaWheel } from '../../shared/ui/ruleta-wheel/ruleta-wheel';
import { TarjetaGanador } from '../../shared/ui/tarjeta-ganador/tarjeta-ganador';

@Component({
  selector: 'app-vista-publica',
  imports: [DecimalPipe, RouterLink, RuletaWheel, TarjetaGanador, Confeti, LoginModal, Boton],
  providers: [RuletaSesion],
  templateUrl: './vista-publica.html',
  styleUrl: './vista-publica.scss',
})
export class VistaPublica implements OnInit {
  protected readonly s = inject(RuletaSesion);
  protected readonly auth = inject(AuthService);
  private readonly sonido = inject(SonidoService);

  protected readonly rueda = viewChild(RuletaWheel);
  protected readonly confeti = viewChild(Confeti);
  protected readonly loginAbierto = signal(false);

  constructor() {
    // revelación del ganador: fanfarria + confeti (solo cuando la animación terminó)
    effect(() => {
      if (this.s.ganadorRevelado()) {
        this.sonido.fanfarria();
        this.confeti()?.lanzar();
      }
    });
  }

  ngOnInit(): void {
    void this.s.iniciar();
  }

  protected girar(): void {
    this.sonido.desbloquear();
    const r = this.rueda();
    if (r) void this.s.girar(r);
  }
}

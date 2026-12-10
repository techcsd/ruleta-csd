import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SonidoService } from '../../core/audio/sonido.service';
import { AuthService } from '../../core/auth/auth.service';
import { RuletaSesion } from '../../core/data/ruleta-sesion.service';
import { Boton } from '../../shared/ui/boton/boton';
import { Confeti } from '../../shared/ui/confeti/confeti';
import { IconoPremio } from '../../shared/ui/icono-premio/icono-premio';
import { LoginModal } from '../../shared/ui/login-modal/login-modal';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { TarjetaGanador } from '../../shared/ui/tarjeta-ganador/tarjeta-ganador';
import { TiraNumeros } from '../../shared/ui/tira-numeros/tira-numeros';
import { etiquetaUnidad } from '../../shared/utils/premios';

// Con 100 filas en un proyector no se lee: se muestran las últimas 12 con un "ver todos".
const FILAS_VISIBLES = 12;

@Component({
  selector: 'app-vista-publica',
  imports: [DecimalPipe, RouterLink, IconoPremio, TiraNumeros, TarjetaGanador, Confeti, LoginModal, Boton, Skeleton],
  providers: [RuletaSesion],
  templateUrl: './vista-publica.html',
  styleUrl: './vista-publica.scss',
})
export class VistaPublica implements OnInit {
  protected readonly s = inject(RuletaSesion);
  protected readonly auth = inject(AuthService);
  protected readonly sonido = inject(SonidoService);

  protected readonly tira = viewChild(TiraNumeros);
  protected readonly confeti = viewChild(Confeti);
  protected readonly loginAbierto = signal(false);
  protected readonly verTodos = signal(false);

  protected readonly unidad = etiquetaUnidad;
  protected readonly filas = computed(() => (this.verTodos() ? this.s.ganadores() : this.s.ganadores().slice(0, FILAS_VISIBLES)));
  protected readonly hayMas = computed(() => this.s.ganadores().length > FILAS_VISIBLES);

  ngOnInit(): void {
    void this.s.iniciar();
  }

  protected girar(): void {
    this.sonido.desbloquear();
    const t = this.tira();
    if (t) void this.s.girar(t);
  }

  // La tarjeta avisa cuando ya está en pantalla: fanfarria y confeti salen con su entrada, no antes.
  protected alEntrarTarjeta(): void {
    this.sonido.fanfarria();
    this.confeti()?.lanzar();
  }
}

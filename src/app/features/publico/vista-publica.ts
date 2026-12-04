import { DecimalPipe } from '@angular/common';
import { Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SonidoService } from '../../core/audio/sonido.service';
import { AuthService } from '../../core/auth/auth.service';
import { RuletaSesion } from '../../core/data/ruleta-sesion.service';
import { Boton } from '../../shared/ui/boton/boton';
import { Confeti } from '../../shared/ui/confeti/confeti';
import { LoginModal } from '../../shared/ui/login-modal/login-modal';
import { RuletaWheel } from '../../shared/ui/ruleta-wheel/ruleta-wheel';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { TarjetaGanador } from '../../shared/ui/tarjeta-ganador/tarjeta-ganador';
import { colorTexto } from '../../shared/utils/paleta';
import { etiquetaUnidad, nombreCortoPremio } from '../../shared/utils/premios';

@Component({
  selector: 'app-vista-publica',
  imports: [DecimalPipe, RouterLink, RuletaWheel, TarjetaGanador, Confeti, LoginModal, Boton, Skeleton],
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

  protected readonly textoSobre = colorTexto;
  protected readonly nombreCorto = nombreCortoPremio;
  protected readonly unidad = etiquetaUnidad;

  ngOnInit(): void {
    void this.s.iniciar();
  }

  protected girar(): void {
    this.sonido.desbloquear();
    const r = this.rueda();
    if (r) void this.s.girar(r);
  }

  // La tarjeta avisa cuando ya está en pantalla: fanfarria y confeti salen con su entrada, no antes.
  protected alEntrarTarjeta(): void {
    this.sonido.fanfarria();
    this.confeti()?.lanzar();
  }
}

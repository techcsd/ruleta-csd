import { Injectable, inject } from '@angular/core';
import { PremioSobrante, ResumenStock, StockFila } from '../models/stock.model';
import { SupabaseService } from '../supabase/supabase.service';

// Inventario de premios y premios sobrantes (solo admin: hay dinero de por medio).
@Injectable({ providedIn: 'root' })
export class StockService {
  private readonly sb = inject(SupabaseService);

  async stockPremios(sorteoId: string): Promise<StockFila[]> {
    return (await this.sb.run<StockFila[]>(this.sb.client.rpc('stock_premios', { p_sorteo_id: sorteoId }))) ?? [];
  }

  async resumen(sorteoId: string): Promise<ResumenStock> {
    const filas = await this.sb.run<ResumenStock[]>(this.sb.client.rpc('resumen_stock', { p_sorteo_id: sorteoId }));
    return filas[0];
  }

  async premiosSobrantes(sorteoId: string): Promise<PremioSobrante[]> {
    return (await this.sb.run<PremioSobrante[]>(this.sb.client.rpc('premios_sobrantes', { p_sorteo_id: sorteoId }))) ?? [];
  }
}

import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { GqlAuthGuard } from '../auth/guards/gql-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { UserAuthContext } from '../auth/types/auth.types.js';
import { EstadoFactura, ReceptorFiscalInput } from './facturacion.models.js';
import { FacturacionService } from './facturacion.service.js';

@Resolver()
@UseGuards(GqlAuthGuard)
export class FacturacionResolver {
  constructor(private readonly servicio: FacturacionService) {}

  @Query(() => EstadoFactura)
  facturaPedido(@Args('pedidoId', { type: () => ID }) id: string, @CurrentUser() user: UserAuthContext) {
    return this.servicio.estado(id, user);
  }

  @Mutation(() => EstadoFactura)
  prepararFacturaPedido(@Args('pedidoId', { type: () => ID }) id: string,
    @Args('configuracion') configuracion: string, @CurrentUser() user: UserAuthContext) {
    return this.servicio.preparar(id, configuracion, user);
  }

  @Mutation(() => EstadoFactura)
  emitirFacturaPedido(@Args('pedidoId', { type: () => ID }) id: string,
    @Args('receptor') receptor: ReceptorFiscalInput, @CurrentUser() user: UserAuthContext) {
    return this.servicio.emitir(id, receptor, user);
  }

  @Mutation(() => EstadoFactura)
  actualizarFacturaPedido(@Args('pedidoId', { type: () => ID }) id: string,
    @CurrentUser() user: UserAuthContext) {
    return this.servicio.actualizar(id, user);
  }

  @Query(() => String)
  descargarFacturaPedido(@Args('pedidoId', { type: () => ID }) id: string,
    @Args('formato') formato: string, @CurrentUser() user: UserAuthContext) {
    return this.servicio.descargar(id, formato, user);
  }
}

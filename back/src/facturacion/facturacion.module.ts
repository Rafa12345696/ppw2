import { Module } from '@nestjs/common';
import { FacturacionService } from './facturacion.service.js';
import { FacturacionResolver } from './facturacion.resolver.js';

@Module({ providers: [FacturacionService, FacturacionResolver] })
export class FacturacionModule {}

import { Field, InputType, ObjectType } from '@nestjs/graphql';

@InputType()
export class ReceptorFiscalInput {
  @Field() rfc: string;
  @Field() nombre: string;
  @Field() regimen: string;
  @Field() codigoPostal: string;
  @Field() uso: string;
}

@ObjectType()
export class EstadoFactura {
  @Field() habilitada: boolean;
  @Field() modo: string;
  @Field() preparada: boolean;
  @Field() estado: string;
  @Field({ nullable: true }) uuid?: string;
  @Field({ nullable: true }) proveedorId?: string;
  @Field({ nullable: true }) configuracion?: string;
}

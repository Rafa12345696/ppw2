import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UserAuthContext } from '../auth/types/auth.types.js';
import type { ReceptorFiscalInput } from './facturacion.models.js';

const impuesto = z.object({
  type: z.enum(['IVA', 'IEPS', 'ISR']), rate: z.number().min(0).max(1),
  factor: z.enum(['Tasa', 'Exento']).optional(), withholding: z.boolean().optional(),
}).strict();
const concepto = z.object({
  productoId: z.string().regex(/^[a-f\d]{24}$/i),
  product_key: z.string().regex(/^\d{8}$/), unit_key: z.string().regex(/^[A-Z0-9]{2,3}$/),
  taxability: z.enum(['01', '02', '03', '04', '05', '06', '07', '08']),
  taxes: z.array(impuesto).max(5),
}).strict();
export const configuracionFiscal = z.object({
  payment_form: z.enum(['01', '02', '03', '04', '05', '06', '08', '12', '13', '14', '15', '17', '23', '24', '25', '26', '27', '28', '29', '30', '31']),
  ventaRealConfirmada: z.boolean(),
  conceptos: z.array(concepto).min(1).max(200),
}).strict();
const receptorSchema = z.object({
  rfc: z.string().trim().toUpperCase().regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/),
  nombre: z.string().trim().min(2).max(250), regimen: z.string().regex(/^\d{3}$/),
  codigoPostal: z.string().regex(/^\d{5}$/), uso: z.string().regex(/^[A-Z]\d{2}$/),
}).strict();
type Registro = { estado: string; proveedorId?: string; uuid?: string; solicitud?: unknown };
type FacturaRemota = { id: string; uuid?: string; status: string; livemode: boolean; external_id: string; total: number; currency: string };

@Injectable()
export class FacturacionService {
  constructor(private readonly prisma: PrismaService) {}

  private ajustes() {
    const modo = process.env.FACTURAPI_MODE || 'test';
    if (!['test', 'live'].includes(modo)) throw new ServiceUnavailableException('FACTURAPI_MODE debe ser test o live');
    const key = process.env.FACTURAPI_KEY?.trim() || '';
    const habilitada = key.startsWith(`sk_${modo}_`) && (modo === 'test' || process.env.FACTURACION_LIVE_ENABLED === 'true');
    return { modo, key, habilitada, campo: modo === 'live' ? 'facturaLive' as const : 'facturaTest' as const };
  }

  private async pedido(id: string, user: UserAuthContext) {
    if (!/^[a-f\d]{24}$/i.test(id)) throw new BadRequestException('Pedido no valido');
    const p = await this.prisma.pedido.findUnique({ where: { id }, include: { usuario: true, pagos: true } });
    if (!p || (p.usuarioId !== user.userId && user.rol !== 'ADMIN')) throw new NotFoundException('Pedido no disponible');
    return p;
  }

  async estado(id: string, user: UserAuthContext) {
    const p = await this.pedido(id, user);
    const { modo, campo, habilitada } = this.ajustes();
    const registro: Registro | null = p[campo] ? JSON.parse(p[campo]) : null;
    return { habilitada, modo, preparada: !!p.facturaConfig, estado: registro?.estado || 'SIN_EMITIR',
      uuid: registro?.uuid, proveedorId: registro?.proveedorId,
      configuracion: user.rol === 'ADMIN' ? p.facturaConfig : null };
  }

  async preparar(id: string, texto: string, user: UserAuthContext) {
    if (user.rol !== 'ADMIN') throw new ForbiddenException('Solo el administrador puede preparar los datos fiscales');
    const p = await this.pedido(id, user);
    if (p.estado !== 'PAGADO') throw new BadRequestException('El pedido debe estar pagado');
    if (texto.length > 50000) throw new BadRequestException('Configuracion demasiado grande');
    let config: z.infer<typeof configuracionFiscal>;
    try { config = configuracionFiscal.parse(JSON.parse(texto)); }
    catch { throw new BadRequestException('Revisa forma de pago, claves SAT e impuestos de todos los productos'); }
    const ids = new Set(config.conceptos.map(c => c.productoId));
    const pedidosIds = new Set(p.detalles.map(d => d.productoId));
    if (ids.size !== config.conceptos.length || ids.size !== pedidosIds.size || p.detalles.some(d => !ids.has(d.productoId))) {
      throw new BadRequestException('Configura exactamente una entrada fiscal por producto del pedido');
    }
    await this.prisma.pedido.update({ where: { id }, data: { facturaConfig: JSON.stringify(config) } });
    return this.estado(id, user);
  }

  private async consultar(path: string, init?: RequestInit) {
    const { key, habilitada } = this.ajustes();
    if (!habilitada) throw new ServiceUnavailableException('La facturacion no esta configurada para este ambiente');
    return fetch(`https://www.facturapi.io/v2${path}`, {
      ...init, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(30000), redirect: 'error',
    });
  }

  async emitir(id: string, receptor: ReceptorFiscalInput, user: UserAuthContext) {
    const p = await this.pedido(id, user);
    const { campo, modo, habilitada } = this.ajustes();
    if (!habilitada) throw new ServiceUnavailableException('La facturacion no esta configurada para este ambiente');
    if (p[campo]) return this.estado(id, user);
    if (p.estado !== 'PAGADO') throw new BadRequestException('Solo se facturan pedidos pagados');
    const r = receptorSchema.safeParse(receptor);
    if (!r.success) throw new BadRequestException('Revisa RFC, razon social, regimen, codigo postal y uso de CFDI');
    if (['XAXX010101000', 'XEXX010101000'].includes(r.data.rfc)) throw new BadRequestException('Este formulario requiere un RFC nacional individual; no emite facturas globales');
    if (!p.facturaConfig) throw new BadRequestException('El administrador debe preparar los datos fiscales del pedido');
    const config = configuracionFiscal.parse(JSON.parse(p.facturaConfig));
    if (modo === 'live' && !config.ventaRealConfirmada) throw new BadRequestException('El administrador debe confirmar que es una venta real, no un pago sandbox');
    const aprobados = p.pagos.filter(g => g.estado === 'APROBADO');
    if (!aprobados.some(g => g.moneda === 'MXN' && Math.abs(g.monto - p.total) < 0.01)) {
      throw new BadRequestException('Se requiere un pago aprobado en MXN por el total del pedido');
    }
    const suma = p.detalles.reduce((s, d) => s + Math.round(d.precioUnit * d.cantidad * 100), 0);
    if (!p.detalles.length || p.detalles.some(d => d.cantidad <= 0 || d.precioUnit <= 0) || Math.abs(suma - Math.round(p.total * 100)) > 1) {
      throw new BadRequestException('El total del pedido no coincide con sus conceptos');
    }
    const solicitud = {
      type: 'I', payment_method: 'PUE', payment_form: config.payment_form, currency: 'MXN', use: r.data.uso,
      external_id: `elixir-${modo}-${id}`, idempotency_key: `elixir-${modo}-${id}`,
      customer: { legal_name: r.data.nombre, tax_id: r.data.rfc, tax_system: r.data.regimen,
        address: { zip: r.data.codigoPostal, country: 'MEX' }, email: p.usuario.email },
      items: p.detalles.map(d => {
        const fiscal = config.conceptos.find(c => c.productoId === d.productoId);
        if (!fiscal) throw new BadRequestException('Falta configuracion fiscal de un producto');
        const { productoId, ...producto } = fiscal;
        return { quantity: d.cantidad, product: { ...producto, description: d.nombre,
          price: d.precioUnit, tax_included: true, sku: productoId } };
      }),
    };
    const registro: Registro = { estado: 'PROCESANDO', solicitud };
    // Reserva atomica en el pedido: dos procesos no pueden iniciar dos timbrados.
    const reserva = await this.prisma.pedido.updateMany({ where: { id, estado: 'PAGADO',
      OR: [{ [campo]: null }, { [campo]: { isSet: false } }] }, data: { [campo]: JSON.stringify(registro) } });
    if (!reserva.count) return this.estado(id, user);
    let res: Response;
    try { res = await this.consultar('/invoices', { method: 'POST', body: JSON.stringify(solicitud) }); }
    catch {
      await this.guardar(id, campo, { ...registro, estado: 'POR_REVISAR' });
      throw new ServiceUnavailableException('No se confirmo la respuesta. Usa Actualizar estado; no vuelvas a emitir desde el proveedor');
    }
    if (!res.ok) {
      // Un rechazo de validacion no genera CFDI. Los fallos ambiguos conservan la reserva.
      if ([400, 401, 403, 422].includes(res.status)) {
        await this.prisma.pedido.update({ where: { id }, data: { [campo]: null } });
        throw new BadRequestException(`Facturapi rechazo la solicitud (${res.status}). Revisa los datos fiscales y la configuracion del emisor`);
      }
      await this.guardar(id, campo, { ...registro, estado: 'POR_REVISAR' });
      throw new ServiceUnavailableException('Emision pendiente de revision. Usa Actualizar estado');
    }
    try {
      const factura = await res.json() as FacturaRemota;
      await this.registrar(id, campo, modo, factura, p.total, registro);
    } catch {
      // Si el proveedor emitio pero no se pudo guardar, no se libera el bloqueo.
      throw new ServiceUnavailableException('No se pudo confirmar el CFDI. Usa Actualizar estado para recuperarlo');
    }
    return this.estado(id, user);
  }

  private guardar(id: string, campo: 'facturaTest' | 'facturaLive', registro: Registro) {
    return this.prisma.pedido.update({ where: { id }, data: { [campo]: JSON.stringify(registro) } });
  }

  private async registrar(id: string, campo: 'facturaTest' | 'facturaLive', modo: string,
    f: FacturaRemota, total: number, anterior: Registro) {
    if (!f.id || f.external_id !== `elixir-${modo}-${id}` || f.livemode !== (modo === 'live') ||
      f.currency !== 'MXN' || Math.abs(f.total - total) > 0.01 || !Number.isFinite(f.total)) {
      throw new ServiceUnavailableException('La factura recibida no coincide con el pedido');
    }
    const estado = f.status === 'valid' && f.uuid ? 'EMITIDA' : f.status === 'canceled' ? 'CANCELADA' : 'PENDIENTE';
    await this.guardar(id, campo, { ...anterior, estado, proveedorId: f.id, uuid: f.uuid });
  }

  async actualizar(id: string, user: UserAuthContext) {
    const p = await this.pedido(id, user);
    const { campo, modo } = this.ajustes();
    if (!p[campo]) return this.estado(id, user);
    const anterior = JSON.parse(p[campo]) as Registro;
    const path = anterior.proveedorId ? `/invoices/${encodeURIComponent(anterior.proveedorId)}`
      : `/invoices?external_id=${encodeURIComponent(`elixir-${modo}-${id}`)}`;
    const res = await this.consultar(path);
    if (!res.ok) throw new ServiceUnavailableException('No se pudo consultar la factura');
    const data = await res.json();
    if (anterior.proveedorId) await this.registrar(id, campo, modo, data, p.total, anterior);
    else {
      const encontrados = (data.data || []).filter((f: FacturaRemota) => f.external_id === `elixir-${modo}-${id}`);
      if (encontrados.length !== 1) throw new ServiceUnavailableException('El proveedor aun no confirma una factura unica. El administrador debe revisar el intento en Facturapi; no se emitira otra automaticamente');
      await this.registrar(id, campo, modo, encontrados[0], p.total, anterior);
    }
    return this.estado(id, user);
  }

  async descargar(id: string, formato: string, user: UserAuthContext) {
    if (!['pdf', 'xml'].includes(formato)) throw new BadRequestException('Formato no permitido');
    const estado = await this.actualizar(id, user);
    if (estado.estado !== 'EMITIDA' || !estado.proveedorId) throw new BadRequestException('La factura aun no esta emitida o fue cancelada');
    const res = await this.consultar(`/invoices/${encodeURIComponent(estado.proveedorId)}/${formato}`);
    if (!res.ok) throw new ServiceUnavailableException('No se pudo descargar la factura');
    return Buffer.from(await res.arrayBuffer()).toString('base64');
  }
}

import { FacturacionService } from './facturacion.service.js';
import { Rol } from '../usuarios/usuarios.model.js';

const ID = '65f000000000000000000001';
const PRODUCTO = '65f000000000000000000002';
const user = { userId: '65f000000000000000000003', email: 'cliente@example.com', rol: Rol.CLIENTE };
const admin = { ...user, rol: Rol.ADMIN };
const receptor = { rfc: 'EKU9003173C9', nombre: 'ESCUELA KEMPER URGATE', regimen: '601', codigoPostal: '42501', uso: 'G03' };
const config = { payment_form: '04', ventaRealConfirmada: false, conceptos: [{ productoId: PRODUCTO,
  product_key: '50202200', unit_key: 'H87', taxability: '02', taxes: [{ type: 'IVA', rate: 0.16 }] }] };
const remota = { id: 'invoice-1', uuid: 'uuid-prueba', status: 'valid', livemode: false,
  external_id: `elixir-test-${ID}`, total: 116, currency: 'MXN' };

function armar(extra: Record<string, unknown> = {}) {
  const pedido: any = { id: ID, usuarioId: user.userId, estado: 'PAGADO', total: 116,
    usuario: { email: user.email }, detalles: [{ productoId: PRODUCTO, nombre: 'Producto', cantidad: 1, precioUnit: 116 }],
    pagos: [{ estado: 'APROBADO', monto: 116, moneda: 'MXN' }],
    facturaConfig: JSON.stringify(config), facturaTest: null, facturaLive: null, ...extra };
  const prisma = { pedido: {
    findUnique: vi.fn(async () => structuredClone(pedido)),
    update: vi.fn(async ({ data }) => Object.assign(pedido, data)),
    updateMany: vi.fn(async ({ data }) => {
      const campo = Object.keys(data)[0];
      if (pedido[campo] || pedido.estado !== 'PAGADO') return { count: 0 };
      Object.assign(pedido, data);
      return { count: 1 };
    }),
  } };
  return { servicio: new FacturacionService(prisma as any), prisma, pedido };
}

beforeEach(() => {
  vi.stubEnv('FACTURAPI_MODE', 'test');
  vi.stubEnv('FACTURAPI_KEY', 'sk_test_no_es_una_clave_real');
  vi.stubEnv('FACTURACION_LIVE_ENABLED', 'false');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(remota)));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Facturacion: permisos y condiciones', () => {
  it('impide consultar, emitir y descargar pedidos de otro cliente', async () => {
    const { servicio } = armar({ usuarioId: 'otro' });
    await expect(servicio.estado(ID, user)).rejects.toThrow('Pedido no disponible');
    await expect(servicio.emitir(ID, receptor, user)).rejects.toThrow('Pedido no disponible');
    await expect(servicio.descargar(ID, 'xml', user)).rejects.toThrow('Pedido no disponible');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('solo el administrador prepara los impuestos', async () => {
    const { servicio } = armar();
    await expect(servicio.preparar(ID, JSON.stringify(config), user)).rejects.toThrow('administrador');
    expect((await servicio.preparar(ID, JSON.stringify(config), admin)).preparada).toBe(true);
  });
  it('exige configuracion por producto y rechaza precios suministrados', async () => {
    const { servicio } = armar();
    await expect(servicio.preparar(ID, JSON.stringify({ ...config, conceptos: [] }), admin)).rejects.toThrow();
    await expect(servicio.preparar(ID, JSON.stringify({ ...config, conceptos: [{ ...config.conceptos[0], price: 1 }] }), admin)).rejects.toThrow();
  });
  it('rechaza pedidos pendientes', async () => {
    await expect(armar({ estado: 'PENDIENTE_PAGO' }).servicio.emitir(ID, receptor, user)).rejects.toThrow('pagados');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('exige un pago aprobado por el total', async () => {
    await expect(armar({ pagos: [] }).servicio.emitir(ID, receptor, user)).rejects.toThrow('pago aprobado');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rechaza total inconsistente', async () => {
    const { servicio } = armar({ detalles: [{ productoId: PRODUCTO, nombre: 'Producto', cantidad: 1, precioUnit: 1 }] });
    await expect(servicio.emitir(ID, receptor, user)).rejects.toThrow('total');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('valida receptor antes de reservar', async () => {
    const { servicio, prisma } = armar();
    await expect(servicio.emitir(ID, { ...receptor, rfc: '123' }, user)).rejects.toThrow('RFC');
    expect(prisma.pedido.updateMany).not.toHaveBeenCalled();
  });
  it('oculta la configuracion administrativa al cliente', async () => {
    expect((await armar().servicio.estado(ID, user)).configuracion).toBeNull();
  });
  it('separa ambientes y exige activacion y venta real para live', async () => {
    vi.stubEnv('FACTURAPI_KEY', 'sk_live_no_es_una_clave_real');
    expect((await armar().servicio.estado(ID, user)).habilitada).toBe(false);
    vi.stubEnv('FACTURAPI_MODE', 'live');
    await expect(armar().servicio.emitir(ID, receptor, user)).rejects.toThrow('configurada');
    vi.stubEnv('FACTURACION_LIVE_ENABLED', 'true');
    await expect(armar().servicio.emitir(ID, receptor, user)).rejects.toThrow('venta real');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('Facturacion: duplicados y recuperacion', () => {
  it('emite una sola vez ante solicitudes concurrentes y repetidas', async () => {
    const { servicio, pedido } = armar();
    await Promise.all([servicio.emitir(ID, receptor, user), servicio.emitir(ID, receptor, user)]);
    await servicio.emitir(ID, receptor, user);
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    expect(body.idempotency_key).toBe(`elixir-test-${ID}`);
    expect(body.items[0].product.price).toBe(116);
    expect(JSON.parse(pedido.facturaTest).estado).toBe('EMITIDA');
    expect(pedido.facturaLive).toBeNull();
  });
  it('conserva bloqueo tras timeout y recupera por referencia externa', async () => {
    const { servicio, pedido } = armar();
    vi.mocked(fetch).mockRejectedValueOnce(new Error('timeout'));
    await expect(servicio.emitir(ID, receptor, user)).rejects.toThrow('No se confirmo');
    expect(JSON.parse(pedido.facturaTest).estado).toBe('POR_REVISAR');
    await servicio.emitir(ID, receptor, user);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: [remota] }));
    expect((await servicio.actualizar(ID, user)).estado).toBe('EMITIDA');
    expect(vi.mocked(fetch).mock.calls[1][0]).toContain('external_id=');
  });
  it('no libera la reserva ante 500 o 409', async () => {
    for (const status of [500, 409]) {
      const { servicio, pedido } = armar();
      vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status }));
      await expect(servicio.emitir(ID, receptor, user)).rejects.toThrow('revision');
      expect(JSON.parse(pedido.facturaTest).estado).toBe('POR_REVISAR');
    }
  });
  it('permite corregir datos tras rechazo de validacion', async () => {
    const { servicio, pedido } = armar();
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 400 }));
    await expect(servicio.emitir(ID, receptor, user)).rejects.toThrow('rechazo');
    expect(pedido.facturaTest).toBeNull();
  });
  it('distingue timbrado pendiente de emitido', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...remota, status: 'pending', uuid: undefined }, { status: 202 }));
    expect((await armar().servicio.emitir(ID, receptor, user)).estado).toBe('PENDIENTE');
  });
  it('rechaza facturas con otro pedido, ambiente o importe', async () => {
    for (const patch of [{ external_id: 'otro' }, { livemode: true }, { total: 1 }]) {
      const { servicio, pedido } = armar();
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...remota, ...patch }));
      await expect(servicio.emitir(ID, receptor, user)).rejects.toThrow('confirmar');
      expect(JSON.parse(pedido.facturaTest).estado).not.toBe('EMITIDA');
    }
  });
  it('no vuelve a emitir si aun no encuentra el intento', async () => {
    const { servicio, pedido } = armar({ facturaTest: JSON.stringify({ estado: 'POR_REVISAR' }) });
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: [] }));
    await expect(servicio.actualizar(ID, user)).rejects.toThrow('administrador');
    expect(JSON.parse(pedido.facturaTest).estado).toBe('POR_REVISAR');
  });
  it('descarga XML autorizado y rechaza formatos arbitrarios', async () => {
    const { servicio } = armar({ facturaTest: JSON.stringify({ estado: 'EMITIDA', proveedorId: remota.id }) });
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(remota)).mockResolvedValueOnce(new Response('<cfdi/>'));
    expect(Buffer.from(await servicio.descargar(ID, 'xml', user), 'base64').toString()).toBe('<cfdi/>');
    await expect(servicio.descargar(ID, '../customers', user)).rejects.toThrow('Formato');
  });
  it('no descarga facturas canceladas', async () => {
    const { servicio } = armar({ facturaTest: JSON.stringify({ estado: 'EMITIDA', proveedorId: remota.id }) });
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...remota, status: 'canceled' }));
    await expect(servicio.descargar(ID, 'pdf', user)).rejects.toThrow('cancelada');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

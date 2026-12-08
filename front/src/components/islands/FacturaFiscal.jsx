import { useEffect, useState } from 'react';
import { graphqlRequest } from '../../api';
import { useStore } from '../../store';

const CAMPOS = 'habilitada modo preparada estado uuid proveedorId configuracion';
const CONSULTA = `query($pedidoId: ID!) { facturaPedido(pedidoId: $pedidoId) { ${CAMPOS} } }`;
const EMITIR = `mutation($pedidoId: ID!, $receptor: ReceptorFiscalInput!) { emitirFacturaPedido(pedidoId: $pedidoId, receptor: $receptor) { ${CAMPOS} } }`;
const PREPARAR = `mutation($pedidoId: ID!, $configuracion: String!) { prepararFacturaPedido(pedidoId: $pedidoId, configuracion: $configuracion) { ${CAMPOS} } }`;
const ACTUALIZAR = `mutation($pedidoId: ID!) { actualizarFacturaPedido(pedidoId: $pedidoId) { ${CAMPOS} } }`;
const DESCARGAR = 'query($pedidoId: ID!, $formato: String!) { descargarFacturaPedido(pedidoId: $pedidoId, formato: $formato) }';
const FORMAS = [['01', 'Efectivo'], ['03', 'Transferencia'], ['04', 'Tarjeta de crédito'], ['28', 'Tarjeta de débito'], ['05', 'Monedero electrónico'], ['06', 'Dinero electrónico']];

export default function FacturaFiscal({ pedido }) {
  const usuario = useStore(s => s.usuario);
  const token = useStore(s => s.token);
  const admin = usuario?.rol === 'ADMIN';
  const [estado, setEstado] = useState(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [receptor, setReceptor] = useState({ rfc: '', nombre: '', regimen: '', codigoPostal: '', uso: '' });
  const [config, setConfig] = useState({ payment_form: '', ventaRealConfirmada: false,
    conceptos: [...new Map(pedido.detalles.map(d => [d.productoId, { productoId: d.productoId,
      product_key: '', unit_key: '', taxability: '', taxes: [] }])).values()] });
  const pedir = (q, extra = {}) => graphqlRequest(q, { pedidoId: pedido.id, ...extra }, token);

  useEffect(() => {
    let activo = true;
    graphqlRequest(CONSULTA, { pedidoId: pedido.id }, token).then(d => {
      if (!activo) return;
      setEstado(d.facturaPedido);
      if (d.facturaPedido.configuracion) setConfig(JSON.parse(d.facturaPedido.configuracion));
    }).catch(e => { if (activo) setError(e.message); });
    return () => { activo = false; };
  }, [pedido.id, token]);

  async function ejecutar(accion) {
    if (ocupado) return;
    setOcupado(true); setError('');
    try { await accion(); } catch (e) {
      setError(e.message);
      try { setEstado((await pedir(CONSULTA)).facturaPedido); } catch { /* Conserva el error original. */ }
    } finally { setOcupado(false); }
  }
  const modificar = (i, campo, valor) => setConfig(c => ({ ...c,
    conceptos: c.conceptos.map((p, n) => n === i ? { ...p, [campo]: valor } : p) }));

  async function descargar(formato) {
    const d = await pedir(DESCARGAR, { formato });
    const bytes = Uint8Array.from(atob(d.descargarFacturaPedido), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: formato === 'pdf' ? 'application/pdf' : 'application/xml' }));
    const a = document.createElement('a');
    a.href = url; a.download = `factura-${estado.uuid || pedido.id}.${formato}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="documento pila no-imprimir" aria-label="Factura fiscal">
    <h2>Factura fiscal CFDI</h2>
    {error && <p className="alerta alerta-error" role="alert">{error}</p>}
    {!estado && <p>Cargando información de facturación…</p>}
    {estado && <>
      {!estado.habilitada && <p>La facturación todavía no está habilitada. Contacta al administrador.</p>}
      <p>Estado: {estado.estado.replaceAll('_', ' ')}{estado.uuid && <> · UUID: {estado.uuid}</>}</p>
      {estado.estado !== 'SIN_EMITIR' && <button type="button" className="btn btn-neutro" disabled={ocupado || !estado.habilitada}
        onClick={() => ejecutar(async () => setEstado((await pedir(ACTUALIZAR)).actualizarFacturaPedido))}>Actualizar estado</button>}
      {estado.estado === 'EMITIDA' && <div className="fila">
        {['pdf', 'xml'].map(f => <button key={f} type="button" className="btn btn-neutro" disabled={ocupado || !estado.habilitada}
          onClick={() => ejecutar(() => descargar(f))}>Descargar {f.toUpperCase()}</button>)}
      </div>}
      {['PROCESANDO', 'POR_REVISAR', 'PENDIENTE'].includes(estado.estado) && <p>Hay una solicitud en curso. Actualiza el estado para recuperar el resultado. No generes otra factura para este pedido desde el proveedor.</p>}
      {admin && estado.estado === 'SIN_EMITIR' && <details>
        <summary>Preparar datos fiscales del pedido (administrador)</summary>
        <form className="pila" onSubmit={e => { e.preventDefault(); ejecutar(async () => {
          setEstado((await pedir(PREPARAR, { configuracion: JSON.stringify(config) })).prepararFacturaPedido);
        }); }}>
          <p>Confirma las claves y los impuestos con el responsable fiscal. Los precios del pedido incluyen los impuestos configurados.</p>
          <label>Forma de pago efectivamente utilizada
            <select required value={config.payment_form} onChange={e => setConfig(c => ({ ...c, payment_form: e.target.value }))}>
              <option value="">Seleccionar</option>{FORMAS.map(([k, t]) => <option key={k} value={k}>{k} — {t}</option>)}
            </select>
          </label>
          {config.conceptos.map((p, i) => <fieldset key={p.productoId} className="pila">
            <legend>{pedido.detalles.find(d => d.productoId === p.productoId)?.nombre}</legend>
            <label>Clave SAT de producto <input required pattern="[0-9]{8}" value={p.product_key} onChange={e => modificar(i, 'product_key', e.target.value)} /></label>
            <label>Clave SAT de unidad <input required pattern="[A-Z0-9]{2,3}" value={p.unit_key} onChange={e => modificar(i, 'unit_key', e.target.value.toUpperCase())} /></label>
            <label>Objeto de impuesto
              <select required value={p.taxability} onChange={e => modificar(i, 'taxability', e.target.value)}>
                <option value="">Seleccionar</option>
                {['01', '02', '03', '04', '05', '06', '07', '08'].map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            {p.taxes.map((t, j) => <div key={j} className="pila">
              <label>Impuesto <select value={t.type} onChange={e => modificar(i, 'taxes', p.taxes.map((a, n) => n === j ? { ...a, type: e.target.value } : a))}>
                <option>IVA</option><option>IEPS</option><option>ISR</option>
              </select></label>
              <label>Tasa (%) <input required type="number" min="0" max="100" step="0.001" value={Number((t.rate * 100).toFixed(3))}
                onChange={e => modificar(i, 'taxes', p.taxes.map((a, n) => n === j ? { ...a, rate: Number(e.target.value) / 100 } : a))} /></label>
              <button type="button" onClick={() => modificar(i, 'taxes', p.taxes.filter((_, n) => n !== j))}>Quitar impuesto</button>
            </div>)}
            <button type="button" disabled={p.taxes.length >= 5} onClick={() => modificar(i, 'taxes', [...p.taxes, { type: 'IVA', rate: 0 }])}>Agregar impuesto</button>
          </fieldset>)}
          {estado.modo === 'live' && <label><input type="checkbox" checked={config.ventaRealConfirmada} onChange={e => setConfig(c => ({ ...c, ventaRealConfirmada: e.target.checked }))} /> Confirmo que el pago real de esta venta fue recibido.</label>}
          <button className="btn btn-neutro" disabled={ocupado}>Guardar configuración fiscal</button>
        </form>
      </details>}
      {!estado.preparada && <p>El administrador debe preparar los datos fiscales de este pedido antes de solicitar la factura.</p>}
      {estado.estado === 'SIN_EMITIR' && estado.preparada && estado.habilitada && <form className="pila" onSubmit={e => {
        e.preventDefault(); if (!confirmado) return;
        ejecutar(async () => setEstado((await pedir(EMITIR, { receptor })).emitirFacturaPedido));
      }}>
        <p>Escribe los datos del receptor tal como aparecen en su constancia de situación fiscal.</p>
        {[['rfc', 'RFC', '[A-Za-zÑñ&]{3,4}[0-9]{6}[A-Za-z0-9]{3}'], ['nombre', 'Nombre o razón social', undefined],
          ['regimen', 'Clave de régimen fiscal', '[0-9]{3}'], ['codigoPostal', 'Código postal fiscal', '[0-9]{5}'],
          ['uso', 'Clave de uso del CFDI', '[A-Z][0-9]{2}']].map(([k, titulo, pattern]) => <label key={k}>{titulo}
            <input required maxLength={k === 'nombre' ? 250 : 13} pattern={pattern} value={receptor[k]}
              onChange={e => setReceptor(r => ({ ...r, [k]: e.target.value }))} />
          </label>)}
        <label><input required type="checkbox" checked={confirmado} onChange={e => setConfirmado(e.target.checked)} /> Revisé los datos y solicito la emisión de la factura para este pedido.</label>
        <button className="btn btn-neutro" disabled={ocupado || !confirmado}>{ocupado ? 'Procesando…' : 'Generar factura'}</button>
      </form>}
    </>}
  </section>;
}

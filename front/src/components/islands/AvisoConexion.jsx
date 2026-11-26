import { useEffect, useState } from 'react';

// Aviso cuando no hay internet (P3-3). La pagina que se ve puede venir del cache del Service Worker,
// asi que se aclara que los precios y existencias son de la ultima visita y que comprar necesita red.
export default function AvisoConexion() {
  const [enLinea, setEnLinea] = useState(true);
  const [volvio, setVolvio] = useState(false);

  useEffect(() => {
    setEnLinea(navigator.onLine);
    const sinRed = () => {
      setEnLinea(false);
      setVolvio(false);
    };
    const conRed = () => {
      setEnLinea(true);
      setVolvio(true);
    };
    window.addEventListener('offline', sinRed);
    window.addEventListener('online', conRed);
    return () => {
      window.removeEventListener('offline', sinRed);
      window.removeEventListener('online', conRed);
    };
  }, []);

  // La region existe siempre para que el lector de pantalla anuncie el cambio
  return (
    <div role="status" aria-live="polite" className="no-imprimir">
      {!enLinea && (
        <div className="aviso-conexion">
          <div className="contenedor">
            <strong>Sin conexión.</strong> Estás viendo precios y existencias de tu última visita. Para comprar necesitas internet.
          </div>
        </div>
      )}
      {enLinea && volvio && (
        <div className="aviso-conexion aviso-conexion-ok">
          <div className="contenedor">
            <strong>Conexión recuperada.</strong>{' '}
            <button type="button" className="enlace" onClick={() => window.location.reload()}>
              Actualizar precios
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

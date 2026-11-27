import { dinero } from '../../formato';
import { useIdioma } from '../../i18n/react';

// En ingles el precio sigue en pesos, pero con el formato que entiende ese lector (MX$840.00)
const dineroEn = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'MXN' });

// Porcentaje de descuento de un producto (0 si no esta en promocion)
export function descuento(p) {
  return p.precioAntes && p.precioAntes > p.precio
    ? Math.round((1 - p.precio / p.precioAntes) * 100)
    : 0;
}

// Precio actual; si hay promocion, en color de marca con el anterior tachado
export function Precio({ producto, grande = false }) {
  const { t, lang } = useIdioma();
  const formato = lang === 'en' ? dineroEn : dinero;
  const pct = descuento(producto);
  const clases = ['precio', pct > 0 && 'precio-oferta', grande && 'precio-grande'].filter(Boolean).join(' ');
  return (
    <p className={clases}>
      {formato.format(producto.precio)}
      {pct > 0 && (
        <>
          <span className="sr-only">{t('precio.antes')}</span>
          <s className="precio-antes">{formato.format(producto.precioAntes)}</s>
        </>
      )}
    </p>
  );
}

// Etiquetas "Premium" y "-N%" sobre la imagen o junto al nombre
export function Etiquetas({ producto }) {
  const { t } = useIdioma();
  const pct = descuento(producto);
  if (!producto.premium && pct === 0) return null;
  return (
    <span className="etiquetas fila" style={{ gap: 6 }}>
      {producto.premium && <span className="etiqueta etiqueta-premium">Premium</span>}
      {pct > 0 && (
        <span className="etiqueta etiqueta-promo">
          -{pct}%<span className="sr-only">{t('descuento')}</span>
        </span>
      )}
    </span>
  );
}

// Disponibilidad con texto (no solo color)
export function Existencia({ stock }) {
  const { t } = useIdioma();
  if (stock < 1) return <span className="existencia existencia-agotada"><span className="punto" aria-hidden="true" />{t('agotado')}</span>;
  if (stock <= 5) return <span className="existencia existencia-poca"><span className="punto" aria-hidden="true" />{t('quedan', { n: stock })}</span>;
  return <span className="existencia existencia-ok"><span className="punto" aria-hidden="true" />{t('disponible')}</span>;
}

import { useStore } from '../../store';
import { traductor } from '../../i18n/ui.js';

export default function CartBadge({ lang = 'es' }) {
  const t = traductor(lang);
  const carrito = useStore((state) => state.carrito);
  const total = carrito.reduce((acc, item) => acc + item.cantidad, 0);

  return (
    // aria-live: el lector de pantalla anuncia el nuevo total cuando se agrega o quita algo
    <span className="contador num" aria-live="polite" aria-atomic="true">
      {total}
      <span className="sr-only"> {total === 1 ? t('productos.uno') : t('productos.varios')}</span>
    </span>
  );
}

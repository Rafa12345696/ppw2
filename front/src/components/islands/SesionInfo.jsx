import { useStore } from '../../store';
import { traductor, enlace } from '../../i18n/ui.js';

export default function SesionInfo({ lang = 'es' }) {
  const t = traductor(lang);
  const usuario = useStore((state) => state.usuario);
  const cerrarSesion = useStore((state) => state.cerrarSesion);

  if (!usuario) {
    return (
      <>
        <a href="/login">{t('sesion.entrar')}</a>
        <a href="/registro">{t('sesion.crear')}</a>
      </>
    );
  }

  return (
    <>
      {usuario.rol === 'ADMIN' && <a href="/admin">{t('sesion.admin')}</a>}
      <a href="/mis-pedidos">{t('sesion.pedidos')}</a>
      <span className="texto-2">{t('sesion.hola', { nombre: usuario.nombre.split(' ')[0] })}</span>
      <button
        type="button"
        className="btn btn-fantasma btn-sm"
        onClick={() => {
          cerrarSesion();
          window.location.href = enlace(lang, '/tienda');
        }}
      >
        {t('sesion.salir')}
      </button>
    </>
  );
}

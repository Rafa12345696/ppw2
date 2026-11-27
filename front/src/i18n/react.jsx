import { createContext, useContext, useMemo } from 'react';
import { traductor, idiomaValido, enlace } from './ui.js';

// Cada isla recibe "lang" y lo comparte con sus componentes internos (Precio, Imagen, etc.)
const Idioma = createContext('es');

export function ProveedorIdioma({ lang, children }) {
  return <Idioma.Provider value={idiomaValido(lang)}>{children}</Idioma.Provider>;
}

// const { t, lang, ruta } = useIdioma();
export function useIdioma() {
  const lang = useContext(Idioma);
  return useMemo(() => ({ lang, t: traductor(lang), ruta: (r) => enlace(lang, r) }), [lang]);
}

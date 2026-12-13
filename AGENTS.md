# Instrucciones del repositorio

- No modifiques `README.md` al realizar cambios en el repositorio salvo que sea estrictamente necesario (añadir una atribución obligatoria de una nueva fuente de datos/cartografía o petición explícita del usuario).
- `README.md` debe contener únicamente atribuciones obligatorias, sin documentación técnica, descripciones ni explicaciones.
- Antes de hacer `commit` o `push` de cambios de código, estilos o tests, si no existe `node_modules` ejecuta primero `npm ci`, y verifica siempre en local que `npm test` y `npm run build` (`tsc -b && vite build`) pasan sin errores.

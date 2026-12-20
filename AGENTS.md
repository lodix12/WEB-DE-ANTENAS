# Instrucciones del repositorio

- No modifiques `README.md` al realizar cambios en el repositorio salvo que sea estrictamente necesario (añadir una atribución obligatoria de una nueva fuente de datos/cartografía o petición explícita del usuario).
- `README.md` debe contener únicamente atribuciones obligatorias, sin documentación técnica, descripciones ni explicaciones.
- Antes de hacer `commit` o `push` de cambios de código, configuración o tests frontend (no tras cada edición intermedia), verifica en local una sola vez encadenando el comando: `([ -d node_modules ] || npm ci) && npm run lint && npm test && npm run build`. Si el cambio es exclusivamente en archivos `.css`, basta con `([ -d node_modules ] || npm ci) && npm run build`.
- Solo si modificas `scripts/*.py`, ejecuta además `python3 -m unittest scripts/test_fetch_antenas.py scripts/test_build_unico_5g.py scripts/test_build_redes_muy_rurales_5g.py scripts/test_fetch_cnmc_anual.py scripts/test_validate_dataset.py` antes de hacer `commit` o `push`.
- Solo si modificas `public/data/`, ejecuta además `npm run validate:data`.

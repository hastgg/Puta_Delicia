# Informe de Power BI

Lee los datos de la web por `/api/bi/*`. No incluye correo, WhatsApp ni fecha de nacimiento.

## Primera vez

1. Genera una clave con `node scripts/generar-clave.js`.
2. En Render, agrega la variable `BI_TOKEN` con esa clave (mínimo 24 caracteres).
3. Abre `PutaDelicia.pbip` con Power BI Desktop.
4. **Transformar datos > Editar parámetros**: pega la misma clave en `TokenBI` y aplica los cambios.
5. Si pide credenciales para la web, elige **Anónimo**. Si dice que no pudo autenticar, la clave no coincide con la de Render: cancela y corrige `TokenBI`.
6. Guarda. La clave queda en `PutaDelicia.SemanticModel/definition/expressions.tmdl`, que git ignora.

Esta carpeta y cualquier `.pbix` contienen la clave y los datos: compártelos solo con quien deba verlos.

## Actualizar los datos

Botón **Actualizar** de Power BI Desktop. Si la web estaba dormida, la primera lectura puede tardar cerca de un minuto.

## Páginas

- **Resumen**: 7 días, 30 días, 12 meses o todo.
- **Comparar**: semana, mes o mismo mes del año pasado.
- **Sedes**: las tres sedes lado a lado.
- **Cliente**: ficha de un cliente.

En Resumen y Comparar, los botones **General / Sede…** filtran toda la página. Lo registrado antes de tener sedes sale como «Sin sede» y solo cuenta en General.

El informe necesita la versión de la web que envía la sede: publica primero la web y después actualiza.

// Configuración del proyecto. La URL de Apps Script se inyecta en build time
// con VITE_GAS_URL (ver .env.example). En desarrollo puede quedar vacía:
// la app sigue funcionando y solo avisa que el envío no está configurado.

export const GAS_URL = (import.meta.env.VITE_GAS_URL || '').trim();

export const isEmailConfigured = () => GAS_URL.length > 0;

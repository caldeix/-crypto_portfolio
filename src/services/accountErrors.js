import { VaultChangedError, WrongSecretError } from './vault'

const MESSAGES = {
  'auth/invalid-email': 'El email no es válido.',
  'auth/weak-password': 'La contraseña es demasiado débil. Usa una más larga.',
  'auth/password-does-not-meet-requirements': 'La contraseña es demasiado débil. Usa una más larga.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
  'auth/network-request-failed': 'No hay conexión. Inténtalo cuando vuelvas a tener internet.',
  'auth/popup-blocked': 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes y vuelve a probar.',
  'auth/user-mismatch': 'Esa no es la cuenta con la que has entrado. Elige la misma.',
  'auth/requires-recent-login': 'Por seguridad, cierra sesión, vuelve a entrar y repítelo.',
  unavailable: 'No hay conexión. Inténtalo cuando vuelvas a tener internet.',
  'permission-denied': 'El servidor ha rechazado la operación. Cierra sesión y vuelve a entrar.',
}

// One message for all of these, so it never tells whether an email is registered.
for (const code of ['invalid-credential', 'wrong-password', 'user-not-found', 'user-disabled', 'invalid-login-credentials']) {
  MESSAGES[`auth/${code}`] = 'Email o contraseña incorrectos.'
}

// Closing the Google window is not an error.
const SILENT = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request']

export const accountErrorMessage = (error) => {
  if (SILENT.includes(error?.code)) return ''
  if (error instanceof WrongSecretError) return 'No es correcto. Revísalo y vuelve a probar.'
  if (error instanceof VaultChangedError) return 'La contraseña maestra ha cambiado en otro dispositivo. Cierra esta ventana y vuelve a abrirla.'
  return MESSAGES[error?.code] || 'No se ha podido completar. Inténtalo de nuevo.'
}
